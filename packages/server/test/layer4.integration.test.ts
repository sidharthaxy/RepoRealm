import { mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import type { Entity, FamiliarEntity } from "@reporealm/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FamiliarBridge } from "../../cli/src/acp/bridge.ts";
import { Harness, type Client, slow } from "./harness.ts";

/**
 * Layer 4 end to end (task 31): a Familiar_Bridge (`rr familiar`) runs the fake ACP agent
 * (never `kiro-cli`, rule 13) against a real Server and database. The Familiar appears in the
 * bridge's Crypt, acts out the agent's updates, walks to the file's Room, asks permission in
 * the world, fizzles on a terminal or timeout denial, refuses summons while busy or absent,
 * answers MCP calls, and never changes an enemy without a real Test_Run.
 */

const DB_URL = process.env.TEST_DATABASE_URL;
const WEB = "crypt:spellbook-web";
const REPO = "crypt-keepers/spellbook-web";
const TEST_FILE = "src/lib/brew.test.ts";
const TEST_ID = `${TEST_FILE} > brew > steeps for three minutes`;
const GHOST = `ghost:spellbook-web:${TEST_ID}`;
const require = createRequire(import.meta.url);
const TSX = join(dirname(require.resolve("tsx/package.json")), "dist", "cli.mjs");
const FAKE_AGENT = fileURLToPath(new URL("../../cli/src/acp/fake-agent.ts", import.meta.url));
let runN = 0;
const testRun = (status: "pass" | "fail") => ({
  repo: REPO,
  runId: `l4-run-${String(++runN).padStart(4, "0")}`,
  commitSha: "a".repeat(40),
  runAt: 1_800_000_000_000 + runN,
  testFiles: [TEST_FILE],
  results: [{ testId: TEST_ID, testFile: TEST_FILE, status, ...(status === "fail" ? { failureMessage: "AssertionError: expected 120 to be 180" } : {}) }],
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const familiar = (c: Client) => c.entities().find((e) => e.kind === "familiar") as FamiliarEntity | undefined;
const toasts = (c: Client) => c.notes.flatMap((n) => (n.kind === "toast" ? [n.text] : []));

describe.skipIf(!DB_URL)("Layer 4: Familiars over ACP and the MCP tools (database)", () => {
  const h = new Harness();
  const cwd = mkdtempSync(join(tmpdir(), "rr-familiar-"));
  let mira = "";
  let token = "";
  let m: Client;
  const bridges: FamiliarBridge[] = [];
  const logs: string[] = [];
  /** Every Familiar action the client saw, in order (deduplicated runs). */
  const seen: { action: string; room?: string; at: number }[] = [];

  const bridge = async (opts: { stdin?: PassThrough; permissionTimeoutMs?: number } = {}) => {
    const b = new FamiliarBridge({ server: h.base, token, repo: REPO, cwd, agent: [process.execPath, TSX, FAKE_AGENT], stdin: opts.stdin ?? null, log: (s) => logs.push(s), ...(opts.permissionTimeoutMs ? { permissionTimeoutMs: opts.permissionTimeoutMs } : {}) });
    bridges.push(b);
    await b.start();
    return b;
  };
  const summonAndWaitForPermission = async () => {
    const before = m.notes.length;
    m.act({ type: "summon", ghostId: GHOST });
    await m.until(() => m.notes.slice(before).some((n) => n.kind === "permission" && n.request), 8000, "permission request");
    return m.notes.slice(before).find((n) => n.kind === "permission" && n.request) as Extract<(typeof m.notes)[number], { kind: "permission" }>;
  };
  const idle = () => m.until(() => !logs.at(-1)?.startsWith("Summoned") && familiar(m)?.action !== "ask", 8000, "idle");

  beforeAll(async () => {
    // 300 ms between updates: under the bridge's 5 actions per second, so none are dropped.
    process.env.FAKE_AGENT_SPEED = "0.5";
    await h.start(DB_URL!);
    mira = await h.signIn("mira");
    token = await h.repoToken(mira);
    m = h.client(mira);
    await m.open();
    await m.goto(WEB, { type: "travel", to: { kind: "crypt", id: "spellbook-web" } });
    m.socket.on("delta", () =>
      setTimeout(() => {
        const f = familiar(m);
        if (f && seen.at(-1)?.action !== f.action) seen.push({ action: f.action, room: f.room, at: Date.now() });
      }, 0),
    );
    expect((await h.post("/api/test-runs", token, testRun("fail"))).status).toBe(202);
    await m.until(() => !!m.entity(GHOST), 3000, "Ghost");
  }, slow(30_000));

  afterAll(async () => {
    for (const b of bridges) await b.stop();
    m?.close();
    await h.stop();
  });

  it("refuses a summon when no Familiar is connected", async () => {
    m.act({ type: "summon", ghostId: GHOST });
    await m.until(() => toasts(m).some((t) => t.startsWith("No Familiar yet")), 3000, "absent toast");
    expect(familiar(m)).toBeUndefined();
  });

  it("a bridge brings the Familiar into its repository's Crypt", async () => {
    await bridge();
    await m.until(() => !!familiar(m), 3000, "Familiar appears");
    expect(familiar(m)!.owner).toBe(m.snapshot!.self.id);
  });

  it("a summon runs the agent: actions show within a second, the Familiar walks to the file's Room, and asks permission in the world", async () => {
    const t0 = Date.now();
    const p = await summonAndWaitForPermission();
    const firstAction = seen.find((s) => s.at >= t0 && s.action !== "follow");
    expect(firstAction).toBeDefined();
    expect(firstAction!.at - t0).toBeLessThan(1000 + 300); // the first update comes 300 ms after the prompt
    await m.until(() => familiar(m)?.action === "ask", 2000, "Familiar raises its hand");
    await sleep(50);
    expect(seen.filter((s) => s.at >= t0).map((s) => s.action)).toEqual(expect.arrayContaining(["plan", "study", "attack", "ask"]));
    expect(familiar(m)!.room).toBe("src/lib"); // brew.ts lives in src/lib
    expect(p.request).toMatchObject({ familiarName: "Kiro", title: "pnpm rr test --changed src/lib/brew.ts", kind: "execute" });

    // A summon while Kiro works is refused (Requirement 15.6).
    m.act({ type: "summon", ghostId: GHOST });
    await m.until(() => toasts(m).some((t) => t.includes("already working")), 3000, "busy toast");

    // Approve in the world: the agent carries on and finishes.
    m.act({ type: "decision", requestId: p.request!.requestId, allow: true });
    await m.until(() => logs.includes("Allowed in RepoRealm."), 3000, "decision reaches the bridge");
    await m.until(() => seen.filter((s) => s.at >= t0).some((s) => s.action === "cast"), 5000, "cast after approval");
    await sleep(1200);
    // The agent "fixed" the test, but only a real Test_Run banishes the Ghost (rule 8).
    expect(m.entity(GHOST)).toBeDefined();
  });

  it("denying in the terminal makes the Familiar fizzle and clears the world prompt", async () => {
    for (const b of bridges.splice(0)) await b.stop();
    const stdin = new PassThrough();
    await bridge({ stdin });
    await m.until(() => familiar(m)?.action !== "lost" && !!familiar(m), 3000, "Familiar back");
    const t0 = Date.now();
    await summonAndWaitForPermission();
    stdin.write("n\n");
    await m.until(() => seen.some((s) => s.at >= t0 && s.action === "fizzle"), 3000, "fizzle");
    await m.until(() => m.last("permission")?.request === null, 3000, "prompt cleared");
    expect(logs).toContain("Denied in the terminal.");
  });

  it("an unanswered request is denied after the timeout and the Familiar fizzles", async () => {
    for (const b of bridges.splice(0)) await b.stop();
    await bridge({ permissionTimeoutMs: 400 });
    await m.until(() => familiar(m)?.action !== "lost" && !!familiar(m), 3000, "Familiar back");
    await idle();
    const t0 = Date.now();
    await summonAndWaitForPermission();
    await m.until(() => seen.some((s) => s.at >= t0 && s.action === "fizzle"), 3000, "timeout fizzle");
    expect(logs).toContain("No answer in 0.4 s: denied.");
    expect(m.entity(GHOST)).toBeDefined();
  });

  it("the latest bridge for a Player wins", async () => {
    const old = bridges.at(-1)!;
    await bridge();
    await m.until(() => logs.some((l) => l.startsWith("Another `rr familiar` took over")), 3000, "old bridge stops");
    await old.finished;
    await sleep(300);
    expect(familiar(m)?.action).not.toBe("lost");
  });

  it("MCP: reads dungeon state, dispatches the Familiar, reports progress, and records commit claims without touching enemies", async () => {
    const state = (await (await h.post("/api/mcp/get_dungeon_state", token, {})).json()) as { repo: string; ghosts: { testId: string }[]; rooms: { id: string }[] };
    expect(state.repo).toBe(REPO);
    expect(state.ghosts.map((g) => g.testId)).toContain(TEST_ID);
    expect(state.rooms.map((r) => r.id)).toContain("src/components");

    expect(await (await h.post("/api/mcp/dispatch_agent_to_room", token, { room: "src/components" })).json()).toMatchObject({ ok: true });
    await m.until(() => familiar(m)?.room === "src/components", 3000, "dispatch");
    expect(await (await h.post("/api/mcp/dispatch_agent_to_room", token, { room: "no/such/room" })).json()).toMatchObject({ ok: false });

    expect(await (await h.post("/api/mcp/report_progress", token, { message: "Reading the cauldron code", status: "working" })).json()).toEqual({ ok: true });
    await m.until(() => m.notes.some((n) => n.kind === "chat" && n.body === "Reading the cauldron code"), 3000, "progress line");

    // Invalid input and other people's repositories change nothing.
    expect((await h.post("/api/mcp/report_progress", token, { message: "" })).status).toBe(400);
    expect((await h.post("/api/mcp/apply_commit_damage", token, { repo: REPO, commitSha: "abc1234" })).status).toBe(400);
    expect((await h.post("/api/mcp/get_dungeon_state", token, { repo: "crypt-keepers/grimoire-api" })).status).toBe(403);
    expect((await h.post("/api/mcp/nope", token, {})).status).toBe(404);
    expect((await h.post("/api/mcp/get_dungeon_state", "rr_bad", {})).status).toBe(401);

    // A commit claim credits the Merge_Lich damage of a later PR run to the agent's Player:
    // only for a commit GitHub shows Mira (the token's Player) as the author of.
    const sha = "e".repeat(40);
    const theirs = "f".repeat(40);
    const web = h.gh.org.repos.find((r) => r.fullName === REPO)!;
    web.commits[sha] = { author: "mira", files: ["src/lib/brew.ts"], green: false };
    web.commits[theirs] = { author: "tobias", files: ["src/lib/brew.ts"], green: false };
    expect((await h.post("/api/mcp/apply_commit_damage", token, { repo: REPO, commitSha: theirs })).status).toBe(403);
    expect((await h.post("/api/mcp/apply_commit_damage", token, { repo: REPO, commitSha: "0".repeat(40) })).status).toBe(403);
    expect(await h.db.agentCommitClaim.count()).toBe(0);
    expect(await (await h.post("/api/mcp/apply_commit_damage", token, { repo: REPO, commitSha: sha })).json()).toMatchObject({ ok: true });
    expect(await h.db.agentCommitClaim.count()).toBe(1);
    const repo = { id: 7001, owner: { id: 9001 } };
    const installation = { id: 4242, account: { id: 9001 } };
    const pull = { number: 77, title: "Steep longer", state: "open", merged: false, base: { ref: "main" }, head: { sha }, html_url: "https://github.com/crypt-keepers/spellbook-web/pull/77", updated_at: new Date().toISOString() };
    await h.webhook("pull_request", { action: "opened", pull_request: pull, repository: repo, installation }, "l4-pr-1");
    const prRun = (failing: boolean) => ({ ...testRun(failing ? "fail" : "pass"), commitSha: sha, prNumber: 77 });
    const tobias = await h.repoToken(await h.signIn("tobias"));
    expect((await h.post("/api/test-runs", tobias, prRun(true))).status).toBe(202);
    await m.until(() => m.entities().some((e: Entity) => e.kind === "lich"), 3000, "Lich");
    // The claim alone did no damage.
    expect((m.entities().find((e) => e.kind === "lich") as Entity & { hp: number }).hp).toBe(1);
    await h.post("/api/test-runs", tobias, prRun(false));
    await m.until(() => !m.entities().some((e) => e.kind === "lich"), 3000, "Lich defeated");
    const xp = await h.db.xpEvent.findFirstOrThrow({ where: { eventKey: { startsWith: "lich:" } } });
    const miraId = (await h.db.player.findFirstOrThrow({ where: { login: "mira" } })).id;
    expect(xp.playerId).toBe(miraId); // tobias submitted the run; mira's agent made the commit
  });

  it("a dropped bridge leaves a 'lost' Familiar, and enemies only change through Test_Runs", async () => {
    for (const b of bridges.splice(0)) await b.stop();
    await m.until(() => familiar(m)?.action === "lost", 3000, "lost");
    await sleep(1000);
    expect(familiar(m)?.action).toBe("lost"); // still shown during the 30 s grace period
    expect(m.entity(GHOST)).toBeDefined();
    m.act({ type: "summon", ghostId: GHOST });
    await m.until(() => toasts(m).filter((t) => t.startsWith("No Familiar yet")).length >= 2, 3000, "lost refuses summons");
    await h.post("/api/test-runs", token, testRun("pass"));
    await m.until(() => !m.entity(GHOST), 3000, "a real passing run banishes the Ghost");
  });
});
