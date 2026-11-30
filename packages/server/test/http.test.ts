import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { AreaSnapshot, Notify } from "@reporealm/shared";
import { pino } from "pino";
import { io as connect, type Socket } from "socket.io-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TokenService } from "../src/auth/tokens.ts";
import { loadEnv } from "../src/env.ts";
import { createApp } from "../src/http/app.ts";
import { attachRealtime } from "../src/realtime.ts";
import { DeviceFlow, LoginCodes } from "../src/auth/device.ts";
import { Realms } from "../src/realms/Realms.ts";
import type { RealmRuntime } from "../src/runtime/RealmRuntime.ts";

const ORIGIN = "http://allowed.test";
let http: Server;
let base = "";
let runtime: RealmRuntime;
let closeIo: () => void;

beforeAll(async () => {
  const env = loadEnv({ NODE_ENV: "test", CLIENT_ORIGIN: ORIGIN, JWT_SECRET: "test-secret-test-secret-test-secret-00" });
  const log = pino({ level: "silent" });
  const tokens = new TokenService(env.JWT_SECRET);
  const realms = new Realms({ db: null, gh: null, log, allowDebug: false });
  runtime = realms.demo;
  http = createServer(createApp({ env, tokens, realms, log, device: new DeviceFlow(), loginCodes: new LoginCodes() }));
  const io = attachRealtime(http, { env, tokens, realms, log });
  closeIo = () => io.close();
  realms.start();
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});

afterAll(async () => {
  runtime.stop();
  closeIo();
  await new Promise<void>((r) => http.close(() => r()));
});

const guest = async () => (await (await fetch(`${base}/auth/guest`, { method: "POST" })).json()) as { token: string; name: string; guild: string };

describe("HTTP", () => {
  it("/healthz answers", async () => {
    const res = await fetch(`${base}/healthz`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true });
  });

  it("issues Demo_Realm guest tokens", async () => {
    const g = await guest();
    expect(g.token.split(".")).toHaveLength(3);
    expect(g.guild).toBe("frontend");
    expect(g.name).toMatch(/^Wandering Soul #\d+$/);
  });

  it("serves layouts only with a valid token, and 404s unknown or malformed Areas", async () => {
    const { token } = await guest();
    const auth = { authorization: `Bearer ${token}` };
    expect((await fetch(`${base}/api/areas/tavern:demo/layout`)).status).toBe(401);
    expect((await fetch(`${base}/api/areas/tavern:demo/layout`, { headers: { authorization: "Bearer not.a.token" } })).status).toBe(401);
    const ok = await fetch(`${base}/api/areas/tavern:demo/layout`, { headers: auth });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("vary")).toMatch(/authorization/i);
    expect(((await ok.json()) as { id: string }).id).toBe("tavern:demo");
    expect((await fetch(`${base}/api/areas/crypt:no-such-repo/layout`, { headers: auth })).status).toBe(404);
    expect((await fetch(`${base}/api/areas/..%2Fetc/layout`, { headers: auth })).status).toBe(404);
  });

  it("answers unknown routes with a JSON 404", async () => {
    const res = await fetch(`${base}/nope`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "not_found", message: "Not found." } });
  });

  it("allows CORS only for the configured origin and sets security headers", async () => {
    const yes = await fetch(`${base}/healthz`, { headers: { origin: ORIGIN } });
    expect(yes.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    const no = await fetch(`${base}/healthz`, { headers: { origin: "http://evil.test" } });
    expect(no.headers.get("access-control-allow-origin")).toBeNull();
    expect(yes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(yes.headers.get("x-powered-by")).toBeNull();
  });

  it("refuses a production start without JWT_SECRET", () => {
    expect(() => loadEnv({ NODE_ENV: "production" })).toThrow(/JWT_SECRET/);
    expect(() => loadEnv({ NODE_ENV: "production", JWT_SECRET: "short" })).toThrow();
  });
});

describe("Socket.io", () => {
  const open = (token: string) => connect(base, { auth: { token }, transports: ["websocket"], reconnection: false, forceNew: true });
  const once = <T>(s: Socket, event: string, ms = 3000) =>
    new Promise<T>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`no ${event}`)), ms);
      s.once(event, (v: T) => {
        clearTimeout(t);
        resolve(v);
      });
    });

  it("rejects a connection without a valid token", async () => {
    const s = open("garbage");
    const err = await once<Error>(s, "connect_error");
    expect(err.message).toBe("unauthorized");
    s.close();
  });

  it("sends the Hall snapshot on connect and validates every payload", async () => {
    const { token } = await guest();
    const s = open(token);
    const snap = await once<AreaSnapshot>(s, "area:enter");
    expect(snap.areaId).toBe("hall:frontend");
    expect(snap.self.isGuest).toBe(true);
    expect(snap.entities.some((e) => e.id === snap.self.id)).toBe(true);

    // An invalid action is refused with an error and changes nothing.
    const errors: Notify[] = [];
    s.on("notify", (n: Notify) => {
      if (n.kind === "error") errors.push(n);
    });
    s.emit("act", { type: "travel", to: { kind: "crypt", id: "../../etc" } });
    s.emit("act", { type: "no-such-action" });
    await new Promise((r) => setTimeout(r, 200));
    expect(errors.length).toBe(2);
    expect(runtime.sim.players.get(snap.self.id)?.areaId).toBe("hall:frontend");

    // Debug actions are ignored when the runtime doesn't allow them (production).
    s.emit("act", { type: "debug:travel", areaId: "tavern:demo" });
    await new Promise((r) => setTimeout(r, 200));
    expect(runtime.sim.players.get(snap.self.id)?.areaId).toBe("hall:frontend");

    // A real Transition sends a new snapshot.
    s.emit("act", { type: "travel", to: { kind: "tavern", id: "home" } });
    const tavern = await once<AreaSnapshot>(s, "area:enter");
    expect(tavern.areaId).toBe("tavern:demo");

    // Requests are acknowledged; bad ones get an error.
    const bad = await s.timeout(2000).emitWithAck("req", { kind: "nope" });
    expect(bad).toEqual({ error: "invalid_payload" });
    const card = (await s.timeout(2000).emitWithAck("req", { kind: "card", id: snap.self.id })) as { name: string };
    expect(card.name).toBe(snap.self.name);
    s.close();
  });
});
