import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { applyDelta, mirrorFromSnapshot, type AreaDelta, type AreaSnapshot, type Entity, type Mirror, type Notify } from "@reporealm/shared";
import { pino } from "pino";
import { io as connect, type Socket } from "socket.io-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { slow } from "./harness.ts";
import { DeviceFlow, LoginCodes } from "../src/auth/device.ts";
import { TokenService } from "../src/auth/tokens.ts";
import { createDb, type Db } from "../src/db.ts";
import { loadEnv } from "../src/env.ts";
import { FixtureGitHub } from "../src/github/fixture.ts";
import { createApp } from "../src/http/app.ts";
import { Realms } from "../src/realms/Realms.ts";
import { attachRealtime } from "../src/realtime.ts";

/**
 * Layer 2 end to end, against a real PostgreSQL and the fixture GitHub organization:
 * sign in → Realm sync → Portal into a Crypt → a failing Test_Run raises a Ghost within
 * 2 s → claim → a passing run banishes it → reconnect and restart keep state → lint →
 * webhooks re-check access and rebuild Crypts. (Task 19.)
 */

const DB_URL = process.env.TEST_DATABASE_URL;
const WEBHOOK_SECRET = "test-webhook-secret";
const REALM = "gh-9001";

let db: Db;
let gh: FixtureGitHub;
let base = "";
let http: Server;
let realms: Realms;
let stopIo: () => void;
let env: ReturnType<typeof loadEnv>;
let tokens: TokenService;

async function boot(): Promise<void> {
  const log = pino({ level: (process.env.TEST_LOG as "info" | undefined) ?? "silent" });
  realms = new Realms({ db, gh, log, allowDebug: true });
  http = createServer(createApp({ env, tokens, realms, log, db, gh, device: new DeviceFlow(), loginCodes: new LoginCodes() }));
  const io = attachRealtime(http, { env, tokens, realms, db, log });
  stopIo = () => io.close();
  realms.start();
  await new Promise<void>((r) => http.listen(base ? Number(new URL(base).port) : 0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
}

async function shutdown(): Promise<void> {
  await realms.stop();
  stopIo();
  await new Promise<void>((r) => http.close(() => r()));
}

/** Sign in through the real OAuth routes (the fixture GitHub answers instantly). */
async function signIn(login: string): Promise<string> {
  gh.defaultLogin = login;
  const start = await fetch(`${base}/auth/github/login`, { redirect: "manual" });
  const cookie = start.headers.get("set-cookie")!.split(";")[0]!;
  const toGitHub = new URL(start.headers.get("location")!);
  const cb = await fetch(`${base}/auth/github/callback${toGitHub.search}`, { redirect: "manual", headers: { cookie } });
  const back = new URL(cb.headers.get("location")!);
  const code = back.searchParams.get("login");
  expect(code, `sign-in failed: ${back}`).toBeTruthy();
  const res = await fetch(`${base}/auth/session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
  return ((await res.json()) as { token: string }).token;
}

async function repoToken(session: string): Promise<string> {
  const start = (await (await fetch(`${base}/auth/device/start`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json()) as { deviceCode: string; userCode: string };
  const approve = await fetch(`${base}/api/device/approve`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${session}` }, body: JSON.stringify({ userCode: start.userCode, realmId: REALM }) });
  expect(approve.status).toBe(200);
  const poll = (await (await fetch(`${base}/auth/device/poll`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ deviceCode: start.deviceCode }) })).json()) as { status: string; token: string };
  expect(poll.status).toBe("approved");
  return poll.token;
}

/** A client that keeps its Area's entities current, like the browser does. */
class Client {
  socket!: Socket;
  mirror: Mirror | null = null;
  area = "";
  notes: Notify[] = [];
  private waiters: (() => void)[] = [];
  constructor(
    private session: string,
    private realm = REALM,
  ) {}
  open(): Promise<void> {
    this.socket = connect(base, { auth: { token: this.session, realm: this.realm }, transports: ["websocket"], reconnection: false, forceNew: true });
    this.socket.on("area:enter", (s: AreaSnapshot) => {
      this.mirror = mirrorFromSnapshot(s);
      this.area = s.areaId;
      this.poke();
    });
    this.socket.on("delta", (d: AreaDelta) => {
      if (this.mirror && applyDelta(this.mirror, d) === "gap") this.socket.emit("request_snapshot");
      this.poke();
    });
    this.socket.on("notify", (n: Notify) => {
      this.notes.push(n);
      this.poke();
    });
    return this.until(() => !!this.mirror, 5000, "first snapshot");
  }
  private poke(): void {
    for (const w of this.waiters.splice(0)) w();
  }
  entities(): Entity[] {
    return [...(this.mirror?.entities.values() ?? [])];
  }
  async until(ok: () => boolean, ms: number, what: string): Promise<void> {
    ms = slow(ms);
    const end = Date.now() + ms;
    while (!ok()) {
      if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
      await new Promise<void>((r) => {
        this.waiters.push(r);
        setTimeout(r, 50);
      });
    }
  }
  act(a: unknown): void {
    this.socket.emit("act", a);
  }
  close(): void {
    this.socket.close();
  }
}

const post = (path: string, token: string, body: unknown) => fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });

const TEST_FILE = "src/lib/brew.test.ts";
const TEST_ID = `${TEST_FILE} > brew > steeps for three minutes`;
let runN = 0;
const testRun = (status: "pass" | "fail") => ({
  repo: "crypt-keepers/spellbook-web",
  runId: `run-${String(++runN).padStart(4, "0")}`,
  commitSha: "a".repeat(40),
  runAt: 1_800_000_000_000 + runN,
  testFiles: [TEST_FILE],
  results: [{ testId: TEST_ID, testFile: TEST_FILE, status, ...(status === "fail" ? { failureMessage: "AssertionError: expected 120 to be 180" } : {}) }],
});

function webhook(event: string, payload: unknown, delivery: string, secret = WEBHOOK_SECRET) {
  const body = JSON.stringify(payload);
  const sig = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
  return fetch(`${base}/webhooks/github`, { method: "POST", headers: { "content-type": "application/json", "x-github-event": event, "x-github-delivery": delivery, "x-hub-signature-256": sig }, body });
}

describe.skipIf(!DB_URL)("Layer 2: GitHub Realms, Ghosts, and the CLI path (database)", () => {
  let mira = "";
  let token = "";

  beforeAll(async () => {
    db = createDb(DB_URL!);
    // Start from an empty database every run.
    const tables = await db.$queryRawUnsafe<{ tablename: string }[]>(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`);
    if (tables.length) await db.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} CASCADE`);
    gh = new FixtureGitHub();
    env = loadEnv({ NODE_ENV: "test", GITHUB_FIXTURE: "1", GITHUB_WEBHOOK_SECRET: WEBHOOK_SECRET, CLIENT_ORIGIN: "http://client.test", JWT_SECRET: "test-secret-test-secret-test-secret-00" });
    tokens = new TokenService(env.JWT_SECRET);
    await boot();
  }, slow(30_000));

  afterAll(async () => {
    await shutdown();
    await db.$disconnect();
  });

  it("sign-in syncs the organization: Realm, Guilds from teams, Crypts from team repositories", async () => {
    mira = await signIn("mira");
    const me = (await (await fetch(`${base}/api/me`, { headers: { authorization: `Bearer ${mira}` } })).json()) as { player: { login: string; name: string }; realms: { id: string; name: string; guilds: { id: string; guildmaster: boolean }[] }[] };
    expect(me.player).toMatchObject({ login: "mira", name: "Mira Vance" });
    expect(me.realms).toEqual([{ id: REALM, name: "Crypt Keepers", login: "crypt-keepers", kind: "org", guilds: [{ id: "web", name: "Web", guildmaster: true }] }]);
    const guilds = await db.guild.findMany({ where: { realmId: REALM }, include: { repos: { include: { repo: true } } }, orderBy: { slug: "asc" } });
    expect(guilds.map((g) => [g.slug, g.privacy, g.foyer, g.repos.map((r) => r.repo.name).sort()])).toEqual([
      ["api", "closed", "open", ["grimoire-api", "shared-runes"]],
      ["night-watch", "secret", "hidden", ["warden"]],
      ["web", "closed", "open", ["shared-runes", "spellbook-web"]],
    ]);
    // The user-to-server token is never stored (Requirement 1.5): only these profile fields exist
    // (`email` is a Google account's verified email, Requirement 57.6; a GitHub one has none).
    const p = await db.player.findFirstOrThrow({ where: { login: "mira" } });
    expect(Object.keys(p).sort()).toEqual(["avatarUrl", "className", "createdAt", "email", "githubId", "googleSub", "id", "login", "name", "settings"]);
    expect(p.email).toBeNull();
    // Guests can't open a GitHub Realm.
    const guest = ((await (await fetch(`${base}/auth/guest`, { method: "POST" })).json()) as { token: string }).token;
    const g = new Client(guest);
    await g.open(); // a guest token always lands in the Demo_Realm, whatever realm it asks for
    expect(g.area).toBe("hall:frontend");
    g.close();
  });

  it("access follows GitHub: own Hall, readable Crypts only, secret Guilds hidden", async () => {
    const c = new Client(mira);
    await c.open();
    expect(c.area).toBe("hall:web");
    const dir = (await c.socket.timeout(3000).emitWithAck("req", { kind: "directory" })) as { guilds: { id: string; ally: boolean }[] };
    expect(dir.guilds.map((x) => [x.id, x.ally])).toEqual([
      ["api", true],
      ["web", false],
    ]);
    c.act({ type: "travel", to: { kind: "crypt", id: "grimoire-api" } });
    await c.until(() => c.notes.some((n) => n.kind === "error" && n.code === "no_access"), 3000, "no_access");
    expect(c.area).toBe("hall:web");
    const hidden = await fetch(`${base}/api/areas/crypt:grimoire-api/layout?realm=${REALM}`, { headers: { authorization: `Bearer ${mira}` } });
    expect(hidden.status).toBe(404);
    c.act({ type: "travel", to: { kind: "crypt", id: "spellbook-web" } });
    await c.until(() => c.area === "crypt:spellbook-web", 3000, "Crypt");
    const layout = await fetch(`${base}/api/areas/crypt:spellbook-web/layout?realm=${REALM}`, { headers: { authorization: `Bearer ${mira}` } });
    expect(layout.status).toBe(200);
    expect(((await layout.json()) as { rooms: { id: string }[] }).rooms.some((r) => r.id === "src/lib")).toBe(true);
    c.close();
  });

  it("a failing Test_Run raises a Ghost within 2 s; claim; a passing run banishes it", async () => {
    token = await repoToken(mira);
    const c = new Client(mira);
    await c.open();
    if (c.area !== "crypt:spellbook-web") {
      c.act({ type: "travel", to: { kind: "crypt", id: "spellbook-web" } });
      await c.until(() => c.area === "crypt:spellbook-web", 3000, "Crypt");
    }
    const ghostId = `ghost:spellbook-web:${TEST_ID}`;
    const t0 = Date.now();
    const res = await post("/api/test-runs", token, testRun("fail"));
    expect(res.status).toBe(202);
    await c.until(() => c.entities().some((e) => e.id === ghostId), 2000, "Ghost");
    expect(Date.now() - t0).toBeLessThan(slow(2000));
    const ghost = c.entities().find((e) => e.id === ghostId) as Entity & { room: string; message: string };
    expect(ghost).toMatchObject({ kind: "ghost", room: "src/lib", message: "AssertionError: expected 120 to be 180" });
    expect(await db.ghost.count()).toBe(1);

    c.act({ type: "claim", id: ghostId });
    await c.until(() => (c.entities().find((e) => e.id === ghostId) as { claimant?: string })?.claimant !== undefined, 3000, "claim");
    expect((await db.ghost.findFirstOrThrow()).claimantId).toBeTruthy();

    await post("/api/test-runs", token, testRun("pass"));
    await c.until(() => !c.entities().some((e) => e.id === ghostId), 2000, "banish");
    expect(c.notes.some((n) => n.kind === "fx" && n.fx.kind === "banish")).toBe(true);
    expect(await db.ghost.count()).toBe(0);

    // An older run arriving late changes nothing (Requirement 6.3).
    const late = { ...testRun("fail"), runAt: 1 };
    const lateRes = (await (await post("/api/test-runs", token, late)).json()) as { skippedFiles: string[] };
    expect(lateRes.skippedFiles).toEqual([TEST_FILE]);
    expect(await db.ghost.count()).toBe(0);
    c.close();
  });

  it("rejects bad tokens, foreign repositories, and invalid runs without changing state", async () => {
    expect((await post("/api/test-runs", "rr_not-a-real-token-at-all-aaaaaaaaaaaaaaaaaaaaaaa", testRun("fail"))).status).toBe(401);
    expect((await post("/api/test-runs", mira, testRun("fail"))).status).toBe(401); // a session isn't a Repo_Token
    expect((await post("/api/test-runs", token, { ...testRun("fail"), repo: "crypt-keepers/grimoire-api" })).status).toBe(403);
    expect((await post("/api/test-runs", token, { ...testRun("fail"), repo: "crypt-keepers/nope" })).status).toBe(404);
    expect((await post("/api/test-runs", token, { ...testRun("fail"), commitSha: "zzz" })).status).toBe(400);
    expect(await db.ghost.count()).toBe(0);
    // Revoked tokens stop working.
    const spare = await repoToken(mira);
    const list = (await (await fetch(`${base}/api/tokens`, { headers: { authorization: `Bearer ${mira}` } })).json()) as { tokens: { id: string; revoked: boolean }[] };
    await fetch(`${base}/api/tokens/current`, { method: "DELETE", headers: { authorization: `Bearer ${spare}` } });
    expect((await post("/api/test-runs", spare, testRun("fail"))).status).toBe(401);
    expect(list.tokens.length).toBe(2);
    expect(await db.repoToken.count({ where: { tokenHash: { contains: "rr_" } } })).toBe(0); // only hashes are stored
  });

  it("Ghosts survive a reconnect and a server restart", async () => {
    await post("/api/test-runs", token, testRun("fail"));
    const ghostId = `ghost:spellbook-web:${TEST_ID}`;
    const a = new Client(mira);
    await a.open();
    expect(a.area).toBe("crypt:spellbook-web"); // resumed where the Player was
    // The run is persisted before 202; the world shows it on the next step (well within 2 s).
    await a.until(() => a.entities().some((e) => e.id === ghostId), 2000, "Ghost after reconnect");
    a.close();
    await shutdown();
    await boot();
    const b = new Client(mira);
    await b.open();
    if (b.area !== "crypt:spellbook-web") {
      b.act({ type: "travel", to: { kind: "crypt", id: "spellbook-web" } });
      await b.until(() => b.area === "crypt:spellbook-web", 3000, "Crypt");
    }
    await b.until(() => b.entities().some((e) => e.id === ghostId), 2000, "Ghost after restart");
    b.close();
  });

  it("lint errors raise Spike_Traps (at most 3 per file) and clear at 0", async () => {
    const c = new Client(mira);
    await c.open();
    if (c.area !== "crypt:spellbook-web") {
      c.act({ type: "travel", to: { kind: "crypt", id: "spellbook-web" } });
      await c.until(() => c.area === "crypt:spellbook-web", 3000, "Crypt");
    }
    const lintRun = (n: number, id: string, at: number) => ({ repo: "crypt-keepers/spellbook-web", runId: id, commitSha: "b".repeat(40), runAt: 1_800_000_100_000 + at, files: [{ path: "src/lib/brew.ts", errorCount: n }] });
    expect((await post("/api/lint-runs", token, lintRun(5, "l1", 1))).status).toBe(202);
    await c.until(() => c.entities().filter((e) => e.kind === "spike").length === 3, 2000, "spikes");
    await post("/api/lint-runs", token, lintRun(0, "l2", 2));
    await c.until(() => c.entities().every((e) => e.kind !== "spike"), 2000, "spikes cleared");
    c.close();
  });

  it("webhooks: bad signatures are refused, duplicates skipped, membership changes re-check access within 10 s", async () => {
    expect((await webhook("ping", {}, "d-bad", "wrong-secret")).status).toBe(401);
    expect((await webhook("ping", {}, "d-1")).status).toBe(202);
    expect((await webhook("ping", {}, "d-1")).status).toBe(200);

    const tobias = await signIn("tobias");
    const c = new Client(tobias);
    await c.open();
    c.act({ type: "travel", to: { kind: "crypt", id: "spellbook-web" } });
    await c.until(() => c.area === "crypt:spellbook-web", 3000, "Crypt");
    // Tobias leaves the Web team on GitHub.
    const web = gh.org.teams.find((t) => t.slug === "web")!;
    web.members = web.members.filter((m) => m.login !== "tobias");
    const t0 = Date.now();
    expect((await webhook("membership", { action: "removed", installation: { id: 4242, account: { id: 9001 } }, organization: { id: 9001 } }, "d-2")).status).toBe(202);
    await c.until(() => c.area === "hall:api", 10_000, "moved home");
    // Within 10 s next to the database; stretched like every wait when it is far away.
    expect(Date.now() - t0).toBeLessThan(slow(10_000));
    await c.until(() => c.notes.some((n) => n.kind === "toast" && /access/.test(n.text)), 2000, "notice");
    c.close();
  });

  it("a push that deletes a test file removes its Ghosts and rebuilds the Crypt", async () => {
    const c = new Client(mira);
    await c.open();
    if (c.area !== "crypt:spellbook-web") {
      c.act({ type: "travel", to: { kind: "crypt", id: "spellbook-web" } });
      await c.until(() => c.area === "crypt:spellbook-web", 3000, "Crypt");
    }
    expect(await db.ghost.count()).toBe(1);
    const repo = gh.org.repos.find((r) => r.name === "spellbook-web")!;
    repo.files = repo.files.filter((f) => f.path !== TEST_FILE);
    expect((await webhook("push", { ref: "refs/heads/main", repository: { id: 7001, owner: { id: 9001 } }, installation: { id: 4242 } }, "d-3")).status).toBe(202);
    await c.until(() => !c.entities().some((e) => e.kind === "ghost"), 5000, "Ghost removed");
    expect(await db.ghost.count()).toBe(0);
    c.close();
  });
});
