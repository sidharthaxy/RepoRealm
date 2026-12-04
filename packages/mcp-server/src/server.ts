import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { MCP_TOOL_SCHEMAS, type McpToolName } from "@reporealm/shared/schemas";

/**
 * RepoRealm tools for a Kiro agent (Requirement 16). Every tool validates its input with the
 * shared Zod schema and forwards to `POST /api/mcp/:tool` on the RepoRealm server with the
 * user's Repo_Token. No tool can change an enemy: damage only comes from a real Test_Run.
 */

export type Forward = (tool: McpToolName, args: unknown) => Promise<{ status: number; body: unknown }>;

const TOOLS: Record<McpToolName, { title: string; description: string }> = {
  get_dungeon_state: {
    title: "Get dungeon state",
    description:
      "Read the RepoRealm view of a repository: Rooms (folders) with their Ghosts (failing tests), Gremlins (open issues), spike traps (lint errors), and the Merge Lich if a pull request is failing. Use it to pick what to fix. `repo` is `owner/name` (the GitHub remote of the folder you work in). Call it first: it also brings your Familiar into that repository's Crypt so teammates see you working.",
  },
  dispatch_agent_to_room: {
    title: "Send the Familiar to a Room",
    description:
      "Walk your Familiar to the Room for a folder (path relative to the repository root, `/` for the Lobby) so teammates can see where you are working. Call get_dungeon_state for the repository first.",
  },
  report_progress: {
    title: "Report progress",
    description:
      "Show a short progress note (200 characters or fewer) above your Familiar. `status` is working, blocked, or done. Summaries only: never include file contents, secrets, or command output.",
  },
  apply_commit_damage: {
    title: "Claim a commit for the Merge Lich fight",
    description:
      "Record that a commit you pushed (full 40-character SHA from `git rev-parse HEAD`; `repo` is `owner/name`) is your fix, so XP for damaging the Merge Lich is credited to you when its Test_Run passes. This does not damage the Lich by itself; only a Test_Run with passing tests does.",
  },
  post_notice: {
    title: "Post a note to a Guild's notice board",
    description:
      "Pin a short note (500 characters or fewer) to the notice board of one of your own Guilds. `guild` is the GitHub team's slug. Counts and summaries only: never include names of people, file contents, secrets, or command output. It changes nothing else, and only a few notes an hour are accepted.",
  },
};

function text(t: string, isError = false): CallToolResult {
  return { content: [{ type: "text", text: t }], isError };
}

export function errorMessage(status: number, body: unknown): string {
  const e = (body as { error?: { code?: string; message?: string } } | null)?.error;
  return `RepoRealm error ${status}${e?.code ? ` (${e.code})` : ""}: ${e?.message ?? "request failed"}`;
}

export function createServer(forward: Forward): McpServer {
  const server = new McpServer({ name: "reporealm", version: "0.1.0" });
  for (const name of Object.keys(TOOLS) as McpToolName[]) {
    const schema = MCP_TOOL_SCHEMAS[name];
    server.registerTool(name, { ...TOOLS[name], inputSchema: schema.shape }, async (args: unknown) => {
      const parsed = schema.safeParse(args ?? {});
      if (!parsed.success) return text(`Invalid input: ${parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ")}`, true);
      try {
        const { status, body } = await forward(name, parsed.data);
        if (status >= 400) return text(errorMessage(status, body), true);
        return text(JSON.stringify(body, null, 2), (body as { ok?: boolean } | null)?.ok === false);
      } catch (err) {
        return text(`Couldn't reach the RepoRealm server: ${(err as Error).message}`, true);
      }
    });
  }
  return server;
}
