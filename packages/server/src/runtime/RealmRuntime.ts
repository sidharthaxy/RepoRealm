import {
  AreaDiffer,
  CONFIG,
  isEmpty,
  RealmSim,
  toDelta,
  toWire,
  type AreaDelta,
  type ClientAction,
  type InputMsg,
  type Notify,
  type Request,
  type ResponseOf,
  type ServerToClientEvents,
  type ClassName,
  type HostEvent,
  type WorldDef,
} from "@reporealm/shared";
import { runSteps, type Command } from "./gameLoop.ts";

/** One client connection, independent of the transport (Socket.io in production, a fake in tests). */
export interface Connection {
  readonly id: string;
  readonly playerId: string;
  seq: number;
  emit<K extends keyof ServerToClientEvents>(event: K, payload: Parameters<ServerToClientEvents[K]>[0]): void;
  /** Drop the connection (access was revoked). */
  close?(): void;
}

export interface PlayerInfo {
  id: string;
  name: string;
  /** Primary Guild ("" for none). */
  guild: string;
  guilds?: string[];
  readable?: string[];
  isGuest: boolean;
  cls?: ClassName;
  guildmasterOf?: string[];
  xp?: number;
  /** Opted in to the Guild leaderboard (from `Player.settings`). */
  leaderboard?: boolean;
  /** A Realm admin: an owner of the GitHub organization. */
  admin?: boolean;
}

export interface RealmRuntimeOptions {
  allowDebug?: boolean;
  /** The Realm to simulate; the Demo_Realm when omitted. */
  world?: WorldDef;
  /** Enemy changes the simulation asks for (persistent Realms): run them through the Event_Queue. */
  onHostEvent?: (e: HostEvent) => void;
  /** A Player joined (or rejoined) the world. */
  onAttach?: (playerId: string) => void;
  /** Wall-clock time (epoch ms) for the simulation's busy times (Requirement 36.5); none when omitted. */
  clock?: () => number;
}

export interface Scheduler {
  now(): number;
  every(ms: number, fn: () => void): () => void;
  later(ms: number, fn: () => void): () => void;
}

export const realScheduler: Scheduler = {
  now: () => performance.now() / 1000,
  every: (ms, fn) => {
    const h = setInterval(fn, ms);
    return () => clearInterval(h);
  },
  later: (ms, fn) => {
    const h = setTimeout(fn, ms);
    return () => clearTimeout(h);
  },
};

/**
 * Most client inputs and actions waiting for the next Game_Loop step. Past this they are
 * dropped (clients resend input; a lost action is a lost click). WorldCommands carry state
 * that is already persisted, so they are always kept.
 */
export const MAX_CLIENT_COMMANDS = 5000;

/**
 * A Realm on the Server: the simulation, its serial command inbox, the 60 Hz Game_Loop,
 * the 20 Hz Broadcaster, and the connections of the Players inside it.
 */
export class RealmRuntime {
  readonly sim: RealmSim;
  private inbox: Command[] = [];
  /** Client commands (input, act) in the inbox. */
  private clientCommands = 0;
  private conns = new Map<string, Set<Connection>>();
  private grace = new Map<string, () => void>();
  private differ = new AreaDiffer();
  private carry = 0;
  private last = 0;
  private stops: (() => void)[] = [];
  /** When each connection last got a delta or snapshot (scheduler seconds). */
  private lastSent = new WeakMap<Connection, number>();

  constructor(
    private scheduler: Scheduler = realScheduler,
    private opts: RealmRuntimeOptions = {},
  ) {
    this.sim = new RealmSim({ allowDebug: opts.allowDebug, world: opts.world, clock: opts.clock });
  }

  /** Queue a WorldCommand; the Game_Loop applies it on its next step. */
  command(apply: (sim: RealmSim) => void): void {
    this.inbox.push({ kind: "world", apply });
  }

  /** Whether a Player has a live connection here. */
  isConnected(playerId: string): boolean {
    return this.conns.has(playerId);
  }

  connectedPlayers(): string[] {
    return [...this.conns.keys()];
  }

  /** Remove a Player now: tell each connection why, close it, and leave the world without a grace period. */
  kick(playerId: string, message: string): void {
    const set = this.conns.get(playerId);
    this.conns.delete(playerId);
    this.grace.get(playerId)?.();
    this.grace.delete(playerId);
    for (const c of set ?? []) {
      c.emit("notify", { kind: "error", code: "no_access", message });
      c.close?.();
    }
    this.command((sim) => sim.leave(playerId));
  }

  start(): void {
    this.last = this.scheduler.now();
    this.stops.push(this.scheduler.every(1000 / CONFIG.tickHz, () => this.loop()));
    this.stops.push(this.scheduler.every(1000 / CONFIG.broadcastHz, () => this.broadcast()));
  }

  stop(): void {
    for (const s of this.stops.splice(0)) s();
    for (const g of this.grace.values()) g();
    this.grace.clear();
  }

  /** One Game_Loop pass: fixed steps for the elapsed time, then route the simulation's messages. */
  loop(): void {
    const now = this.scheduler.now();
    this.carry = runSteps(this.sim, this.inbox, this.carry, now - this.last);
    this.last = now;
    this.clientCommands = this.inbox.length === 0 ? 0 : this.inbox.filter((c) => c.kind !== "world").length;
    this.route();
  }

  /** Commands waiting for the next Game_Loop step. */
  get pending(): number {
    return this.inbox.length;
  }

  attach(conn: Connection, player: PlayerInfo): void {
    const cancel = this.grace.get(player.id);
    if (cancel) {
      cancel();
      this.grace.delete(player.id);
    }
    const cls = player.cls ?? "ghost-hunter";
    this.sim.join({ id: player.id, name: player.name, guild: player.guild, guilds: player.guilds, readable: player.readable, isGuest: player.isGuest, cls, appearance: { cls, seed: player.id }, guildmasterOf: player.guildmasterOf, xp: player.xp, leaderboard: player.leaderboard, admin: player.admin });
    let set = this.conns.get(player.id);
    if (!set) {
      set = new Set();
      this.conns.set(player.id, set);
    }
    set.add(conn);
    this.route();
    this.sendSnapshot(conn);
    this.opts.onAttach?.(player.id);
  }

  /** When a Player's last connection drops, keep them in the world for the grace period. */
  detach(conn: Connection): void {
    const set = this.conns.get(conn.playerId);
    if (!set) return;
    set.delete(conn);
    if (set.size > 0) return;
    this.conns.delete(conn.playerId);
    this.grace.set(
      conn.playerId,
      this.scheduler.later(CONFIG.graceMs, () => {
        this.grace.delete(conn.playerId);
        if (!this.conns.has(conn.playerId)) this.sim.leave(conn.playerId);
      }),
    );
  }

  input(playerId: string, msg: InputMsg): void {
    if (this.clientCommands >= MAX_CLIENT_COMMANDS) return;
    this.clientCommands++;
    this.inbox.push({ kind: "input", playerId, msg });
  }

  act(playerId: string, action: ClientAction): void {
    if (this.clientCommands >= MAX_CLIENT_COMMANDS) return;
    this.clientCommands++;
    this.inbox.push({ kind: "act", playerId, action });
  }

  request(playerId: string, req: Request): ResponseOf[Request["kind"]] | null {
    return this.sim.request(playerId, req as never);
  }

  sendSnapshot(conn: Connection): void {
    const p = this.sim.players.get(conn.playerId);
    if (!p) return;
    // Bring the Broadcaster's baseline for this Area up to now first, so the snapshot and the
    // baseline agree and the next delta carries exactly the changes after the snapshot.
    this.flushArea(p.areaId, conn);
    const snap = this.sim.snapshot(conn.playerId, ++conn.seq, toWire);
    if (!snap) return;
    conn.emit("area:enter", snap);
    this.lastSent.set(conn, this.scheduler.now());
  }

  /** Send an Area's pending changes to its connected occupants now (except `skip`, which gets a snapshot). */
  private flushArea(areaId: string, skip: Connection): void {
    const changes = this.differ.diff(areaId, this.sim);
    if (isEmpty(changes)) return;
    for (const q of this.sim.players.values()) {
      if (q.areaId !== areaId) continue;
      for (const c of this.connsOf(q.id)) if (c !== skip) this.emitDelta(c, toDelta(this.sim.changesFor(q, changes), ++c.seq, this.sim.time, q.lastSeq));
    }
  }

  playerCount(): number {
    return this.sim.players.size;
  }

  private connsOf(playerId: string): Iterable<Connection> {
    return this.conns.get(playerId) ?? [];
  }

  private send(playerId: string, n: Notify): void {
    for (const c of this.connsOf(playerId)) c.emit("notify", n);
  }

  /** Deliver the simulation's outbox: transfers get a fresh snapshot, notifies go to their audience. */
  private route(): void {
    for (const m of this.sim.drain()) {
      if (m.to === "transfer") for (const c of this.connsOf(m.id)) this.sendSnapshot(c);
      else if (m.to === "player") this.send(m.id, m.notify);
      else if (m.to === "area") {
        for (const p of this.sim.players.values()) if (p.areaId === m.id) this.send(p.id, m.notify);
      } else this.opts.onHostEvent?.(m.event);
    }
  }

  private emitDelta(c: Connection, d: AreaDelta): void {
    c.emit("delta", d);
    this.lastSent.set(c, this.scheduler.now());
  }

  /**
   * The Broadcaster: one delta per occupied Area, sequenced per connection. A quiet Area
   * still gets an empty delta every `heartbeatMs`, so a Client that missed one sees the gap.
   */
  broadcast(): void {
    const now = this.scheduler.now();
    const byArea = new Map<string, string[]>();
    for (const p of this.sim.players.values()) {
      if (!this.conns.has(p.id)) continue;
      const list = byArea.get(p.areaId) ?? [];
      list.push(p.id);
      byArea.set(p.areaId, list);
    }
    for (const [areaId, players] of byArea) {
      const changes = this.differ.diff(areaId, this.sim);
      const quiet = isEmpty(changes);
      for (const pid of players) {
        const p = this.sim.players.get(pid);
        const ack = p?.lastSeq ?? 0;
        const seen = p ? this.sim.changesFor(p, changes) : changes;
        for (const c of this.connsOf(pid)) {
          if (quiet && now - (this.lastSent.get(c) ?? 0) < CONFIG.heartbeatMs / 1000) continue;
          this.emitDelta(c, toDelta(seen, ++c.seq, this.sim.time, ack));
        }
      }
    }
  }
}
