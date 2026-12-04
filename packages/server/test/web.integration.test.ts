import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Harness, slow } from "./harness.ts";

/**
 * Web only (Requirement 64), on a real database: a key made in the browser, Kiro's tools over
 * `POST /mcp` (MCP Streamable HTTP, as Kiro CLI calls them), the Familiar that brings, and Ghosts
 * from the repository's own CI. Skipped without TEST_DATABASE_URL.
 */
const DB_URL = process.env.TEST_DATABASE_URL;

describe.skipIf(!DB_URL)("RepoRealm on the web only", () => {
  const h = new Harness();
  const installation = { id: 4242, account: { id: 9001 } };
  const repository = { id: 7001, owner: { id: 9001 } };
  let session = "";
  let key = "";
  let n = 0;
  beforeAll(async () => {
    await h.start(DB_URL!);
    session = await h.signIn("mira");
  });
  afterAll(() => h.stop());

  const rpc = (method: string, params: unknown, token = key) =>
    fetch(`${h.base}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method, params }),
    });

  it("makes a key for Kiro from the browser session, for a Realm the Player is in", async () => {
    expect((await h.post("/api/tokens", session, { realmId: "gh-nope" })).status).toBe(403);
    const r = await h.post("/api/tokens", session, { realmId: Harness.REALM, label: "Kiro on my laptop" });
    expect(r.status).toBe(200);
    key = ((await r.json()) as { token: string }).token;
    expect(key.length).toBeGreaterThan(20);
    const list = (await (await fetch(`${h.base}/api/tokens`, { headers: { authorization: `Bearer ${session}` } })).json()) as { tokens: { label: string }[] };
    expect(list.tokens.map((t) => t.label)).toContain("Kiro on my laptop");
  });

  it("answers Kiro over MCP: initialize, the tools, and a call", async () => {
    expect((await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "kiro-test", version: "1" } }, "")).status).toBe(401);
    const init = (await (await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "kiro-test", version: "1" } })).json()) as { result: { serverInfo: { name: string } } };
    expect(init.result.serverInfo.name).toBe("reporealm");
    const tools = (await (await rpc("tools/list", {})).json()) as { result: { tools: { name: string }[] } };
    expect(tools.result.tools.map((t) => t.name).sort()).toEqual(["apply_commit_damage", "dispatch_agent_to_room", "get_dungeon_state", "post_notice", "report_progress"]);
    expect((await fetch(`${h.base}/mcp`, { headers: { authorization: `Bearer ${key}` } })).status).toBe(405);
  });

  it("brings the Familiar into the Crypt when Kiro reads it, and shows its progress", async () => {
    const m = h.client(session);
    await m.open();
    m.act({ type: "travel", to: { kind: "crypt", id: "spellbook-web" } });
    await m.until(() => m.area === "crypt:spellbook-web", 5000, "Crypt");
    const call = (name: string, args: unknown) => rpc("tools/call", { name, arguments: args }).then((r) => r.json() as Promise<{ result: { content: { text: string }[]; isError?: boolean } }>);
    const state = await call("get_dungeon_state", { repo: "crypt-keepers/spellbook-web" });
    expect(state.result.isError).toBeFalsy();
    expect(JSON.parse(state.result.content[0]!.text)).toMatchObject({ repo: "crypt-keepers/spellbook-web" });
    await m.until(() => m.entities().some((e) => e.kind === "familiar"), 5000, "Familiar");
    const progress = await call("report_progress", { message: "Fixing the brew test", status: "working" });
    expect(JSON.parse(progress.result.content[0]!.text)).toEqual({ ok: true });
    // A repository Mira can't read is refused, and brings nothing.
    const secret = await call("get_dungeon_state", { repo: "crypt-keepers/warden" });
    expect(secret.result.isError).toBe(true);
    m.close();
  });

  it("raises Ghosts from a failing CI run on main, and banishes them when it passes", async () => {
    const m = h.client(session);
    await m.open();
    m.act({ type: "travel", to: { kind: "crypt", id: "spellbook-web" } });
    await m.until(() => m.area === "crypt:spellbook-web", 5000, "Crypt");
    const ghosts = () => m.entities().filter((e) => e.kind === "ghost" && (e as { testId?: string }).testId?.includes(" > CI: "));
    h.gh.ciFailuresBySuite[777] = [{ check: "test", path: "src/lib/brew.test.ts", title: "brew pours ale", message: "expected 3 to be 4" }];
    const suite = (id: number, conclusion: string) => ({ action: "completed", check_suite: { id, conclusion, status: "completed", head_branch: "main", head_sha: "d".repeat(40), updated_at: new Date().toISOString(), pull_requests: [] }, repository, installation });
    expect((await h.webhook("check_suite", suite(777, "failure"), "ci-1")).status).toBe(202);
    await m.until(() => ghosts().length === 1, 5000, "CI Ghost");
    expect(await h.db.ghost.count({ where: { testId: { contains: " > CI: " } } })).toBe(1);
    expect((await h.webhook("check_suite", suite(778, "success"), "ci-2")).status).toBe(202);
    await m.until(() => ghosts().length === 0, 5000, "banished");
    await expect.poll(() => h.db.ghost.count({ where: { testId: { contains: " > CI: " } } }), { timeout: slow(5000) }).toBe(0);
    m.close();
  });
});
