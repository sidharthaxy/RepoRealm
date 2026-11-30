import express, { type Request, type Router } from "express";
import { rateLimit } from "express-rate-limit";
import { MCP_TOOL_SCHEMAS, type McpToolName } from "@reporealm/shared/schemas";
import type { Logger } from "pino";
import { hashToken, verifyRepoToken } from "../auth/repoTokens.ts";
import type { Db } from "../db.ts";
import { bearer, handleError, parseBody, sendError } from "../http/util.ts";
import type { Realms } from "../realms/Realms.ts";

/**
 * `POST /api/mcp/:tool` for the MCP_Server (Requirement 16). Repo_Token auth, shared-schema
 * validation, and per-token rate limits. These handlers read world state, move the Familiar,
 * and record commit claims; they import no enemy reducer and change no enemy (rule 8).
 */
export function mcpRoutes(deps: { db: Db; realms: Realms; log: Logger }): Router {
  const { db, realms, log } = deps;
  const r = express.Router();
  const limit = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: "draft-8", legacyHeaders: false, keyGenerator: (req) => `mcp:${hashToken(bearer(req) ?? "")}` });

  r.post("/api/mcp/:tool", limit, async (req: Request, res) => {
    const tool = String(req.params.tool) as McpToolName;
    const schema = MCP_TOOL_SCHEMAS[tool];
    if (!schema) return sendError(res, 404, "unknown_tool", `No MCP tool named ${tool}.`);
    try {
      const t = bearer(req);
      const token = t ? await verifyRepoToken(db, t) : null;
      if (!token) return sendError(res, 401, "unauthorized", "Missing, unknown, or revoked Repo_Token. Run `rr login`.");
      const host = await realms.host(token.realmId);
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
      }
    } catch (err) {
      handleError(res, err, log);
    }
  });
  return r;
}
