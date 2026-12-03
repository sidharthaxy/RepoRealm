import express, { type Router } from "express";
import { rateLimit } from "express-rate-limit";
import { InviteCodeSchema } from "@reporealm/shared/schemas";
import type { Logger } from "pino";
import type { TokenService } from "../auth/tokens.ts";
import type { Db } from "../db.ts";
import { inviteHash } from "../realms/company.ts";
import type { Realms } from "../realms/Realms.ts";
import { handleError, parseBody, requireSession, sendError, type SessionRequest } from "./util.ts";

/**
 * Opening an invite link (Requirement 52.2). The only part of the company that someone who isn't a
 * member yet may reach: they need to be signed in, and to hold the code. Every other change is a
 * socket action that goes through the Realm's Event_Queue.
 */
export function companyRoutes(deps: { tokens: TokenService; db: Db; realms: Realms; log: Logger }): Router {
  const { tokens, db, realms, log } = deps;
  const r = express.Router();
  const perIp = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: "draft-8", legacyHeaders: false, identifier: "invite-ip" });
  const perPlayer = rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: "draft-8", legacyHeaders: false, identifier: "invite-player", keyGenerator: (req) => `i:${(req as SessionRequest).session.sub}` });

  r.post("/api/invites/accept", perIp, requireSession(tokens), perPlayer, async (req, res) => {
    const body = parseBody(InviteCodeSchema, req, res);
    if (!body) return;
    try {
      const me = await db.player.findUnique({ where: { id: (req as SessionRequest).session.sub }, select: { id: true, name: true, login: true } });
      if (!me) return sendError(res, 401, "unauthorized", "Sign in again.");
      const row = await db.invite.findUnique({ where: { codeHash: inviteHash(body.code) }, select: { realmId: true } });
      const host = row && (await realms.host(row.realmId));
      // A wrong code looks the same as a used one.
      if (!host) return sendError(res, 403, "bad_invite", "This invite isn't valid any more. Ask for a new one.");
      const done = await host.useInvite(body.code, { id: me.id, name: me.name || me.login, login: me.login });
      res.json({ outcome: done.outcome, guildName: done.guildName, realmName: host.name });
    } catch (err) {
      handleError(res, err, log);
    }
  });
  return r;
}
