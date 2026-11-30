import type { Server as HttpServer } from "node:http";
import type { BridgeToServerEvents, ClientToServerEvents, ServerToBridgeEvents, ServerToClientEvents } from "@reporealm/shared";
import { BridgeActionSchema, BridgeBusySchema, BridgeHelloSchema, BridgePermissionDoneSchema, BridgePermissionSchema, ClientActionSchema, InputSchema, issuesOf, RequestSchema } from "@reporealm/shared/schemas";
import { verifyRepoToken, type RepoTokenInfo } from "./auth/repoTokens.ts";
import type { Logger } from "pino";
import { Server } from "socket.io";
import type { Claims, TokenService } from "./auth/tokens.ts";
import type { Db } from "./db.ts";
import type { Env } from "./env.ts";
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

const REALM_ID = /^gh-\d{1,15}$/;

export function attachRealtime(http: HttpServer, deps: { env: Env; tokens: TokenService; realms: Realms; db?: Db | null; log: Logger }) {
  const { env, tokens, realms, db, log } = deps;
  const io = new Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>(http, {
    cors: { origin: env.origins, methods: ["GET", "POST"] },
    maxHttpBufferSize: 64 * 1024,
    pingInterval: 10_000,
    pingTimeout: 8_000,
  });

  // Who is connecting, and to which Realm. Guests only ever reach the Demo_Realm (rule 5).
  io.use(async (socket, next) => {
    try {
      const auth = (socket.handshake.auth ?? {}) as { token?: unknown; realm?: unknown };
      const token = typeof auth.token === "string" ? auth.token : "";
      const claims = token ? await tokens.verify(token) : null;
      if (!claims) return next(new Error("unauthorized"));
      if (claims.role === "guest") {
        socket.data.claims = claims;
        socket.data.runtime = realms.demo;
        socket.data.player = { id: claims.sub, name: claims.name, guild: claims.guildId, isGuest: true };
        return next();
      }
      const realmId = typeof auth.realm === "string" ? auth.realm : "";
      if (!db || !REALM_ID.test(realmId)) return next(new Error("no_realm"));
      const host = await realms.host(realmId);
      const access = host ? await host.access(claims.sub) : null;
      if (!host || !access) return next(new Error("no_access"));
      const player = await db.player.findUnique({ where: { id: claims.sub } });
      if (!player) return next(new Error("unauthorized"));
      socket.data.claims = claims;
      socket.data.runtime = host.runtime;
      socket.data.player = { id: player.id, name: player.name || player.login, guild: access.guilds[0] ?? "", guilds: access.guilds, readable: access.readable, guildmasterOf: access.guildmasterOf, xp: host.xpOf(player.id), leaderboard: leaderboardOptIn(player.settings), isGuest: false };
      next();
    } catch (err) {
      log.error({ err }, "socket auth failed");
      next(new Error("unavailable"));
    }
  });

  io.on("connection", (socket) => {
    const { runtime, player } = socket.data;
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
      runtime.act(player.id, parsed.data);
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
      runtime.detach(conn);
      log.info({ player: player.id }, "player disconnected");
    });
  });

  attachFamiliars(io, { realms, db, log });
  return io;
}

/**
 * `/familiar`: Familiar_Bridges (`rr familiar`) authenticate with a Repo_Token, register their
 * repository, and relay summaries (rule 9). Every message is validated (rule 7) and rate-limited.
 */
function attachFamiliars(io: Server, deps: { realms: Realms; db?: Db | null; log: Logger }) {
  const { realms, db, log } = deps;
  const nsp = io.of("/familiar") as unknown as import("socket.io").Namespace<BridgeToServerEvents, ServerToBridgeEvents, Record<string, never>, { token: RepoTokenInfo }>;
  nsp.use(async (socket, next) => {
    try {
      const token = typeof socket.handshake.auth?.token === "string" ? socket.handshake.auth.token : "";
      const info = db && token ? await verifyRepoToken(db, token) : null;
      if (!info) return next(new Error("unauthorized"));
      socket.data.token = info;
      next();
    } catch (err) {
      log.error({ err }, "bridge auth failed");
      next(new Error("unavailable"));
    }
  });
  nsp.on("connection", (socket) => {
    const { realmId, playerId } = socket.data.token;
    const actions = new Bucket(10, 20);
    let registered: { repo: string; host: NonNullable<Awaited<ReturnType<Realms["host"]>>> } | null = null;

    socket.on("familiar:hello", async (raw, ack) => {
      if (typeof ack !== "function") return;
      const m = BridgeHelloSchema.safeParse(raw);
      if (!m.success) return ack({ ok: false, message: "Invalid hello." });
      try {
        const host = await realms.host(realmId);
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
      const b = BridgeBusySchema.safeParse(raw);
      if (registered && b.success) registered.host.familiars.busy(playerId, socket.id, b.data.busy);
    });
    socket.on("familiar:permission", (raw) => {
      const p = BridgePermissionSchema.safeParse(raw);
      if (registered && p.success && actions.take()) registered.host.familiars.permission(playerId, socket.id, p.data);
    });
    socket.on("familiar:permission:done", (raw) => {
      const d = BridgePermissionDoneSchema.safeParse(raw);
      if (registered && d.success) registered.host.familiars.permission(playerId, socket.id, null);
    });
    socket.on("disconnect", () => {
      registered?.host.familiars.disconnect(playerId, socket.id);
      log.info({ player: playerId }, "familiar bridge disconnected");
    });
  });
}

/** The leaderboard opt-in kept in `Player.settings` (off unless the Player turned it on, Requirement 29.2). */
function leaderboardOptIn(settings: unknown): boolean {
  return !!settings && typeof settings === "object" && (settings as { leaderboard?: unknown }).leaderboard === true;
}
