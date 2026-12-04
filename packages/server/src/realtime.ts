import type { Server as HttpServer } from "node:http";
import type { BridgeToServerEvents, ClientToServerEvents, ServerToBridgeEvents, ServerToClientEvents, ServerToStreamEvents, StreamToServerEvents, VoiceSignalIn } from "@reporealm/shared";
import { BridgeActionSchema, BridgeBusySchema, BridgeHelloSchema, BridgePermissionDoneSchema, BridgePermissionSchema, ClientActionSchema, InputSchema, issuesOf, RequestSchema, StreamDataSchema, StreamEndSchema, StreamStartSchema, VoiceSignalSchema } from "@reporealm/shared/schemas";
import { verifyRepoToken, type RepoTokenInfo } from "./auth/repoTokens.ts";
import type { Logger } from "pino";
import { Server } from "socket.io";
import type { Claims, TokenService } from "./auth/tokens.ts";
import type { Db } from "./db.ts";
import type { Env } from "./env.ts";
import type { RealmHost } from "./realms/RealmHost.ts";
import type { Realms } from "./realms/Realms.ts";
import type { Connection, PlayerInfo, RealmRuntime } from "./runtime/RealmRuntime.ts";

interface SocketData {
  claims: Claims;
  runtime: RealmRuntime;
  player: PlayerInfo;
}

/** A small token bucket per connection, so one client can't flood the Realm's queue. */
class Bucket {
  private tokens: number;
  private at = Date.now();
  constructor(
    private rate: number,
    private burst: number,
  ) {
    this.tokens = burst;
  }
  take(): boolean {
    const now = Date.now();
    this.tokens = Math.min(this.burst, this.tokens + ((now - this.at) / 1000) * this.rate);
    this.at = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

/** Live sockets per key (a Player or an address), so no one can open connections without bound. */
export class SocketCaps {
  private live = new Map<string, number>();
  constructor(readonly max: number) {}
  full(key: string): boolean {
    return (this.live.get(key) ?? 0) >= this.max;
  }
  add(key: string): void {
    this.live.set(key, (this.live.get(key) ?? 0) + 1);
  }
  remove(key: string): void {
    const n = (this.live.get(key) ?? 0) - 1;
    if (n > 0) this.live.set(key, n);
    else this.live.delete(key);
  }
}

/** Main-namespace sockets per Player (a few tabs) and per address (Guests share one behind a NAT). */
export const MAX_SOCKETS_PER_PLAYER = 5;
export const MAX_SOCKETS_PER_ADDRESS = 50;
/** Familiar_Bridge sockets per Player (the latest registered bridge wins anyway). */
export const MAX_BRIDGES_PER_PLAYER = 3;

/** The client's address as Express sees it with `trust proxy` 1: the last X-Forwarded-For hop, else the peer. */
function clientAddress(h: { headers: Record<string, string | string[] | undefined>; address: string }): string {
  const xff = h.headers["x-forwarded-for"];
  const hops = (Array.isArray(xff) ? xff.join(",") : (xff ?? "")).split(",").map((s) => s.trim()).filter(Boolean);
  return hops.at(-1) ?? h.address;
}

const REALM_ID = /^gh-\d{1,15}$/;

export function attachRealtime(http: HttpServer, deps: { env: Env; tokens: TokenService; realms: Realms; db?: Db | null; log: Logger }) {
  const { env, tokens, realms, db, log } = deps;
  const io = new Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>(http, {
    cors: { origin: env.origins, methods: ["GET", "POST"] },
    maxHttpBufferSize: 64 * 1024,
    pingInterval: 10_000,
    pingTimeout: 8_000,
  });
  const perPlayer = new SocketCaps(MAX_SOCKETS_PER_PLAYER);
  const perAddress = new SocketCaps(MAX_SOCKETS_PER_ADDRESS);
  /**
   * Proximity voice (Requirement 25): the one socket per Player and Realm that joined voice,
   * where signalling for them goes. In memory only; nobody's calls are recorded.
   */
  const voiceSockets = new Map<string, { id: string; emit: (m: VoiceSignalIn) => void }>();

  // Who is connecting, and to which Realm. Guests only ever reach the Demo_Realm (rule 5).
  io.use(async (socket, next) => {
    try {
      if (perAddress.full(clientAddress(socket.handshake))) return next(new Error("too_many_connections"));
      const auth = (socket.handshake.auth ?? {}) as { token?: unknown; realm?: unknown };
      const token = typeof auth.token === "string" ? auth.token : "";
      const claims = token ? await tokens.verify(token) : null;
      if (!claims) return next(new Error("unauthorized"));
      if (perPlayer.full(claims.sub)) return next(new Error("too_many_connections"));
      if (claims.role === "guest") {
        socket.data.claims = claims;
        socket.data.runtime = realms.demo;
        socket.data.player = { id: claims.sub, name: claims.name, guild: claims.guildId, isGuest: true };
        return next();
      }
      const realmId = typeof auth.realm === "string" ? auth.realm : "";
      if (!db || !REALM_ID.test(realmId)) return next(new Error("no_realm"));
      // Membership before loading: someone outside the Realm can't make the Server load it.
      const host = await realms.hostForMember(realmId, claims.sub);
      const access = host ? await host.access(claims.sub) : null;
      if (!host || !access) return next(new Error("no_access"));
      const player = await db.player.findUnique({ where: { id: claims.sub } });
      if (!player) return next(new Error("unauthorized"));
      socket.data.claims = claims;
      socket.data.runtime = host.runtime;
      socket.data.player = { id: player.id, name: player.name || player.login, guild: access.guilds[0] ?? "", guilds: access.guilds, readable: access.readable, guildmasterOf: access.guildmasterOf, admin: access.admin, xp: host.xpOf(player.id), leaderboard: leaderboardOptIn(player.settings), isGuest: false };
      next();
    } catch (err) {
      log.error({ err }, "socket auth failed");
      next(new Error("unavailable"));
    }
  });

  io.on("connection", (socket) => {
    const { runtime, player } = socket.data;
    // Checked again here, where it can't race: handshakes run concurrently, connections one at a time.
    const address = clientAddress(socket.handshake);
    if (perPlayer.full(player.id) || perAddress.full(address)) {
      socket.emit("notify", { kind: "error", code: "too_many_connections", message: "Too many RepoRealm tabs are open. Close one and reload." });
      socket.disconnect(true);
      return;
    }
    perPlayer.add(player.id);
    perAddress.add(address);
    const conn: Connection = {
      id: socket.id,
      playerId: player.id,
      seq: 0,
      emit: (event, payload) => {
        (socket.emit as (e: string, p: unknown) => void)(event, payload);
      },
      close: () => socket.disconnect(true),
    };
    const inputs = new Bucket(40, 60);
    const acts = new Bucket(15, 30);
    const reqs = new Bucket(8, 16);
    // Signalling comes in bursts (an offer, an answer, a dozen ICE candidates per peer).
    const signals = new Bucket(30, 80);
    const voiceKey = (id: string) => `${runtime.sim.world.realmId}|${id}`;
    const invalid = (issues: string[]) => conn.emit("notify", { kind: "error", code: "invalid_payload", message: issues.join("; ") });

    runtime.attach(conn, player);
    log.info({ player: player.id, realm: runtime.sim.world.realmId, players: runtime.playerCount() }, "player connected");

    socket.on("input", (raw) => {
      if (!inputs.take()) return;
      const parsed = InputSchema.safeParse(raw);
      if (parsed.success) runtime.input(player.id, parsed.data);
    });

    socket.on("act", (raw) => {
      if (!acts.take()) return;
      const parsed = ClientActionSchema.safeParse(raw);
      if (!parsed.success) return invalid(issuesOf(parsed.error));
      if (parsed.data.type === "voice") {
        // Guests get no voice (Requirement 25.2); the simulation refuses them too.
        if (player.isGuest) return conn.emit("notify", { kind: "error", code: "voice_guest", message: "Voice is for signed-in Players." });
        const key = voiceKey(player.id);
        if (parsed.data.state === "off") {
          if (voiceSockets.get(key)?.id === socket.id) voiceSockets.delete(key);
        } else voiceSockets.set(key, { id: socket.id, emit: (m) => socket.emit("voice:signal", m) });
      }
      runtime.act(player.id, parsed.data);
    });

    // WebRTC signalling (Requirement 25.2), relayed only between two current voice peers (the
    // simulation decides who they are). Validated and size-limited; never logged or stored.
    socket.on("voice:signal", (raw) => {
      if (player.isGuest || !signals.take()) return;
      const parsed = VoiceSignalSchema.safeParse(raw);
      if (!parsed.success) return invalid(["voice:signal: invalid or too large"]);
      const { to, ...rest } = parsed.data;
      if (voiceSockets.get(voiceKey(player.id))?.id !== socket.id) return;
      if (!runtime.sim.voicePeer(player.id, to)) return;
      voiceSockets.get(voiceKey(to))?.emit({ from: player.id, ...rest } as VoiceSignalIn);
    });

    socket.on("req", (raw, ack) => {
      if (typeof ack !== "function") return;
      if (!reqs.take()) return ack({ error: "rate_limited" });
      const parsed = RequestSchema.safeParse(raw);
      if (!parsed.success) return ack({ error: "invalid_payload" });
      ack(runtime.request(player.id, parsed.data));
    });

    socket.on("request_snapshot", () => {
      if (reqs.take()) runtime.sendSnapshot(conn);
    });

    socket.on("disconnect", () => {
      perPlayer.remove(player.id);
      perAddress.remove(address);
      // The tab that joined voice closed: out of voice at once (the world keeps the Player for the grace period).
      if (voiceSockets.get(voiceKey(player.id))?.id === socket.id) {
        voiceSockets.delete(voiceKey(player.id));
        runtime.act(player.id, { type: "voice", state: "off" });
      }
      runtime.detach(conn);
      log.info({ player: player.id }, "player disconnected");
    });
  });

  attachFamiliars(io, { realms, db, log });
  attachStreams(io, { realms, db, log });
  return io;
}

/** `rr stream` sockets per Player (one stream each; a reconnect briefly overlaps the old socket). */
export const MAX_STREAM_SOCKETS_PER_PLAYER = 3;

/**
 * `/stream`: Terminal_Streams (`rr stream`, Requirement 32) authenticate with a personal
 * Repo_Token of a Realm member (never a Guest), start or resume one stream, and send redacted
 * output. Every message is validated (rule 7) and rate-limited; nothing is sent back but acks,
 * so viewers can never reach the developer's terminal.
 */
function attachStreams(io: Server, deps: { realms: Realms; db?: Db | null; log: Logger }) {
  const { realms, db, log } = deps;
  const nsp = io.of("/stream") as unknown as import("socket.io").Namespace<StreamToServerEvents, ServerToStreamEvents, Record<string, never>, { token: RepoTokenInfo; host: RealmHost }>;
  const caps = new SocketCaps(MAX_STREAM_SOCKETS_PER_PLAYER);
  nsp.use(async (socket, next) => {
    try {
      const token = typeof socket.handshake.auth?.token === "string" ? socket.handshake.auth.token : "";
      const info = db && token ? await verifyRepoToken(db, token) : null;
      if (!info) return next(new Error("unauthorized"));
      // Repo_Tokens are only issued to signed-in members; a Guest id is refused all the same.
      if (info.playerId.startsWith("guest-")) return next(new Error("guest"));
      if (caps.full(info.playerId)) return next(new Error("too_many_streams"));
      const host = await realms.hostForMember(info.realmId, info.playerId);
      if (!host) return next(new Error("no_access"));
      socket.data.token = info;
      socket.data.host = host;
      next();
    } catch (err) {
      log.error({ err }, "stream auth failed");
      next(new Error("unavailable"));
    }
  });
  nsp.on("connection", (socket) => {
    const { token, host } = socket.data;
    const { playerId } = token;
    if (caps.full(playerId)) {
      socket.disconnect(true);
      return;
    }
    caps.add(playerId);
    const starts = new Bucket(0.5, 3);
    // Chunk count only; bytes are limited per stream by the hub (32 KB/s, 5 MB).
    const chunks = new Bucket(50, 100);
    const link = { id: socket.id, close: (reason: string) => (log.info({ player: playerId, reason }, "stream closed by the server"), socket.disconnect(true)) };
    let started = false;

    socket.on("stream:start", (raw, ack) => {
      if (typeof ack !== "function") return;
      if (!starts.take()) return ack({ ok: false, message: "Too many stream starts. Wait a few seconds." });
      const m = StreamStartSchema.safeParse(raw);
      if (!m.success) return ack({ ok: false, message: "Invalid stream start." });
      const r = host.streams.start(playerId, link, m.data.title, m.data.resume);
      started ||= r.ok;
      if (r.ok) log.info({ player: playerId, realm: token.realmId, resumed: !!m.data.resume }, "terminal stream started");
      ack(r);
    });
    socket.on("stream:data", (raw) => {
      if (!started || !chunks.take()) return;
      const m = StreamDataSchema.safeParse(raw);
      if (m.success) host.streams.data(playerId, socket.id, m.data.seq, m.data.chunk);
    });
    socket.on("stream:end", (raw, ack) => {
      const m = StreamEndSchema.safeParse(raw);
      if (started && m.success) host.streams.end(playerId, socket.id, m.data.code);
      if (typeof ack === "function") ack({ ok: m.success });
    });
    socket.on("disconnect", () => {
      caps.remove(playerId);
      host.streams.disconnect(playerId, socket.id);
    });
  });
}

/**
 * `/familiar`: Familiar_Bridges (`rr familiar`) authenticate with a Repo_Token, register their
 * repository, and relay summaries (rule 9). Every message is validated (rule 7) and rate-limited.
 */
function attachFamiliars(io: Server, deps: { realms: Realms; db?: Db | null; log: Logger }) {
  const { realms, db, log } = deps;
  const nsp = io.of("/familiar") as unknown as import("socket.io").Namespace<BridgeToServerEvents, ServerToBridgeEvents, Record<string, never>, { token: RepoTokenInfo }>;
  const bridges = new SocketCaps(MAX_BRIDGES_PER_PLAYER);
  nsp.use(async (socket, next) => {
    try {
      const token = typeof socket.handshake.auth?.token === "string" ? socket.handshake.auth.token : "";
      const info = db && token ? await verifyRepoToken(db, token) : null;
      if (!info) return next(new Error("unauthorized"));
      if (bridges.full(info.playerId)) return next(new Error("too_many_bridges"));
      socket.data.token = info;
      next();
    } catch (err) {
      log.error({ err }, "bridge auth failed");
      next(new Error("unavailable"));
    }
  });
  nsp.on("connection", (socket) => {
    const { realmId, playerId } = socket.data.token;
    // Checked again here, where it can't race (handshakes run concurrently).
    if (bridges.full(playerId)) {
      socket.disconnect(true);
      return;
    }
    bridges.add(playerId);
    // Every bridge event is rate-limited; a hello reads the database and GitHub, so it gets fewer.
    const hellos = new Bucket(0.2, 3);
    const actions = new Bucket(10, 20);
    let registered: { repo: string; host: NonNullable<Awaited<ReturnType<Realms["host"]>>> } | null = null;

    socket.on("familiar:hello", async (raw, ack) => {
      if (typeof ack !== "function") return;
      if (!hellos.take()) return ack({ ok: false, message: "Too many hellos from this bridge. Wait a few seconds." });
      const m = BridgeHelloSchema.safeParse(raw);
      if (!m.success) return ack({ ok: false, message: "Invalid hello." });
      try {
        const host = await realms.hostForMember(realmId, playerId);
        if (!host) return ack({ ok: false, message: "That Realm isn't available." });
        const repo = await host.readableRepo(playerId, m.data.repo).catch((err: Error) => {
          throw new Error(err.message);
        });
        registered = { repo, host };
        host.familiars.connect(playerId, {
          id: socket.id,
          repo,
          summon: (t) => socket.timeout(5000).emitWithAck("familiar:summon", t),
          decide: (requestId, allow) => socket.emit("familiar:decision", { requestId, allow }),
          close: (reason) => {
            log.info({ player: playerId, reason }, "bridge replaced");
            socket.disconnect(true);
          },
        });
        log.info({ player: playerId, realm: realmId, repo }, "familiar bridge connected");
        ack({ ok: true, message: `Connected to ${host.name} for ${m.data.repo}.` });
      } catch (err) {
        ack({ ok: false, message: (err as Error).message });
      }
    });

    socket.on("familiar:action", (raw) => {
      if (!registered || !actions.take()) return;
      const a = BridgeActionSchema.safeParse(raw);
      if (a.success) registered.host.familiars.action(playerId, socket.id, a.data);
    });
    socket.on("familiar:busy", (raw) => {
      if (!registered || !actions.take()) return;
      const b = BridgeBusySchema.safeParse(raw);
      if (b.success) registered.host.familiars.busy(playerId, socket.id, b.data.busy);
    });
    socket.on("familiar:permission", (raw) => {
      if (!registered || !actions.take()) return;
      const p = BridgePermissionSchema.safeParse(raw);
      if (p.success) registered.host.familiars.permission(playerId, socket.id, p.data);
    });
    socket.on("familiar:permission:done", (raw) => {
      if (!registered || !actions.take()) return;
      const d = BridgePermissionDoneSchema.safeParse(raw);
      if (d.success) registered.host.familiars.permission(playerId, socket.id, null);
    });
    socket.on("disconnect", () => {
      bridges.remove(playerId);
      registered?.host.familiars.disconnect(playerId, socket.id);
      log.info({ player: playerId }, "familiar bridge disconnected");
    });
  });
}

/** The leaderboard opt-in kept in `Player.settings` (off unless the Player turned it on, Requirement 29.2). */
function leaderboardOptIn(settings: unknown): boolean {
  return !!settings && typeof settings === "object" && (settings as { leaderboard?: unknown }).leaderboard === true;
}
