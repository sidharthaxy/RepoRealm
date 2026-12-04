import { createHmac, timingSafeEqual } from "node:crypto";
import express, { type Router } from "express";
import { GitHubWebhookSchema, issuesOf, type GitHubWebhook } from "@reporealm/shared/schemas";
import type { Logger } from "pino";
import type { Db } from "../db.ts";
import { persistCheckSuite, persistGreenPush, persistIssue, persistPull, persistPush, persistReview, persistSuite } from "../realms/offline.ts";
import type { Realms } from "../realms/Realms.ts";
import { issueFrom, pullFrom } from "./octokit.ts";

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
/** Delivery ids are kept this long, to skip repeats, then pruned. */
export const DELIVERY_TTL_MS = 7 * 86_400_000;
const PRUNE_EVERY_MS = 60 * 60_000;

/**
 * `POST /webhooks/github`: verify the signature on the raw body, validate the fields read,
 * skip duplicate deliveries, queue the change for its Realm (the loaded host's Event_Queue,
 * else persisted without loading it), answer 202, then wait for the result. A delivery whose
 * handling fails is forgotten again, so GitHub's redelivery is processed (Requirements 2.8, 26.1).
 */
export function webhookRoutes(deps: { db: Db; realms: Realms; secret: string | null; log: Logger; now?: () => number }): Router {
  const { db, realms, secret, log } = deps;
  const now = deps.now ?? Date.now;
  const r = express.Router();
  /** One pending, debounced sync per installation; every delivery in the burst waits for it. */
  const syncs = new Map<number, { timer?: ReturnType<typeof setTimeout>; done: Promise<void>; resolve: () => void; reject: (err: unknown) => void }>();
  let prunedAt = 0;

  const scheduleSync = (installationId: number, accountId?: number): Promise<void> => {
    let s = syncs.get(installationId);
    if (!s) {
      let resolve!: () => void;
      let reject!: (err: unknown) => void;
      const done = new Promise<void>((a, b) => {
        resolve = a;
        reject = b;
      });
      done.catch(() => undefined);
      s = { done, resolve, reject };
      syncs.set(installationId, s);
    }
    const sync = s;
    clearTimeout(sync.timer);
    sync.timer = setTimeout(() => {
      syncs.delete(installationId);
      realms.syncInstallation(installationId, accountId).then(() => sync.resolve(), sync.reject);
    }, DEBOUNCE_MS);
    return sync.done;
  };

  /** Forget deliveries older than DELIVERY_TTL_MS, at most once an hour. */
  const prune = () => {
    if (now() - prunedAt < PRUNE_EVERY_MS) return;
    prunedAt = now();
    db.processedDelivery.deleteMany({ where: { receivedAt: { lt: new Date(now() - DELIVERY_TTL_MS) } } }).catch((err) => log.warn({ err }, "pruning webhook deliveries failed"));
  };

  /**
   * Queue a delivery's change and return its completion (null when it changes nothing). The
   * completion is wrapped so the async return doesn't wait for it.
   */
  const route = async (event: string, p: GitHubWebhook): Promise<{ done: Promise<void> } | null> => {
    const inst = p.installation?.id;
    const accountId = p.installation?.account?.id ?? p.organization?.id;
    if (event === "installation" && inst) {
      if (p.action === "deleted" || p.action === "suspend") return accountId ? { done: realms.uninstall(accountId) } : null;
      return { done: scheduleSync(inst, accountId) };
    }
    if (SYNC_EVENTS.has(event) && inst) return { done: scheduleSync(inst, accountId) };
    if (!p.repository || !["push", "issues", "pull_request", "pull_request_review", "check_suite"].includes(event)) return null;
    const repo = await db.repo.findUnique({ where: { id: p.repository.id }, select: { id: true, realmId: true, defaultBranch: true } });
    if (!repo) return null;
    const { realmId, id: repoId } = repo;
    if (event === "push" && p.ref) {
      const ref = p.ref;
      return { done: realms.forRealm(realmId, (h) => h.push(repoId, ref), (d, gh) => persistPush(d, gh, realmId, repoId, ref)) };
    }
    if (event === "issues" && p.issue && !p.issue.pull_request) {
      const gi = issueFrom(p.issue);
      // The webhook's sender closed it; the REST field closed_by isn't in webhook payloads.
      if (gi.state === "closed" && !gi.closedBy && p.sender) gi.closedBy = p.sender.login;
      return { done: realms.forRealm(realmId, (h) => h.issueEvent(repoId, gi), (d) => persistIssue(d, realmId, repoId, gi)) };
    }
    if (event === "pull_request" && p.pull_request) {
      const pr = pullFrom(p.pull_request);
      const ready = p.action === "ready_for_review";
      return { done: realms.forRealm(realmId, (h) => h.pullEvent(repoId, pr, ready), (d) => persistPull(d, realmId, repoId, pr, ready)) };
    }
    // A submitted review sends its pull request's Headless_Horseman away (Requirement 43.1).
    if (event === "pull_request_review" && p.action === "submitted" && p.pull_request && p.review?.submitted_at) {
      const review = { number: p.pull_request.number, submittedAt: Date.parse(p.review.submitted_at) };
      return { done: realms.forRealm(realmId, (h) => h.reviewEvent(repoId, review), (d) => persistReview(d, realmId, repoId, review)) };
    }
    if (event === "check_suite" && p.check_suite && p.action === "completed") {
      const cs = p.check_suite;
      const prs = (cs.pull_requests ?? []).map((x) => x.number);
      const jobs: Promise<void>[] = [];
      // The default branch's latest suite: red main has a Banshee (Requirement 43.3).
      if (cs.head_branch === repo.defaultBranch && cs.conclusion && cs.updated_at) {
        const suite = { id: cs.id, at: Date.parse(cs.updated_at), conclusion: cs.conclusion };
        jobs.push(realms.forRealm(realmId, (h) => h.suiteEvent(repoId, suite), (d) => persistSuite(d, realmId, repoId, suite)));
        // Its failures are the Crypt's Ghosts, with no `rr test` (Requirement 64.5). A Realm nobody has open catches up next time.
        jobs.push(realms.forRealm(realmId, (h) => h.ciSuiteEvent(repoId, suite), () => Promise.resolve()));
      }
      const also = (job: Promise<void>) => ({ done: Promise.all([...jobs, job]).then(() => undefined) });
      if (prs.length) return also(realms.forRealm(realmId, (h) => h.checkSuiteEvent(repoId, cs.id, prs), (d, gh) => persistCheckSuite(d, gh, realmId, repoId, cs.id, prs)));
      // A green suite for a commit on the default branch: maybe Loot (Requirement 30.1).
      const sha = cs.head_sha;
      if (cs.head_branch === repo.defaultBranch && cs.conclusion === "success" && sha && /^[0-9a-f]{40}$/.test(sha)) return also(realms.forRealm(realmId, (h) => h.greenPush(repoId, sha), (d, gh) => persistGreenPush(d, gh, realmId, repoId, sha, now())));
      if (jobs.length) return { done: jobs[0]! };
    }
    return null;
  };

  /** Handling failed: log it and forget the delivery, so a redelivery is processed. */
  const release = async (delivery: string, event: string, err: unknown) => {
    log.error({ err, event, delivery }, "webhook handling failed");
    await db.processedDelivery.delete({ where: { deliveryId: delivery } }).catch((e) => log.warn({ err: e, delivery }, "couldn't forget a failed delivery"));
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
    if (!/^[A-Za-z0-9-]{1,100}$/.test(delivery) || !/^[a-z_]{1,60}$/.test(event)) {
      res.status(400).json({ error: { code: "invalid_payload", message: "Missing delivery headers." } });
      return;
    }
    let json: unknown;
    try {
      json = JSON.parse(body.toString("utf8"));
    } catch {
      res.status(400).json({ error: { code: "invalid_payload", message: "Body is not JSON." } });
      return;
    }
    // Rule 7: only well-formed fields reach a handler; a bad payload changes nothing.
    const parsed = GitHubWebhookSchema.safeParse(json);
    if (!parsed.success) {
      log.warn({ delivery, event, issues: issuesOf(parsed.error) }, "webhook rejected: invalid payload");
      res.status(400).json({ error: { code: "invalid_payload", message: "The payload is missing fields RepoRealm reads.", issues: issuesOf(parsed.error) } });
      return;
    }
    // Claimed before handling, so a concurrent repeat is skipped; given back if handling fails.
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
    prune();
    let routed: { done: Promise<void> } | null;
    try {
      routed = await route(event, parsed.data);
    } catch (err) {
      await release(delivery, event, err);
      res.status(503).json({ error: { code: "busy", message: "Try again." } });
      return;
    }
    // The change is queued for its Realm by now, so anything sent after this answer comes after it.
    res.status(202).json({ accepted: true });
    if (!routed) {
      log.debug({ event, delivery }, "webhook ignored");
      return;
    }
    try {
      await routed.done;
    } catch (err) {
      await release(delivery, event, err);
    }
  });

  return r;
}
