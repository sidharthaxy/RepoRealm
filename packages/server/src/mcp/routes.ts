import express, { type NextFunction, type Request, type Response, type Router } from "express";
import { MCP_TOOL_SCHEMAS, type McpToolName } from "@reporealm/shared/schemas";
import { rateLimit } from "express-rate-limit";
import type { Logger } from "pino";
import type { Db } from "../db.ts";
import { handleError, parseBody, repoTokenGate, sendError, type TokenRequest } from "../http/util.ts";
import type { Realms } from "../realms/Realms.ts";

/** Notes one Repo_Token may pin in an hour. */
export const NOTICES_PER_HOUR = 10;

/**
 * `POST /api/mcp/:tool` for the MCP_Server (Requirement 16). Repo_Token auth, shared-schema
 * validation, and per-address and per-token rate limits, all before the body is read. These
 * handlers read world state, move the Familiar, and record commit claims; they import no
 * enemy reducer and change no enemy (rule 8).
 */
export function mcpRoutes(deps: { db: Db; realms: Realms; log: Logger }): Router {
  const { db, realms, log } = deps;
  const r = express.Router();
  const gate = repoTokenGate({ db, log, prefix: "mcp", perIp: 600, perToken: 120 });
  const json = express.json({ limit: "64kb" });
  // Notes are for a digest now and then, so far fewer than other calls (Requirement 46.3).
  const notesPerToken = rateLimit({
    windowMs: 60 * 60_000,
    limit: NOTICES_PER_HOUR,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    identifier: "mcp-notice",
    keyGenerator: (req) => `mcp-notice:${(req as TokenRequest).repoToken.id}`,
    skip: (req) => req.params.tool !== "post_notice",
    handler: (_req, res) => sendError(res, 429, "too_many_notices", `At most ${NOTICES_PER_HOUR} notes an hour. Try again later.`),
  });
  // Only the tools themselves: never a name inherited from Object.prototype (`constructor`, `__proto__`).
  const knownTool = (req: Request, res: Response, next: NextFunction) => {
    const tool = String(req.params.tool);
    if (!Object.hasOwn(MCP_TOOL_SCHEMAS, tool)) return sendError(res, 404, "unknown_tool", "No MCP tool by that name.");
    next();
  };

  r.post("/api/mcp/:tool", knownTool, ...gate, notesPerToken, json, async (req: Request, res) => {
    const tool = String(req.params.tool) as McpToolName;
    try {
      const token = (req as TokenRequest).repoToken;
      const host = await realms.hostForMember(token.realmId, token.playerId);
      if (!host) return sendError(res, 404, "unknown_realm", "That Realm isn't available.");
      const sim = host.runtime.sim;
      switch (tool) {
        case "get_dungeon_state": {
          const body = parseBody(MCP_TOOL_SCHEMAS.get_dungeon_state, req, res);
          if (!body) return;
          const repo = body.repo ?? sim.players.get(token.playerId)?.familiar.remote?.repo;
          if (!repo) return sendError(res, 400, "invalid_payload", "Say which repository: { repo: \"owner/name\" }.");
          const name = await host.readableRepo(token.playerId, repo);
          return res.json(sim.dungeonState(token.playerId, name));
        }
        case "dispatch_agent_to_room": {
          const body = parseBody(MCP_TOOL_SCHEMAS.dispatch_agent_to_room, req, res);
          if (!body) return;
          const room = body.room === "/" ? "" : body.room.replace(/^\/+|\/+$/g, "");
          const ok = await new Promise<boolean>((resolve) => host.runtime.command((s) => resolve(s.familiarDispatch(token.playerId, room))));
          return res.json(ok ? { ok: true, message: `The Familiar is heading to ${room || "the Lobby"}.` } : { ok: false, message: "The Familiar isn't in a Crypt with that Room. Is `rr familiar` running and are you in its Crypt?" });
        }
        case "report_progress": {
          const body = parseBody(MCP_TOOL_SCHEMAS.report_progress, req, res);
          if (!body) return;
          const ok = await new Promise<boolean>((resolve) => host.runtime.command((s) => resolve(s.familiarReport(token.playerId, body.message, body.status ?? "working"))));
          return res.json(ok ? { ok: true } : { ok: false, message: "No Familiar is connected for this account. Progress wasn't shown." });
        }
        case "apply_commit_damage": {
          const body = parseBody(MCP_TOOL_SCHEMAS.apply_commit_damage, req, res);
          if (!body) return;
          await host.recordAgentCommit(token.playerId, body.repo, body.commitSha);
          return res.json({ ok: true, message: "Recorded the commit. Damage to the Merge Lich comes only from a Test_Run that shows tests passing (run `pnpm rr test --ci` in CI, or `pnpm rr test`)." });
        }
        case "post_notice": {
          const body = parseBody(MCP_TOOL_SCHEMAS.post_notice, req, res);
          if (!body) return;
          const { guildName } = await host.postNotice(token.playerId, body.guild, body.text);
          return res.json({ ok: true, message: `Pinned to the ${guildName} Guild's notice board.` });
        }
        default:
          return sendError(res, 404, "unknown_tool", "No MCP tool by that name.");
      }
    } catch (err) {
      handleError(res, err, log);
    }
  });
  return r;
}
