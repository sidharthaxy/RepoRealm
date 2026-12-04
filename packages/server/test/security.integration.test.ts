import { randomBytes } from "node:crypto";
import { io as connect, type Socket } from "socket.io-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { IDLE_UNLOAD_MS } from "../src/realms/Realms.ts";
import { MAX_BRIDGES_PER_PLAYER, MAX_SOCKETS_PER_PLAYER } from "../src/realtime.ts";
import { Harness, type Client, slow } from "./harness.ts";

/**
 * Regression tests for the security review, on a real database with the fixture organization:
 * the Server decides runAt; pull-request runs count only for pull requests GitHub announced, at
 * their head; only a commit's author can claim it; claims follow GitHub read access; Repo_Tokens
 * are checked before bodies are read; socket and bridge counts are capped; Realms load only for
 * members, webhooks don't load them, and idle ones unload; webhook payloads are validated and a
 * failed delivery can be redelivered; the device flow is rate-limited and names the terminal.
 */

const DB_URL = process.env.TEST_DATABASE_URL;
const REPO = "crypt-keepers/spellbook-web";
const repository = { id: 7001, owner: { id: 9001 } };
const installation = { id: 4242, account: { id: 9001 } };
let delivery = 0;
const d = () => `sec-${++delivery}`;
let runN = 0;
const run = (file: string, status: "pass" | "fail", extra: Record<string, unknown> = {}) => ({
  repo: REPO,
  runId: `sec-run-${String(++runN).padStart(4, "0")}`,
  commitSha: "a".repeat(40),
  runAt: Date.now(),
  testFiles: [file],
  results: [{ testId: `${file} > t`, testFile: file, status }],
  ...extra,
});
const pull = (number: number, head: string, extra: Record<string, unknown> = {}) => ({
  number,
  title: `PR ${number}`,
  state: "open",
  merged: false,
  base: { ref: "main" },
  head: { sha: head },
  html_url: `https://github.com/crypt-keepers/spellbook-web/pull/${number}`,
  updated_at: new Date().toISOString(),
  ...extra,
});
const issue = (number: number, state: "open" | "closed") => ({ number, title: `Issue ${number}`, state, labels: [{ name: "bug" }], body: "", html_url: `https://github.com/crypt-keepers/spellbook-web/issues/${number}`, updated_at: new Date(Date.UTC(2026, 10, 26, 0, 0, number + (state === "closed" ? 30 : 0))).toISOString() });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function eventually(ok: () => Promise<boolean>, what: string, ms = 5000): Promise<void> {
  const end = Date.now() + slow(ms);
  while (!(await ok())) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(50);
  }
}
const bogusToken = () => `rr_${randomBytes(32).toString("base64url")}`;

describe.skipIf(!DB_URL)("Security review (database)", () => {
  const h = new Harness();
  let mira = "";
  let token = "";
  let m: Client;
  const sockets: Socket[] = [];
  const open = (path: string, auth: Record<string, unknown>) => {
    const s = connect(`${h.base}${path}`, { auth, transports: ["websocket"], reconnection: false, forceNew: true, timeout: slow(20_000) });
    sockets.push(s);
    return s;
  };
  const outcome = (s: Socket) => new Promise<string>((resolve) => {
    s.once("connect", () => resolve("connected"));
    s.once("connect_error", (e) => resolve(e.message));
  });

  beforeAll(async () => {
    await h.start(DB_URL!);
    mira = await h.signIn("mira");
    token = await h.repoToken(mira);
    m = h.client(mira);
    await m.open();
  }, slow(30_000));

  afterAll(async () => {
    for (const s of sockets) s.close();
    m?.close();
    await h.stop();
  });

  it("the Server decides runAt: a client clock far off is pulled into [now − 10 min, now + 1 min]", async () => {
    const t0 = Date.now();
    expect((await h.post("/api/test-runs", token, run("src/ahead.test.ts", "fail", { runAt: t0 + 10 * 365 * 86_400_000 }))).status).toBe(202);
    expect((await h.post("/api/test-runs", token, run("src/behind.test.ts", "fail", { runAt: 0 }))).status).toBe(202);
    const t1 = Date.now();
    const at = async (f: string) => Number((await h.db.testFileState.findFirstOrThrow({ where: { testFile: f } })).lastRunAt);
    expect(await at("src/ahead.test.ts")).toBeGreaterThanOrEqual(t0 + 60_000);
    expect(await at("src/ahead.test.ts")).toBeLessThanOrEqual(t1 + 60_000);
    expect(await at("src/behind.test.ts")).toBeGreaterThanOrEqual(t0 - 10 * 60_000);
    expect(await at("src/behind.test.ts")).toBeLessThanOrEqual(t1 - 10 * 60_000);
    // Lint runs too.
    const lint = (runId: string, runAt: number, errorCount: number) => ({ repo: REPO, runId, commitSha: "b".repeat(40), runAt, files: [{ path: "src/lib/brew.ts", errorCount }] });
    expect((await h.post("/api/lint-runs", token, lint("sec-lint-1", t0 + 365 * 86_400_000, 2))).status).toBe(202);
    expect(Number((await h.db.lintFile.findFirstOrThrow({ where: { filePath: "src/lib/brew.ts" } })).lastRunAt)).toBeLessThanOrEqual(Date.now() + 60_000);
  });

  it("pull-request runs count only for open pull requests to the default branch GitHub announced, at their head", async () => {
    const head = "c".repeat(40);
    const prRun = (pr: number, extra: Record<string, unknown> = {}) => run("src/pr.test.ts", "fail", { prNumber: pr, commitSha: head, ...extra });
    // Never announced: refused, and no pull request or Lich appears.
    const unknown = await h.post("/api/test-runs", token, prRun(501));
    expect(unknown.status).toBe(409);
    expect(((await unknown.json()) as { error: { code: string } }).error.code).toBe("unknown_pull_request");
    expect(await h.db.pullRequest.count()).toBe(0);
    // Announced: a run for another commit is refused and changes nothing; a run at its head counts.
    expect((await h.webhook("pull_request", { action: "opened", pull_request: pull(502, head), repository, installation }, d())).status).toBe(202);
    const stale = await h.post("/api/test-runs", token, prRun(502, { prHeadSha: "b".repeat(40) }));
    expect(stale.status).toBe(409);
    expect(((await stale.json()) as { error: { code: string } }).error.code).toBe("stale_head");
    expect(await h.db.pullRequest.findFirstOrThrow({ where: { number: 502 } })).toMatchObject({ hp: 0, status: "none", lastRunId: null });
    expect((await h.post("/api/test-runs", token, prRun(502, { prHeadSha: head }))).status).toBe(202);
    expect(await h.db.pullRequest.findFirstOrThrow({ where: { number: 502 } })).toMatchObject({ hp: 1, status: "active" });
    // Against another branch, or closed: refused.
    await h.webhook("pull_request", { action: "opened", pull_request: pull(503, head, { base: { ref: "develop" } }), repository, installation }, d());
    expect((await h.post("/api/test-runs", token, prRun(503))).status).toBe(409);
    await h.webhook("pull_request", { action: "closed", pull_request: pull(502, head, { state: "closed", updated_at: new Date(Date.now() + 60_000).toISOString() }), repository, installation }, d());
    expect((await h.post("/api/test-runs", token, prRun(502))).status).toBe(409);
    expect(await h.db.pullRequest.count()).toBe(2);
  });

  it("a commit is claimed only for its GitHub author, or the author of an open pull request at that head", async () => {
    const web = h.gh.org.repos.find((r) => r.fullName === REPO)!;
    const mine = "1".repeat(40);
    const theirs = "2".repeat(40);
    const prHead = "3".repeat(40);
    web.commits[mine] = { author: "mira", files: [], green: false };
    web.commits[theirs] = { author: "tobias", files: [], green: false };
    web.commits[prHead] = { author: null, files: [], green: false };
    web.pulls.push({ number: 610, title: "Kiro's fix", state: "open", baseRef: "main", headSha: prHead, url: "", updatedAt: 1, author: "mira" });
    try {
      const claim = (t: string, commitSha: string) => h.post("/api/mcp/apply_commit_damage", t, { repo: REPO, commitSha });
      expect((await claim(token, theirs)).status).toBe(403);
      expect((await claim(token, "4".repeat(40))).status).toBe(403); // GitHub doesn't know it
      expect(await h.db.agentCommitClaim.count()).toBe(0);
      expect((await claim(token, mine)).status).toBe(200);
      expect((await claim(token, prHead)).status).toBe(200);
      expect((await h.db.agentCommitClaim.findMany({ orderBy: { commitSha: "asc" } })).map((c) => c.commitSha)).toEqual([mine, prHead]);
      // Tobias can't claim either of Mira's.
      const tobias = await h.repoToken(await h.signIn("tobias"));
      expect((await claim(tobias, prHead)).status).toBe(403);
      expect((await claim(tobias, mine)).status).toBe(403);
    } finally {
      web.pulls.pop();
    }
  });

  it("claims follow GitHub read access: the host checks again, and a refusal reads like a taken quest", async () => {
    const t = h.client(await h.signIn("tobias"));
    await t.open();
    await t.goto("crypt:spellbook-web", { type: "travel", to: { kind: "crypt", id: "spellbook-web" } });
    expect((await h.post("/api/test-runs", token, run("src/claim.test.ts", "fail"))).status).toBe(202);
    const ghostId = "ghost:spellbook-web:src/claim.test.ts > t";
    await t.until(() => !!t.entity(ghostId), 3000, "Ghost");
    // GitHub takes Tobias's access away; the world hasn't heard yet (no webhook), the cache has expired.
    const tobiasId = t.snapshot!.self.id;
    h.gh.org.permissions.tobias = { "spellbook-web": "none" };
    await h.db.repoAccess.deleteMany({ where: { playerId: tobiasId } });
    try {
      t.act({ type: "claim", id: ghostId });
      await t.until(() => t.notes.some((n) => n.kind === "toast" && n.text === "Someone else already claimed this."), 3000, "refusal");
      await sleep(200);
      expect((await h.db.ghost.findFirstOrThrow({ where: { testId: "src/claim.test.ts > t" } })).claimantId).toBeNull();
    } finally {
      delete h.gh.org.permissions.tobias;
      await h.db.repoAccess.deleteMany({ where: { playerId: tobiasId } });
      t.close();
    }
  });

  it("MCP tool names are own properties only: /api/mcp/constructor is a 404, not a hang", async () => {
    for (const name of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
      const res = await fetch(`${h.base}/api/mcp/${name}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: "{}", signal: AbortSignal.timeout(slow(3000)) });
      expect(res.status, name).toBe(404);
    }
  });

  it("caps sockets: three Familiar_Bridges and five world connections per Player; every bridge event is throttled", async () => {
    const bridges = Array.from({ length: MAX_BRIDGES_PER_PLAYER }, () => open("/familiar", { token }));
    expect(await Promise.all(bridges.map(outcome))).toEqual(Array(MAX_BRIDGES_PER_PLAYER).fill("connected"));
    expect(await outcome(open("/familiar", { token }))).toBe("too_many_bridges");
    // Hellos read the database and GitHub: a burst of three, then refused.
    const hello = () => bridges[0]!.timeout(slow(2000)).emitWithAck("familiar:hello", { repo: REPO }) as Promise<{ ok: boolean; message: string }>;
    // Sent together, so a far database's slower answers don't refill the bucket in between.
    const acks = await Promise.all([hello(), hello(), hello(), hello()]);
    expect(acks.slice(0, 3).every((a) => a.ok)).toBe(true);
    expect(acks[3]).toMatchObject({ ok: false, message: expect.stringMatching(/Too many hellos/) });
    // A bridge that leaves frees its place.
    bridges[2]!.close();
    await sleep(100);
    const replacement = open("/familiar", { token });
    expect(await outcome(replacement)).toBe("connected");
    for (const b of [...bridges, replacement]) b.close();

    // The Client `m` is one of Mira's world connections already.
    const tabs = Array.from({ length: MAX_SOCKETS_PER_PLAYER - 1 }, () => open("", { token: mira, realm: Harness.REALM }));
    expect(await Promise.all(tabs.map(outcome))).toEqual(Array(MAX_SOCKETS_PER_PLAYER - 1).fill("connected"));
    expect(await outcome(open("", { token: mira, realm: Harness.REALM }))).toBe("too_many_connections");
    for (const s of tabs) s.close();
    await sleep(100);
    const again = open("", { token: mira, realm: Harness.REALM });
    expect(await outcome(again)).toBe("connected");
    again.close();
    await sleep(100);
  });

  it("a Realm loads only for its members; webhooks for an unloaded Realm persist without loading it; idle Realms unload", async () => {
    // Pip is in the organization but leaves it; the Realm isn't loaded after a restart.
    const pip = await h.signIn("pip");
    await h.db.orgMember.deleteMany({ where: { player: { login: "pip" } } });
    m.close();
    await h.shutdown();
    await h.boot();
    expect(await outcome(open("", { token: pip, realm: Harness.REALM }))).toBe("no_access");
    const layout = await fetch(`${h.base}/api/areas/hall:web/layout?realm=${Harness.REALM}`, { headers: { authorization: `Bearer ${pip}` } });
    expect(layout.status).toBe(404);
    expect((await h.post("/api/guilds/web/settings", pip, { realm: Harness.REALM, foyer: "open" }, "PATCH")).status).toBe(404);
    expect(await h.realms.loaded(Harness.REALM)).toBeNull();

    // Webhooks while nobody is in: stored with the same reducers (and XP), the Realm stays unloaded.
    expect((await h.webhook("issues", { action: "opened", issue: issue(77, "open"), repository, installation, sender: { login: "wren" } }, d())).status).toBe(202);
    expect((await h.webhook("issues", { action: "closed", issue: issue(77, "closed"), repository, installation, sender: { login: "mira" } }, d())).status).toBe(202);
    expect((await h.webhook("pull_request", { action: "opened", pull_request: pull(520, "d".repeat(40)), repository, installation }, d())).status).toBe(202);
    await eventually(async () => (await h.db.pullRequest.count({ where: { number: 520 } })) === 1, "stored pull request");
    await eventually(async () => (await h.db.issue.findFirst({ where: { number: 77 } }))?.state === "closed", "stored issue");
    const miraId = (await h.db.player.findFirstOrThrow({ where: { login: "mira" } })).id;
    expect(await h.db.xpEvent.count({ where: { playerId: miraId, eventKey: { startsWith: "gremlin:spellbook-web#77" } } })).toBe(1);
    expect(await h.realms.loaded(Harness.REALM)).toBeNull();

    // A member loads it.
    m = h.client(mira);
    await m.open();
    expect(await h.realms.loaded(Harness.REALM)).not.toBeNull();
    expect((await h.post("/api/test-runs", token, run("src/idle.test.ts", "fail"))).status).toBe(202);

    // Idle: not while someone is in it; once everyone has left, it unloads (never the Demo_Realm).
    expect(h.realms.sweep(Date.now() + IDLE_UNLOAD_MS + 1)).toEqual([]);
    m.close();
    await eventually(async () => (await h.realms.loaded(Harness.REALM))?.runtime.connectedPlayers().length === 0, "disconnect");
    const host = (await h.realms.loaded(Harness.REALM))!;
    for (const pid of host.runtime.connectedPlayers().concat([...host.runtime.sim.players.keys()])) host.runtime.kick(pid, "test");
    await sleep(100);
    expect(h.realms.sweep(Date.now() + 1000)).toEqual([]); // used too recently
    expect(h.realms.sweep(Date.now() + IDLE_UNLOAD_MS + 1)).toEqual([Harness.REALM]);
    expect(await h.realms.loaded(Harness.REALM)).toBeNull();
    expect(h.realms.demo.sim.world.isDemo).toBe(true);
    m = h.client(mira);
    await m.open(); // loads again
  });

  it("webhooks: invalid payloads change nothing, a failed delivery can be redelivered, old deliveries are pruned", async () => {
    // A fresh webhook route prunes on its first delivery.
    m.close();
    await h.shutdown();
    await h.boot();
    m = h.client(mira);
    await m.open();
    const day = 86_400_000;
    await h.db.processedDelivery.createMany({ data: [{ deliveryId: "old-1", receivedAt: new Date(Date.now() - 8 * day) }, { deliveryId: "recent-1", receivedAt: new Date(Date.now() - day) }] });

    const bad = await h.webhook("pull_request", { action: "opened", pull_request: { ...pull(530, "e".repeat(40)), number: "530" }, repository, installation }, "bad-1");
    expect(bad.status).toBe(400);
    expect(await h.db.processedDelivery.findUnique({ where: { deliveryId: "bad-1" } })).toBeNull();
    expect((await h.webhook("issues", { action: "opened", issue: { ...issue(80, "open"), labels: "bug" }, repository, installation }, d())).status).toBe(400);
    expect((await h.webhook("check_suite", { action: "completed", check_suite: { id: 1, pull_requests: [{ number: 1 }], head_sha: "../../etc" }, repository, installation }, d())).status).toBe(400);
    expect(await h.db.issue.count({ where: { number: 80 } })).toBe(0);
    expect(await h.db.pullRequest.count({ where: { number: 530 } })).toBe(0);

    // The first accepted delivery prunes ids older than 7 days.
    expect((await h.webhook("pull_request", { action: "opened", pull_request: pull(531, "f".repeat(40)), repository, installation }, d())).status).toBe(202);
    await eventually(async () => !(await h.db.processedDelivery.findUnique({ where: { deliveryId: "old-1" } })), "old delivery pruned");
    expect(await h.db.processedDelivery.findUnique({ where: { deliveryId: "recent-1" } })).not.toBeNull();

    // GitHub is down while the delivery is handled: it is forgotten, so the redelivery counts.
    const real = h.gh.failedChecks.bind(h.gh);
    h.gh.failedChecks = async () => {
      throw new Error("GitHub is down");
    };
    const suite = { action: "completed", check_suite: { id: 7777, status: "completed", conclusion: "failure", head_branch: "feature", head_sha: "f".repeat(40), pull_requests: [{ number: 531 }] }, repository, installation };
    try {
      expect((await h.webhook("check_suite", suite, "suite-1")).status).toBe(202);
      await eventually(async () => !(await h.db.processedDelivery.findUnique({ where: { deliveryId: "suite-1" } })), "failed delivery forgotten");
    } finally {
      h.gh.failedChecks = real;
    }
    h.gh.org.repos.find((r) => r.id === 7001)!.checks[7777] = 2;
    expect((await h.webhook("check_suite", suite, "suite-1")).status).toBe(202);
    await eventually(async () => (await h.db.pullRequest.findFirst({ where: { number: 531 } }))?.hp === 2, "redelivery handled");
    expect((await h.webhook("check_suite", suite, "suite-1")).status).toBe(200); // now a duplicate
  });

  it("Repo_Token routes check the token before reading a body, and made-up tokens share one per-address limit", async () => {
    const remaining = (res: Response, policy: string) => Number(new RegExp(`"${policy}"; r=(\\d+)`).exec(res.headers.get("ratelimit") ?? "")?.[1] ?? NaN);
    const raw = (path: string, t: string, body: string) => fetch(`${h.base}${path}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${t}` }, body });
    // Not JSON at all: an unknown token is refused before the body is parsed.
    expect((await raw("/api/test-runs", bogusToken(), "{not json")).status).toBe(401);
    expect((await raw("/api/mcp/report_progress", bogusToken(), "{not json")).status).toBe(401);
    // Each new made-up token draws from the same per-address allowance.
    const a = await raw("/api/test-runs", bogusToken(), "{}");
    const b = await raw("/api/test-runs", bogusToken(), "{}");
    expect(a.status).toBe(401);
    expect(remaining(b, "ingest-ip")).toBe(remaining(a, "ingest-ip") - 1);
    expect(b.headers.get("ratelimit")).not.toContain("ingest-token");
    // A real token gets its own per-token allowance on top.
    const ok = await h.post("/api/lint-runs", token, { repo: REPO, runId: "sec-lint-9", commitSha: "b".repeat(40), runAt: Date.now(), files: [] });
    expect(ok.status).toBe(202);
    expect(remaining(ok, "ingest-token")).toBe(119);
  });

  it("the device flow names the terminal that asked, and lookups are limited per signed-in Player", async () => {
    const start = (await (await fetch(`${h.base}/auth/device/start`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ label: "rr on crypt-laptop" }) })).json()) as { userCode: string };
    const t0 = Date.now();
    const look = await h.post("/api/device/lookup", mira, { userCode: start.userCode });
    expect(look.status).toBe(200);
    const info = (await look.json()) as { label: string; createdAt: string };
    expect(info.label).toBe("rr on crypt-laptop");
    expect(Math.abs(Date.parse(info.createdAt) - t0)).toBeLessThan(10_000);

    const wren = await h.signIn("wren");
    const statuses: number[] = [];
    for (let k = 0; k < 21; k++) statuses.push((await h.post("/api/device/lookup", wren, { userCode: "BCDF-GHJK" })).status);
    expect(statuses.slice(0, 20).every((s) => s === 404)).toBe(true);
    expect(statuses[20]).toBe(429);
    // Approving and denying share the same budget.
    expect((await h.post("/api/device/deny", wren, { userCode: "BCDF-GHJK" })).status).toBe(429);
    // Another Player is unaffected.
    expect((await h.post("/api/device/lookup", mira, { userCode: start.userCode })).status).toBe(200);
  });
});
