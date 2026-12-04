import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { CharacterEntity, Notify, VoiceIce, VoiceSignalIn } from "@reporealm/shared";
import { VOICE_SDP_MAX } from "@reporealm/shared/schemas";
import { pino } from "pino";
import { io as connect, type Socket } from "socket.io-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DeviceFlow, LoginCodes } from "../src/auth/device.ts";
import { TokenService } from "../src/auth/tokens.ts";
import { loadEnv } from "../src/env.ts";
import { createApp } from "../src/http/app.ts";
import { iceServersFor, PUBLIC_STUN, TURN_TTL_SECONDS } from "../src/http/voice.ts";
import type { RealmHost } from "../src/realms/RealmHost.ts";
import { Realms } from "../src/realms/Realms.ts";
import { Harness, type Client, slow } from "./harness.ts";

/**
 * Proximity voice on the Server (task 32, Requirement 25.2): `GET /api/voice/ice` gives
 * signed-in Players public STUN, plus TURN with TURN REST credentials when configured, and
 * refuses Guests; `voice:signal` is relayed only between two current voice peers, within the
 * size limits, and never for Guests.
 */

const DB_URL = process.env.TEST_DATABASE_URL;
const SECRET = "test-secret-test-secret-test-secret-00";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("GET /api/voice/ice", () => {
  const servers: Server[] = [];
  const tokens = new TokenService(SECRET);

  async function serve(extra: Record<string, string> = {}): Promise<string> {
    const env = loadEnv({ NODE_ENV: "test", JWT_SECRET: SECRET, ...extra });
    const log = pino({ level: "silent" });
    const realms = new Realms({ db: null, gh: null, log, allowDebug: false });
    const http = createServer(createApp({ env, tokens, realms, log, device: new DeviceFlow(), loginCodes: new LoginCodes() }));
    servers.push(http);
    await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
    return `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  }
  const ice = (base: string, token?: string) => fetch(`${base}/api/voice/ice`, token ? { headers: { authorization: `Bearer ${token}` } } : {});
  const player = () => tokens.issueSession({ id: "player-7", login: "mira", name: "Mira" });

  afterAll(async () => {
    for (const s of servers) await new Promise<void>((r) => s.close(() => r()));
  });

  it("gives a signed-in Player public STUN only when no TURN relay is configured", async () => {
    const base = await serve();
    const res = await ice(base, await player());
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as VoiceIce;
    expect(body).toEqual({ iceServers: [{ urls: PUBLIC_STUN }], ttlSeconds: TURN_TTL_SECONDS });
    expect(PUBLIC_STUN).toContain("stun:stun.l.google.com:19302");
  });

  it("refuses Guests (403) and requests without a session (401)", async () => {
    const base = await serve({ TURN_URLS: "turn:turn.test:3478", TURN_SECRET: "relay-secret" });
    expect((await ice(base)).status).toBe(401);
    expect((await ice(base, "not-a-token")).status).toBe(401);
    const guest = ((await (await fetch(`${base}/auth/guest`, { method: "POST" })).json()) as { token: string }).token;
    const res = await ice(base, guest);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("guest_forbidden");
  });

  it("adds TURN with time-limited TURN REST credentials when TURN_URLS and TURN_SECRET are set", async () => {
    const base = await serve({ TURN_URLS: "turn:turn.test:3478?transport=udp, turns:turn.test:5349?transport=tcp, http://not-turn", TURN_SECRET: "relay-secret" });
    const before = Math.floor(Date.now() / 1000);
    const body = (await (await ice(base, await player())).json()) as VoiceIce;
    const after = Math.floor(Date.now() / 1000);
    expect(body.iceServers[0]).toEqual({ urls: PUBLIC_STUN });
    const turn = body.iceServers[1]!;
    expect(turn.urls).toEqual(["turn:turn.test:3478?transport=udp", "turns:turn.test:5349?transport=tcp"]);
    const [expiry, who] = turn.username!.split(":");
    expect(who).toBe("player-7");
    expect(Number(expiry)).toBeGreaterThanOrEqual(before + 3600);
    expect(Number(expiry)).toBeLessThanOrEqual(after + 3600);
    expect(turn.credential).toBe(createHmac("sha1", "relay-secret").update(turn.username!).digest("base64"));
    expect(body.ttlSeconds).toBe(3600);
  });

  it("computes the credential for a fixed time, and offers no TURN without both settings", () => {
    const now = Date.UTC(2026, 9, 31, 12, 0, 0);
    const out = iceServersFor({ TURN_URLS: "turn:t.test:3478", TURN_SECRET: "s" }, "p1", now);
    const username = `${now / 1000 + 3600}:p1`;
    expect(out.iceServers[1]).toEqual({ urls: ["turn:t.test:3478"], username, credential: createHmac("sha1", "s").update(username).digest("base64") });
    expect(iceServersFor({ TURN_URLS: "turn:t.test:3478", TURN_SECRET: undefined }, "p1", now).iceServers).toHaveLength(1);
    expect(iceServersFor({ TURN_URLS: undefined, TURN_SECRET: "s" }, "p1", now).iceServers).toHaveLength(1);
  });
});

describe.skipIf(!DB_URL)("voice signalling relay (database)", () => {
  const h = new Harness();
  const WEB = "crypt:spellbook-web";
  let m: Client;
  let t: Client;
  let w: Client;
  let host: RealmHost;
  let rooms: string[] = [];
  const inbox = new Map<Client, VoiceSignalIn[]>();
  const extra: Socket[] = [];

  const idOf = (c: Client) => c.snapshot!.self.id;
  const simPlayer = (c: Client) => host.runtime.sim.players.get(idOf(c))!;
  const peersOf = (c: Client) => (c.last("voice")?.peers ?? []).map((p) => p.id);
  const toRoom = async (c: Client, room: string, dx = 0) => {
    const r = host.runtime.sim.layout(WEB).rooms.find((x) => x.id === room)!;
    c.act({ type: "debug:teleport", x: r.i + r.w / 2 + dx, y: r.j + r.d / 2 });
    await c.until(() => simPlayer(c).room === room, 3000, `${room} room`);
  };
  const signal = (c: Client | Socket, m: unknown) => ("socket" in c ? c.socket : c).emit("voice:signal", m);
  const received = (c: Client) => inbox.get(c)!;

  beforeAll(async () => {
    await h.start(DB_URL!);
    const [mira, tobias, wren] = [await h.signIn("mira"), await h.signIn("tobias"), await h.signIn("wren")];
    m = h.client(mira);
    t = h.client(tobias);
    w = h.client(wren);
    for (const c of [m, t, w]) {
      await c.open();
      inbox.set(c, []);
      c.socket.on("voice:signal", (s: VoiceSignalIn) => received(c).push(s));
    }
    for (const c of [m, t]) await c.goto(WEB, { type: "travel", to: { kind: "crypt", id: "spellbook-web" } });
    host = (await h.realms.loaded(Harness.REALM))!;
    rooms = host.runtime.sim.layout(WEB).rooms.map((r) => r.id).filter((id) => id !== "");
    expect(rooms.length).toBeGreaterThanOrEqual(2);
    await toRoom(m, rooms[0]!);
    await toRoom(t, rooms[0]!, 1);
    for (const c of [m, t, w]) c.act({ type: "voice", state: "on" });
    await m.until(() => peersOf(m).includes(idOf(t)), 3000, "Mira's peers");
    await t.until(() => peersOf(t).includes(idOf(m)), 3000, "Tobias's peers");
  }, slow(30_000));

  afterAll(async () => {
    for (const s of extra) s.close();
    for (const c of [m, t, w]) c?.close();
    await h.stop();
  });

  it("pairs two Players in the same Room and marks them in voice", async () => {
    expect(host.runtime.sim.voicePeer(idOf(m), idOf(t))).toBe(true);
    expect(m.last("voice")!.peers).toEqual([{ id: idOf(t), name: expect.any(String), gain: expect.any(Number) }]);
    await m.until(() => (m.entity(idOf(t)) as CharacterEntity | undefined)?.voice === "on", 3000, "voice mark");
    // Wren is in voice too, but in the API Hall: nobody to talk to.
    expect(peersOf(w)).toEqual([]);
  });

  it("relays offers, answers, ICE candidates, and byes between peers, from the sender's id", async () => {
    signal(m, { to: idOf(t), kind: "offer", sdp: "v=0 offer" });
    await t.until(() => received(t).length >= 1, 3000, "offer");
    signal(t, { to: idOf(m), kind: "answer", sdp: "v=0 answer" });
    signal(t, { to: idOf(m), kind: "ice", candidate: { candidate: "candidate:1 1 udp 2122260223 192.0.2.1 54321 typ host", sdpMid: "0", sdpMLineIndex: 0 } });
    await m.until(() => received(m).length >= 2, 3000, "answer and candidate");
    signal(m, { to: idOf(t), kind: "bye" });
    await t.until(() => received(t).length >= 2, 3000, "bye");
    expect(received(t)).toEqual([
      { from: idOf(m), kind: "offer", sdp: "v=0 offer" },
      { from: idOf(m), kind: "bye" },
    ]);
    expect(received(m)).toEqual([
      { from: idOf(t), kind: "answer", sdp: "v=0 answer" },
      { from: idOf(t), kind: "ice", candidate: { candidate: "candidate:1 1 udp 2122260223 192.0.2.1 54321 typ host", sdpMid: "0", sdpMLineIndex: 0 } },
    ]);
  });

  it("refuses oversize or malformed signalling and anything to someone who isn't a peer", async () => {
    const before = { t: received(t).length, w: received(w).length };
    const notes = m.notes.length;
    signal(m, { to: idOf(t), kind: "offer", sdp: "x".repeat(VOICE_SDP_MAX + 1) });
    signal(m, { to: idOf(t), kind: "ice", candidate: { candidate: "x".repeat(1025) } });
    signal(m, { to: idOf(t), kind: "offer" });
    // Wren isn't Mira's peer (another Area), so nothing reaches her.
    signal(m, { to: idOf(w), kind: "offer", sdp: "v=0" });
    signal(w, { to: idOf(m), kind: "offer", sdp: "v=0" });
    await m.until(() => m.notes.slice(notes).filter((n) => n.kind === "error" && n.code === "invalid_payload").length >= 3, 3000, "invalid_payload errors");
    await sleep(300);
    expect(received(t).length).toBe(before.t);
    expect(received(w).length).toBe(before.w);
    expect(received(m).filter((s) => s.from === idOf(w))).toEqual([]);
  });

  it("only relays from the connection that joined voice", async () => {
    const before = received(t).length;
    const other = connect(h.base, { auth: { token: await h.signIn("mira"), realm: Harness.REALM }, transports: ["websocket"], reconnection: false, forceNew: true });
    extra.push(other);
    await new Promise<void>((r) => other.once("area:enter", () => r()));
    signal(other, { to: idOf(t), kind: "offer", sdp: "v=0 second tab" });
    await sleep(300);
    expect(received(t).length).toBe(before);
    other.close();
  });

  it("stops relaying when a peer walks into another Room, and starts again when they come back", async () => {
    await toRoom(t, rooms[1]!);
    await m.until(() => !peersOf(m).includes(idOf(t)), 3000, "peer dropped");
    const before = received(t).length;
    signal(m, { to: idOf(t), kind: "offer", sdp: "v=0 other room" });
    await sleep(300);
    expect(received(t).length).toBe(before);
    await toRoom(t, rooms[0]!, 1);
    await m.until(() => peersOf(m).includes(idOf(t)), 3000, "peer back");
    signal(m, { to: idOf(t), kind: "offer", sdp: "v=0 back" });
    await t.until(() => received(t).length > before, 3000, "relayed again");
  });

  it("shows a muted mark, and drops a Player who leaves voice or whose voice tab closes", async () => {
    t.act({ type: "voice", state: "muted" });
    await m.until(() => (m.entity(idOf(t)) as CharacterEntity | undefined)?.voice === "muted", 3000, "muted mark");
    expect(host.runtime.sim.voicePeer(idOf(m), idOf(t))).toBe(true);
    t.act({ type: "voice", state: "off" });
    await m.until(() => peersOf(m).length === 0, 3000, "left voice");
    await m.until(() => (m.entity(idOf(t)) as CharacterEntity | undefined)?.voice === undefined, 3000, "voice mark gone");
    t.act({ type: "voice", state: "on" });
    await m.until(() => peersOf(m).includes(idOf(t)), 3000, "back in voice");
    t.close();
    await m.until(() => peersOf(m).length === 0, 3000, "voice tab closed");
    expect(simPlayer(m).voice).toBe("on");
  });

  it("refuses voice to Guests", async () => {
    const guest = ((await (await fetch(`${h.base}/auth/guest`, { method: "POST" })).json()) as { token: string }).token;
    const g = connect(h.base, { auth: { token: guest }, transports: ["websocket"], reconnection: false, forceNew: true });
    extra.push(g);
    const notes: Notify[] = [];
    g.on("notify", (n: Notify) => notes.push(n));
    await new Promise<void>((r) => g.once("area:enter", () => r()));
    g.emit("act", { type: "voice", state: "on" });
    g.emit("voice:signal", { to: idOf(m), kind: "offer", sdp: "v=0" });
    const end = Date.now() + 3000;
    while (!notes.some((n) => n.kind === "error" && n.code === "voice_guest") && Date.now() < end) await sleep(50);
    expect(notes.some((n) => n.kind === "error" && n.code === "voice_guest")).toBe(true);
    expect(notes.some((n) => n.kind === "voice")).toBe(false);
    expect(received(m).some((s) => s.kind === "offer" && s.sdp === "v=0")).toBe(false);
  });
});
