import type { Server as HttpServer } from "node:http";
import type { ClientToServerEvents, ServerToClientEvents } from "@reporealm/shared";
import { ClientActionSchema, InputSchema, issuesOf, RequestSchema } from "@reporealm/shared/schemas";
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
      socket.data.player = { id: player.id, name: player.name || player.login, guild: access.guilds[0] ?? "", guilds: access.guilds, readable: access.readable, guildmasterOf: access.guildmasterOf, xp: host.xpOf(player.id), isGuest: false };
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

  return io;
}
