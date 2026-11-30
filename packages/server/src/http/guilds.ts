import express, { type Router } from "express";
import type { Logger } from "pino";
import { z } from "zod";
import type { TokenService } from "../auth/tokens.ts";
import type { Realms } from "../realms/Realms.ts";
import { handleError, parseBody, requireSession, sendError, type SessionRequest } from "./util.ts";

const SettingsSchema = z
  .object({
    realm: z.string().regex(/^gh-\d{1,15}$/),
    foyer: z.enum(["open", "knock", "hidden"]).optional(),
    openLabels: z.array(z.string().trim().min(1).max(50)).max(10).optional(),
    slackUrl: z
      .string()
      .trim()
      .max(300)
      .refine((u) => u === "" || /^https:\/\/[a-z0-9-]+\.slack\.com\//i.test(u), "must be an https://<workspace>.slack.com/ link")
      .optional(),
    color: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
    leaderboard: z.boolean().optional(),
  })
  .strict();

/** `PATCH /api/guilds/:slug/settings`: Guildmasters only (Requirement 13.4). */
export function guildRoutes(deps: { tokens: TokenService; realms: Realms; log: Logger }): Router {
  const r = express.Router();
  r.patch("/api/guilds/:slug/settings", requireSession(deps.tokens), async (req, res) => {
    const body = parseBody(SettingsSchema, req, res);
    if (!body) return;
    try {
      // Membership first: someone outside the Realm can't make the Server load it.
      const host = await deps.realms.hostForMember(body.realm, (req as SessionRequest).session.sub);
      if (!host) return sendError(res, 404, "unknown_realm", "That Realm isn't available.");
      const { realm: _r, slackUrl, ...rest } = body;
      void _r;
      await host.updateGuildSettings((req as SessionRequest).session.sub, String(req.params.slug), { ...rest, ...(slackUrl !== undefined ? { slackUrl: slackUrl || null } : {}) });
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err, deps.log);
    }
  });
  return r;
}
