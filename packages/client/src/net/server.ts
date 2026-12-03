import type { AreaDelta, AreaLayout, AreaSnapshot, ClientAction, ClientToServerEvents, InputMsg, Notify, Request, ResponseOf, ServerToClientEvents, VoiceIce, VoiceSignal, VoiceSignalIn } from "@reporealm/shared";
import { io, type Socket } from "socket.io-client";
import type { Entry } from "./connect.ts";
import type { SourceHandlers, WorldSource } from "./source.ts";

const TOKEN_KEY = "reporealm.guestToken";

/** The real thing: the authoritative RepoRealm Server over Socket.io. */
export class ServerSource implements WorldSource {
  readonly mode = "server" as const;
  private socket: Socket<ServerToClientEvents, ClientToServerEvents> | null = null;
  private token = "";
  /** The latest layout of each Area, with the key it was served for. */
  private layouts = new Map<string, { key: string; layout: Promise<AreaLayout> }>();
  /** Messages are handled strictly in order, waiting for layouts to load. */
  private chain: Promise<void> = Promise.resolve();

  constructor(
    private url: string,
    private entry: Entry = { kind: "guest" },
  ) {}

  private get realmQuery(): string {
    return this.entry.kind === "player" ? `?realm=${encodeURIComponent(this.entry.realmId)}` : "";
  }

  private async guestToken(fresh = false): Promise<string> {
    const saved = fresh ? null : sessionStorage.getItem(TOKEN_KEY);
    if (saved) return saved;
    const res = await fetch(`${this.url}/auth/guest`, { method: "POST" });
    if (!res.ok) throw new Error(`guest sign-in failed (${res.status})`);
    const body = (await res.json()) as { token: string };
    sessionStorage.setItem(TOKEN_KEY, body.token);
    return body.token;
  }

  private layout(areaId: string, key: string): Promise<AreaLayout> {
    const hit = this.layouts.get(areaId);
    if (hit?.key === key) return hit.layout;
    const q = this.realmQuery;
    const p = fetch(`${this.url}/api/areas/${encodeURIComponent(areaId)}/layout${q}${q ? "&" : "?"}v=${encodeURIComponent(key)}`, { headers: { Authorization: `Bearer ${this.token}` } }).then(async (r) => {
        if (!r.ok) throw new Error(`layout ${areaId}: ${r.status}`);
        return (await r.json()) as AreaLayout;
      });
    p.catch(() => this.layouts.delete(areaId));
    this.layouts.set(areaId, { key, layout: p });
    return p;
  }

  private queue(fn: () => void | Promise<void>): void {
    this.chain = this.chain.then(fn).catch((err) => console.error("[server source]", err));
  }

  /** Connect, or reject within `timeoutMs` so the Client can fall back to the offline demo. */
  async start(h: SourceHandlers, timeoutMs = 4000): Promise<void> {
    h.status("connecting");
    this.token = this.entry.kind === "player" ? this.entry.token : await withTimeout(this.guestToken(), timeoutMs);
    await withTimeout(this.connect(h, false), timeoutMs);
  }

  private connect(h: SourceHandlers, retried: boolean): Promise<void> {
    return new Promise((resolve, reject) => {
      const auth = this.entry.kind === "player" ? { token: this.token, realm: this.entry.realmId } : { token: this.token };
      const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(this.url, { auth, transports: ["websocket"], reconnectionDelayMax: 4000 });
      this.socket = socket;
      let first = true;
      socket.on("connect", () => {
        h.status("online");
        if (first) {
          first = false;
          resolve();
        }
      });
      socket.on("connect_error", async (err) => {
        // Signed-in Players: a refused Realm or an expired session ends the attempt.
        if (this.entry.kind === "player" && ["unauthorized", "no_access", "no_realm"].includes(err.message)) {
          socket.close();
          if (first) reject(new Error(err.message));
          else h.status("expired");
          return;
        }
        if (err.message !== "unauthorized") return;
        socket.close();
        if (!first) {
          // The guest pass expired mid-session: back to the title screen.
          sessionStorage.removeItem(TOKEN_KEY);
          h.status("expired");
          return;
        }
        if (retried) return reject(err);
        // A stale saved token from an earlier visit: get a new one once.
        try {
          this.token = await this.guestToken(true);
          await this.connect(h, true);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
      socket.on("disconnect", () => h.status("reconnecting"));
      socket.on("area:enter", (s: AreaSnapshot) => this.queue(async () => h.enter(s, await this.layout(s.areaId, s.layoutKey))));
      socket.on("delta", (d: AreaDelta) => this.queue(() => h.delta(d)));
      socket.on("notify", (n: Notify) => this.queue(() => h.notify(n)));
      // Signalling isn't queued behind layouts: a call shouldn't wait for an Area to load.
      socket.on("voice:signal", (m: VoiceSignalIn) => h.voiceSignal?.(m));
    });
  }

  voiceSignal(m: VoiceSignal): void {
    this.socket?.emit("voice:signal", m);
  }

  /** ICE servers for voice (`GET /api/voice/ice`); null when the Server refuses or can't be reached. */
  async voiceIce(): Promise<VoiceIce | null> {
    try {
      const r = await fetch(`${this.url}/api/voice/ice`, { headers: { Authorization: `Bearer ${this.token}` } });
      return r.ok ? ((await r.json()) as VoiceIce) : null;
    } catch {
      return null;
    }
  }

  input(m: InputMsg): void {
    this.socket?.volatile.emit("input", m);
  }

  act(a: ClientAction): void {
    this.socket?.emit("act", a);
  }

  async request<K extends Request["kind"]>(r: Extract<Request, { kind: K }>): Promise<ResponseOf[K] | null> {
    if (!this.socket) return null;
    try {
      const res = await this.socket.timeout(5000).emitWithAck("req", r);
      if (res && typeof res === "object" && "error" in (res as object)) return null;
      return res as ResponseOf[K];
    } catch {
      return null;
    }
  }

  resync(): void {
    this.socket?.emit("request_snapshot");
  }

  stop(): void {
    this.socket?.close();
    this.socket = null;
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timed out")), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}
