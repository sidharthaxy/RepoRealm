import { randomUUID } from "node:crypto";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer as createMcpServer } from "@reporealm/mcp-server";
import express, { type NextFunction, type Request, type Response, type Router } from "express";
import { MCP_TOOL_SCHEMAS, type McpToolName } from "@reporealm/shared/schemas";
import { rateLimit } from "express-rate-limit";
import type { Logger } from "pino";
import type { RepoTokenInfo } from "../auth/repoTokens.ts";
import type { Db } from "../db.ts";
import { HttpError } from "../realms/RealmHost.ts";
import { handleError, repoTokenGate, sendError, type TokenRequest } from "../http/util.ts";
import type { Realms } from "../realms/Realms.ts";

/** Notes one Repo_Token may pin in an hour. */
export const NOTICES_PER_HOUR = 10;

type ToolResult = { status: number; body: unknown };
const fail = (status: number, code: string, message: string): ToolResult => ({ status, body: { error: { code, message } } });

/**
 * One RepoRealm tool for one Repo_Token (Requirement 16). These read world state, move the
 * Familiar, and record commit claims; they import no enemy reducer and change no enemy (rule 8).
 * A tool call that names a repository the Player can read brings their Familiar there when no
 * `rr familiar` bridge is running: Kiro over the web (Requirement 64.4).
 */
export async function runMcpTool(realms: Realms, token: RepoTokenInfo, tool: McpToolName, raw: unknown): Promise<ToolResult> {
  const parsed = MCP_TOOL_SCHEMAS[tool].safeParse(raw ?? {});
  if (!parsed.success) return fail(400, "invalid_payload", parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; "));
  const host = await realms.hostForMember(token.realmId, token.playerId);
  if (!host) return fail(404, "unknown_realm", "That Realm isn't available.");
  const sim = host.runtime.sim;
  const remoteRepo = () => sim.players.get(token.playerId)?.familiar.remote?.repo;
  const seen = (repo: string) => new Promise<boolean>((resolve) => host.runtime.command((s) => resolve(s.familiarKiroSeen(token.playerId, repo))));
  try {
    switch (tool) {
      case "get_dungeon_state": {
        const body = parsed.data as { repo?: string };
        const repo = body.repo ?? remoteRepo();
        if (!repo) return fail(400, "invalid_payload", 'Say which repository: { repo: "owner/name" } (the GitHub remote of the folder you are working in).');
        const name = await host.readableRepo(token.playerId, repo);
        await seen(name);
        return { status: 200, body: sim.dungeonState(token.playerId, name) };
      }
      case "dispatch_agent_to_room": {
        const body = parsed.data as { room: string };
        const room = body.room === "/" ? "" : body.room.replace(/^\/+|\/+$/g, "");
        const repo = remoteRepo();
        if (repo) await seen(repo);
        const ok = await new Promise<boolean>((resolve) => host.runtime.command((s) => resolve(s.familiarDispatch(token.playerId, room))));
        return { status: 200, body: ok ? { ok: true, message: `The Familiar is heading to ${room || "the Lobby"}.` } : { ok: false, message: "The Familiar isn't in that repository's Crypt. Call get_dungeon_state with the repository first, and open RepoRealm in the browser to see it." } };
      }
      case "report_progress": {
        const body = parsed.data as { message: string; status?: string };
        const repo = remoteRepo();
        if (repo) await seen(repo);
        const ok = await new Promise<boolean>((resolve) => host.runtime.command((s) => resolve(s.familiarReport(token.playerId, body.message, body.status ?? "working"))));
        return { status: 200, body: ok ? { ok: true } : { ok: false, message: "No Familiar is out for this account. Call get_dungeon_state with the repository first, and keep RepoRealm open in the browser." } };
      }
      case "apply_commit_damage": {
        const body = parsed.data as { repo: string; commitSha: string };
        await host.recordAgentCommit(token.playerId, body.repo, body.commitSha);
        return { status: 200, body: { ok: true, message: "Recorded the commit. Damage to the Merge Lich comes only from tests that pass: the repository's GitHub checks, once the commit is pushed." } };
      }
      case "post_notice": {
        const body = parsed.data as { guild: string; text: string };
        const { guildName } = await host.postNotice(token.playerId, body.guild, body.text);
        return { status: 200, body: { ok: true, message: `Pinned to the ${guildName} Guild's notice board.` } };
      }
      default:
        return fail(404, "unknown_tool", "No MCP tool by that name.");
    }
  } catch (err) {
    if (err instanceof HttpError) return fail(err.status, err.code, err.message);
    throw err;
  }
}

/**
 * `POST /api/mcp/:tool` for the stdio MCP_Server, and `POST /mcp` for Kiro over the web
 * (Requirement 64.3): the same tools over MCP's Streamable HTTP transport, stateless, answered as
 * JSON, with the Repo_Token as a Bearer header. Rate limits and auth come before the body is read.
 */
export function mcpRoutes(deps: { db: Db; realms: Realms; log: Logger }): Router {
  const { db, realms, log } = deps;
  const r = express.Router();
  const gate = repoTokenGate({ db, log, prefix: "mcp", perIp: 600, perToken: 120 });
  const json = express.json({ limit: "64kb" });
  // Notes are for a digest now and then, so far fewer than other calls (Requirement 46.3).
  const notes = (key: (req: Request) => string, skip: (req: Request) => boolean) =>
    rateLimit({
      windowMs: 60 * 60_000,
      limit: NOTICES_PER_HOUR,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      identifier: "mcp-notice",
      keyGenerator: (req) => `mcp-notice:${key(req)}`,
      skip,
      handler: (_req, res) => sendError(res, 429, "too_many_notices", `At most ${NOTICES_PER_HOUR} notes an hour. Try again later.`),
    });
  const tokenId = (req: Request) => (req as TokenRequest).repoToken.id;
  // Only the tools themselves: never a name inherited from Object.prototype (`constructor`, `__proto__`).
  const knownTool = (req: Request, res: Response, next: NextFunction) => {
    if (!Object.hasOwn(MCP_TOOL_SCHEMAS, String(req.params.tool))) return sendError(res, 404, "unknown_tool", "No MCP tool by that name.");
    next();
  };

  r.post("/api/mcp/:tool", knownTool, ...gate, notes(tokenId, (req) => req.params.tool !== "post_notice"), json, async (req: Request, res) => {
    try {
      const out = await runMcpTool(realms, (req as TokenRequest).repoToken, String(req.params.tool) as McpToolName, req.body);
      res.status(out.status).json(out.body);
    } catch (err) {
      handleError(res, err, log);
    }
  });

  const isNoticeCall = (req: Request) => {
    const b = req.body as { method?: string; params?: { name?: string } } | undefined;
    return b?.method === "tools/call" && b.params?.name === "post_notice";
  };
  r.post("/mcp", ...gate, json, notes(tokenId, (req) => !isNoticeCall(req)), async (req: Request, res) => {
    const token = (req as TokenRequest).repoToken;
    try {
      const server = createMcpServer(async (tool, args) => runMcpTool(realms, token, tool, args));
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on("close", () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      log.warn({ err, request: randomUUID() }, "MCP request failed");
      if (!res.headersSent) res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null });
    }
  });
  // Stateless: no stream to open and no session to end.
  for (const method of ["get", "delete"] as const) r[method]("/mcp", (_req, res) => res.status(405).set("allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed. Send MCP requests with POST." }, id: null }));
  return r;
}
