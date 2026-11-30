import { createHmac, timingSafeEqual } from "node:crypto";
import express, { type Router } from "express";
import type { Logger } from "pino";
import type { Db } from "../db.ts";
import type { Realms } from "../realms/Realms.ts";
import { issueFrom, pullFrom } from "./octokit.ts";
import { realmIdFor } from "./sync.ts";

/** `X-Hub-Signature-256` is `sha256=` + the hex HMAC of the raw body. */
export function validSignature(secret: string, body: Buffer, header: string | undefined): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(body).digest("hex"), "utf8");
  const got = Buffer.from(header.slice(7), "utf8");
  return got.length === expected.length && timingSafeEqual(got, expected);
}

const SYNC_EVENTS = new Set(["installation_repositories", "organization", "membership", "team", "team_add", "member"]);
/** Bursts of membership events (a team created with members and repos) become one sync. */
const DEBOUNCE_MS = 2_000;

interface Payload {
  action?: string;
  installation?: { id: number; account?: { id: number } };
  repository?: { id: number; owner?: { id: number } };
  organization?: { id: number };
  ref?: string;
  sender?: { login: string };
  issue?: Parameters<typeof issueFrom>[0] & { pull_request?: unknown };
  pull_request?: Parameters<typeof pullFrom>[0];
  check_suite?: { id: number; status?: string; conclusion?: string | null; head_branch?: string | null; head_sha?: string; pull_requests?: { number: number }[] };
}

/**
 * `POST /webhooks/github`: verify the signature on the raw body, skip duplicate deliveries,
 * answer 202, then route the event to its Realm's Event_Queue (Requirements 2.8, 26.1).
 */
export function webhookRoutes(deps: { db: Db; realms: Realms; secret: string | null; log: Logger }): Router {
  const { db, realms, secret, log } = deps;
  const r = express.Router();
  const timers = new Map<number, ReturnType<typeof setTimeout>>();

  const scheduleSync = (installationId: number, accountId?: number) => {
    clearTimeout(timers.get(installationId));
    timers.set(
      installationId,
      setTimeout(() => {
        timers.delete(installationId);
        realms.syncInstallation(installationId, accountId).catch((err) => log.error({ err, installationId }, "webhook sync failed"));
      }, DEBOUNCE_MS),
    );
  };

  r.post("/webhooks/github", express.raw({ type: "*/*", limit: "5mb" }), async (req, res) => {
    const delivery = req.get("x-github-delivery") ?? "";
    const event = req.get("x-github-event") ?? "";
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!secret || !validSignature(secret, body, req.get("x-hub-signature-256"))) {
      log.warn({ delivery, event }, "webhook rejected: bad signature");
      res.status(401).json({ error: { code: "bad_signature", message: "Invalid signature." } });
      return;
    }
    if (!/^[A-Za-z0-9-]{1,100}$/.test(delivery) || !event) {
      res.status(400).json({ error: { code: "invalid_payload", message: "Missing delivery headers." } });
      return;
    }
    let payload: Payload;
    try {
      payload = JSON.parse(body.toString("utf8")) as Payload;
    } catch {
      res.status(400).json({ error: { code: "invalid_payload", message: "Body is not JSON." } });
      return;
    }
    try {
      await db.processedDelivery.create({ data: { deliveryId: delivery } });
    } catch (err) {
      if ((err as { code?: string }).code === "P2002") {
        res.status(200).json({ duplicate: true });
        return;
      }
      log.error({ err }, "webhook bookkeeping failed");
      res.status(503).json({ error: { code: "busy", message: "Try again." } });
      return;
    }
    res.status(202).json({ accepted: true });

    try {
      const inst = payload.installation?.id;
      const accountId = payload.installation?.account?.id ?? payload.organization?.id;
      if (event === "installation" && inst) {
        if (payload.action === "deleted" || payload.action === "suspend") {
          if (accountId) await realms.uninstall(accountId);
        } else scheduleSync(inst, accountId);
      } else if (SYNC_EVENTS.has(event) && inst) {
        scheduleSync(inst, accountId);
      } else if (event === "push" && payload.repository && payload.ref) {
        const repo = await db.repo.findUnique({ where: { id: payload.repository.id } });
        const realmId = repo?.realmId ?? (payload.repository.owner ? realmIdFor(payload.repository.owner.id) : "");
        const host = repo ? await realms.host(realmId) : null;
        await host?.push(payload.repository.id, payload.ref);
      } else if ((event === "issues" || event === "pull_request" || event === "check_suite") && payload.repository) {
        const repo = await db.repo.findUnique({ where: { id: payload.repository.id } });
        const host = repo ? await realms.host(repo.realmId) : null;
        if (!host || !repo) return;
        if (event === "issues" && payload.issue && !payload.issue.pull_request) {
          const gi = issueFrom(payload.issue);
          // The webhook's sender closed it; the REST field closed_by isn't in webhook payloads.
          if (gi.state === "closed" && !gi.closedBy && payload.sender) gi.closedBy = payload.sender.login;
          await host.issueEvent(repo.id, gi);
        } else if (event === "pull_request" && payload.pull_request) {
          await host.pullEvent(repo.id, pullFrom(payload.pull_request));
        } else if (event === "check_suite" && payload.check_suite && payload.action === "completed") {
          const cs = payload.check_suite;
          const prs = (cs.pull_requests ?? []).map((p) => p.number);
          if (prs.length) await host.checkSuiteEvent(repo.id, cs.id, prs);
          // A green suite for a commit on the default branch: maybe Loot (Requirement 30.1).
          else if (cs.head_branch === repo.defaultBranch && cs.conclusion === "success" && typeof cs.head_sha === "string" && /^[0-9a-f]{40}$/.test(cs.head_sha)) await host.greenPush(repo.id, cs.head_sha);
        }
      } else {
        log.debug({ event, delivery }, "webhook ignored");
      }
    } catch (err) {
      log.error({ err, event, delivery }, "webhook handling failed");
    }
  });

  return r;
}
