import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { httpForward, resolve } from "../src/index.ts";
import { createServer, type Forward } from "../src/server.ts";

async function connect(forward: Forward) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createServer(forward).connect(a);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(b);
  return client;
}

const first = (r: unknown) => ((r as { content: { text: string }[] }).content[0]?.text ?? "");

describe("reporealm MCP server", () => {
  it("lists the five tools with descriptions and input schemas", async () => {
    const c = await connect(async () => ({ status: 200, body: {} }));
    const { tools } = await c.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["apply_commit_damage", "dispatch_agent_to_room", "get_dungeon_state", "post_notice", "report_progress"]);
    for (const t of tools) expect(t.description?.length).toBeGreaterThan(40);
    expect(tools.find((t) => t.name === "apply_commit_damage")?.inputSchema.required).toEqual(["repo", "commitSha"]);
  });

  it("forwards valid calls and returns the server's JSON", async () => {
    const calls: [string, unknown][] = [];
    const c = await connect(async (tool, args) => {
      calls.push([tool, args]);
      return { status: 200, body: { ok: true, message: "heading there" } };
    });
    const r = await c.callTool({ name: "dispatch_agent_to_room", arguments: { room: "src/spells" } });
    expect(r.isError).toBe(false);
    expect(JSON.parse(first(r))).toEqual({ ok: true, message: "heading there" });
    expect(calls).toEqual([["dispatch_agent_to_room", { room: "src/spells" }]]);
  });

  it("rejects invalid input without calling the server", async () => {
    let called = false;
    const c = await connect(async () => {
      called = true;
      return { status: 200, body: {} };
    });
    const r = await c.callTool({ name: "apply_commit_damage", arguments: { repo: "a/b", commitSha: "not-a-sha" } });
    expect(r.isError).toBe(true);
    const r2 = await c.callTool({ name: "report_progress", arguments: { message: "x".repeat(201) } });
    expect(r2.isError).toBe(true);
    for (const bad of [{ guild: "web", text: "x".repeat(501) }, { guild: "web", text: "  " }, { guild: "", text: "x" }, { guild: "web", text: "bell \u0007" }, { text: "x" }]) expect((await c.callTool({ name: "post_notice", arguments: bad })).isError, JSON.stringify(bad).slice(0, 60)).toBe(true);
    expect(called).toBe(false);
  });

  it("turns server errors into tool errors", async () => {
    const c = await connect(async () => ({ status: 401, body: { error: { code: "unauthorized", message: "Run `rr login`." } } }));
    const r = await c.callTool({ name: "get_dungeon_state", arguments: {} });
    expect(r.isError).toBe(true);
    expect(first(r)).toContain("unauthorized");
    const c2 = await connect(async () => {
      throw new Error("ECONNREFUSED");
    });
    expect(first(await c2.callTool({ name: "get_dungeon_state", arguments: {} }))).toContain("ECONNREFUSED");
  });

  it("sends the Repo_Token as a bearer header and asks for login without one", async () => {
    let seen: { url: string; auth: string | null } | null = null;
    const fake = (async (url: string, init: RequestInit) => {
      seen = { url, auth: new Headers(init.headers).get("authorization") };
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;
    expect((await httpForward("http://rr.test", "tok", fake)("report_progress", { message: "hi" })).status).toBe(200);
    expect(seen).toEqual({ url: "http://rr.test/api/mcp/report_progress", auth: "Bearer tok" });
    expect((await httpForward("http://rr.test", null, fake)("report_progress", { message: "hi" })).status).toBe(401);
  });

  it("reads the token rr login saved, and RR_TOKEN overrides it", async () => {
    const dir = await mkdtemp(join(tmpdir(), "rr-mcp-"));
    await mkdir(join(dir, "reporealm"));
    await writeFile(join(dir, "reporealm", "credentials.json"), JSON.stringify({ current: "http://rr.test", profiles: { "http://rr.test": { token: "saved" } } }));
    expect(await resolve({ XDG_CONFIG_HOME: dir })).toEqual({ server: "http://rr.test", token: "saved" });
    expect(await resolve({ XDG_CONFIG_HOME: dir, RR_TOKEN: "env" })).toEqual({ server: "http://rr.test", token: "env" });
  });
});
