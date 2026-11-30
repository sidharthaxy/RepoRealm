import type { Server as HttpServer } from "node:http";
import type { ClientToServerEvents, ServerToClientEvents } from "@reporealm/shared";
import { ClientActionSchema, InputSchema, issuesOf, RequestSchema } from "@reporealm/shared/schemas";
import type { Logger } from "pino";
import { Server } from "socket.io";
import type { GuestClaims, TokenService } from "./auth/tokens.ts";
import type { Env } from "./env.ts";
import type { Connection, RealmRuntime } from "./runtime/RealmRuntime.ts";

interface SocketData {
  claims: GuestClaims;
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

export function attachRealtime(http: HttpServer, deps: { env: Env; tokens: TokenService; runtime: RealmRuntime; log: Logger }) {
  const { env, tokens, runtime, log } = deps;
  const io = new Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>(http, {
    cors: { origin: env.origins, methods: ["GET", "POST"] },
    maxHttpBufferSize: 64 * 1024,
    pingInterval: 10_000,
    pingTimeout: 8_000,
  });

  io.use(async (socket, next) => {
    const token = typeof socket.handshake.auth?.token === "string" ? socket.handshake.auth.token : "";
    const claims = token ? await tokens.verify(token) : null;
    if (!claims) {
      next(new Error("unauthorized"));
      return;
    }
    socket.data.claims = claims;
    next();
  });

  io.on("connection", (socket) => {
    const claims = socket.data.claims;
    const conn: Connection = {
      id: socket.id,
      playerId: claims.sub,
      seq: 0,
      emit: (event, payload) => {
        (socket.emit as (e: string, p: unknown) => void)(event, payload);
      },
    };
    const inputs = new Bucket(40, 60);
    const acts = new Bucket(15, 30);
    const reqs = new Bucket(8, 16);
    const invalid = (issues: string[]) => conn.emit("notify", { kind: "error", code: "invalid_payload", message: issues.join("; ") });

    runtime.attach(conn, { id: claims.sub, name: claims.name, guild: claims.guildId, isGuest: true });
    log.info({ player: claims.sub, players: runtime.playerCount() }, "player connected");

    socket.on("input", (raw) => {
      if (!inputs.take()) return;
      const parsed = InputSchema.safeParse(raw);
      if (parsed.success) runtime.input(claims.sub, parsed.data);
    });

    socket.on("act", (raw) => {
      if (!acts.take()) return;
      const parsed = ClientActionSchema.safeParse(raw);
      if (!parsed.success) return invalid(issuesOf(parsed.error));
      runtime.act(claims.sub, parsed.data);
    });

    socket.on("req", (raw, ack) => {
      if (typeof ack !== "function") return;
      if (!reqs.take()) return ack({ error: "rate_limited" });
      const parsed = RequestSchema.safeParse(raw);
      if (!parsed.success) return ack({ error: "invalid_payload" });
      ack(runtime.request(claims.sub, parsed.data));
    });

    socket.on("request_snapshot", () => {
      if (reqs.take()) runtime.sendSnapshot(conn);
    });

    socket.on("disconnect", () => {
      runtime.detach(conn);
      log.info({ player: claims.sub }, "player disconnected");
    });
  });

  return io;
}
