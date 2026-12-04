/**
 * What Kiro CLI needs to reach RepoRealm over the web (Requirement 64.3): the Server's `/mcp`
 * address and a personal key. Kiro reads `~/.kiro/settings/mcp.json`; nothing else is installed.
 */
export const KIRO_CONFIG_PATH = "~/.kiro/settings/mcp.json";

export function kiroMcpConfig(serverUrl: string, token: string): string {
  const url = `${serverUrl.replace(/\/+$/, "")}/mcp`;
  return JSON.stringify({ mcpServers: { reporealm: { url, headers: { Authorization: `Bearer ${token}` }, autoApprove: ["get_dungeon_state", "report_progress", "dispatch_agent_to_room"] } } }, null, 2);
}

/** What to tell Kiro once it is connected: one line the agent can follow. */
export const KIRO_FIRST_PROMPT = "Use the reporealm tools: call get_dungeon_state for this repository, pick a Ghost, fix it, and report_progress as you go.";
