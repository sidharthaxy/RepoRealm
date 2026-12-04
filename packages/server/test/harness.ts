import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { applyDelta, mirrorFromSnapshot, type AreaDelta, type AreaSnapshot, type Entity, type Mirror, type Notify } from "@reporealm/shared";
import { pino } from "pino";
import { io as connect, type Socket } from "socket.io-client";
import { expect } from "vitest";
import { DeviceFlow, LoginCodes } from "../src/auth/device.ts";
import { TokenService } from "../src/auth/tokens.ts";
import { createDb, type Db } from "../src/db.ts";
import { loadEnv } from "../src/env.ts";
import { FixtureGitHub } from "../src/github/fixture.ts";
import { createApp } from "../src/http/app.ts";
import { Realms } from "../src/realms/Realms.ts";
import { attachRealtime } from "../src/realtime.ts";

// The v1 tests were written for GitHub-team Realms; company mode (Requirement 60) has its own tests that switch a Realm over.
process.env.ACCESS_MODE ??= "github";

/**
 * How much slower than a local database the test database is. A remote one (Neon, a few hundred
 * milliseconds a query away) stretches every wait and time limit; `DB_TIME_SCALE` overrides it.
 */
const dbUrl = process.env.TEST_DATABASE_URL ?? "";
export const DB_TIME_SCALE = Number(process.env.DB_TIME_SCALE) || (dbUrl && !/@(localhost|127\.0\.0\.1)[:/]/.test(dbUrl) ? 20 : 1);
/** A time limit, stretched for a remote database. */
export const slow = (ms: number): number => ms * DB_TIME_SCALE;

/** A whole server on a real database with the fixture GitHub, for integration tests. */
export class Harness {
  static readonly REALM = "gh-9001";
  static readonly SECRET = "test-webhook-secret";
  db!: Db;
  gh = new FixtureGitHub();
  base = "";
  realms!: Realms;
  private http!: Server;
  private stopIo!: () => void;
  private env = loadEnv({ NODE_ENV: "test", GITHUB_FIXTURE: "1", GITHUB_WEBHOOK_SECRET: Harness.SECRET, CLIENT_ORIGIN: "http://client.test", JWT_SECRET: "test-secret-test-secret-test-secret-00" });
  private tokens = new TokenService(this.env.JWT_SECRET);

  async start(url: string): Promise<void> {
    this.db = createDb(url);
    const tables = await this.db.$queryRawUnsafe<{ tablename: string }[]>(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`);
    if (tables.length) await this.db.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} CASCADE`);
    await this.boot();
  }

  async boot(): Promise<void> {
    const log = pino({ level: (process.env.TEST_LOG as "info" | undefined) ?? "silent" });
    this.realms = new Realms({ db: this.db, gh: this.gh, log, allowDebug: true });
    this.http = createServer(createApp({ env: this.env, tokens: this.tokens, realms: this.realms, log, db: this.db, gh: this.gh, device: new DeviceFlow(), loginCodes: new LoginCodes() }));
    const io = attachRealtime(this.http, { env: this.env, tokens: this.tokens, realms: this.realms, db: this.db, log });
    this.stopIo = () => io.close();
    this.realms.start();
    await new Promise<void>((r) => this.http.listen(this.base ? Number(new URL(this.base).port) : 0, "127.0.0.1", r));
    this.base = `http://127.0.0.1:${(this.http.address() as AddressInfo).port}`;
  }

  async shutdown(): Promise<void> {
    await this.realms.stop();
    this.stopIo();
    await new Promise<void>((r) => this.http.close(() => r()));
  }

  async stop(): Promise<void> {
    await this.shutdown();
    await this.db.$disconnect();
  }

  async signIn(login: string): Promise<string> {
    this.gh.defaultLogin = login;
    const start = await fetch(`${this.base}/auth/github/login`, { redirect: "manual" });
    const cookie = start.headers.get("set-cookie")!.split(";")[0]!;
    const toGitHub = new URL(start.headers.get("location")!);
    const cb = await fetch(`${this.base}/auth/github/callback${toGitHub.search}`, { redirect: "manual", headers: { cookie } });
    const code = new URL(cb.headers.get("location")!).searchParams.get("login");
    expect(code).toBeTruthy();
    const res = await fetch(`${this.base}/auth/session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
    return ((await res.json()) as { token: string }).token;
  }

  async repoToken(session: string): Promise<string> {
    const start = (await (await fetch(`${this.base}/auth/device/start`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json()) as { deviceCode: string; userCode: string };
    await fetch(`${this.base}/api/device/approve`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${session}` }, body: JSON.stringify({ userCode: start.userCode, realmId: Harness.REALM }) });
    const poll = (await (await fetch(`${this.base}/auth/device/poll`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ deviceCode: start.deviceCode }) })).json()) as { token: string };
    return poll.token;
  }

  post(path: string, token: string, body: unknown, method = "POST"): Promise<Response> {
    return fetch(`${this.base}${path}`, { method, headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  }

  webhook(event: string, payload: unknown, delivery: string): Promise<Response> {
    const body = JSON.stringify(payload);
    const sig = `sha256=${createHmac("sha256", Harness.SECRET).update(body).digest("hex")}`;
    return fetch(`${this.base}/webhooks/github`, { method: "POST", headers: { "content-type": "application/json", "x-github-event": event, "x-github-delivery": delivery, "x-hub-signature-256": sig }, body });
  }

  client(session: string): Client {
    return new Client(this.base, session);
  }
}

/** A client that keeps its Area's entities current, like the browser does. */
export class Client {
  socket!: Socket;
  mirror: Mirror | null = null;
  area = "";
  snapshot: AreaSnapshot | null = null;
  notes: Notify[] = [];
  private waiters: (() => void)[] = [];
  constructor(
    private base: string,
    private session: string,
    private realm = Harness.REALM,
  ) {}
  open(): Promise<void> {
    this.socket = connect(this.base, { auth: { token: this.session, realm: this.realm }, transports: ["websocket"], reconnection: false, forceNew: true });
    this.socket.on("area:enter", (s: AreaSnapshot) => {
      this.mirror = mirrorFromSnapshot(s);
      this.area = s.areaId;
      this.snapshot = s;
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
  entity(id: string): Entity | undefined {
    return this.mirror?.entities.get(id);
  }
  last<K extends Notify["kind"]>(kind: K): Extract<Notify, { kind: K }> | undefined {
    return [...this.notes].reverse().find((n) => n.kind === kind) as Extract<Notify, { kind: K }> | undefined;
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
  req<T>(r: unknown): Promise<T> {
    return this.socket.timeout(3000).emitWithAck("req", r) as Promise<T>;
  }
  async goto(area: string, act: unknown): Promise<void> {
    if (this.area === area) return;
    this.act(act);
    await this.until(() => this.area === area, 5000, area);
  }
  close(): void {
    this.socket.close();
  }
}
