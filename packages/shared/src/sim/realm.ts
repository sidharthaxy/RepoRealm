import { canEnter, canSeeGuild, type AccessFacts, type AccessTarget } from "../access.ts";
import { CONFIG } from "../config.ts";
import { GHOSTS, ISSUES, LINT, PRS, RESIDENTS, SCRIPTED_GHOST, type DemoGhost, type DemoIssue, type DemoPerson } from "../demo/data.ts";
import { applyTestRun, claimGhost, EMPTY_GHOSTS, releaseGhost, type GhostChanges, type GhostRec, type GhostState } from "../domain/ghosts.ts";
import type { Appearance, BubbleKind, CharacterEntity, ChestEntity, CreatureEntity, Entity, FamiliarEntity, FxKind, GhostEntity, GremlinEntity, LichEntity, SpikeEntity } from "../entities.ts";
import { hashString } from "../hash.ts";
import { findRoomForFile, generateCryptLayout, roomSlot } from "../layout/crypt.ts";
import { forestSpawnPoints, generateForestLayout } from "../layout/forest.ts";
import { generateHallLayout } from "../layout/hall.ts";
import { generateTavernLayout } from "../layout/tavern.ts";
import { moveCircle, MOVE, type WalkGrid } from "../physics/movement.ts";
import { findPath } from "../physics/path.ts";
import type { AreaSnapshot, Card, ClientAction, Counts, Directory, InputMsg, Notify, PoolItem, Request, ResponseOf } from "../protocol.ts";
import type { AreaLayout, AreaRef, ClassName, Zone } from "../types.ts";
import { FamiliarBrain } from "./familiar.ts";
import { runDemoStep } from "./script.ts";
import { applySeatFacing, faceVelocity, nearestFree, shortTest, sizeOf, stepAlong } from "./util.ts";
import { demoWorld, type WorldDef, type WorldGuild, type WorldRepo } from "./world.ts";

export interface SimPlayer {
  id: string;
  name: string;
  /** Primary Guild: home Hall and Forest. */
  guild: string;
  /** Every Guild the Player belongs to (GitHub teams). */
  guilds: string[];
  /** Repositories GitHub lets the Player read: the only Crypts they may enter. */
  readable: Set<string>;
  cls: ClassName;
  appearance: Appearance;
  isGuest: boolean;
  areaId: string;
  visitor: boolean;
  hp: number;
  xp: number;
  claimed: Set<string>;
  lastSeq: number;
  /** Bumped on every host-side move of the Player (teleport, seat, respawn, Transition). */
  fence: number;
  lastInputAt: number;
  lastMovedAt: number;
  spikeTick: number;
  enteredAt: number;
  encounters: boolean;
  encounterSeen: Map<string, number>;
  encounterWith?: string;
  channel: string;
  admitted: Set<string>;
  familiar: FamiliarBrain;
}

export interface AreaState {
  id: string;
  layout: AreaLayout;
  entities: Map<string, Entity>;
  /** The Hall grid as a visitor sees it: velvet-rope tiles are solid. */
  visitorGrid?: WalkGrid;
  chatterAt: number;
  chatterIdx: number;
}

/** A message from the simulation to its host, addressed to a Player, an Area, or everyone. */
export type Outbound =
  | { to: "player"; id: string; notify: Notify }
  | { to: "area"; id: string; notify: Notify }
  /** The Player changed Area: the host must send them a fresh snapshot. */
  | { to: "transfer"; id: string }
  /** A state-changing request the host must run through the Realm's Event_Queue (persistent Realms). */
  | { to: "host"; event: HostEvent };

/** Enemy changes a persistent Realm makes through its Event_Queue, never in the simulation. */
export type HostEvent = { kind: "claim" | "release"; playerId: string; repo: string; testId: string };

export interface RealmSimOptions {
  /** Randomness for Roll the Dice only. Reducers and generators never use it. */
  rng?: () => number;
  /** Allow `debug:*` actions (offline demo, development Server). */
  allowDebug?: boolean;
  /** The Realm to build. Defaults to the Demo_Realm. */
  world?: WorldDef;
}

const LICH_AREA = "crypt:hollowmere-web";

const TAVERN_CHATTER: { who: string; body: string; bubble: BubbleKind }[] = [
  { who: "rowan", body: "The lich in web is down to 4 HP. Who's pushing next?", bubble: "sword" },
  { who: "juno", body: "Anyone want to pair on the tokens ghost after lunch?", bubble: "question" },
  { who: "kip", body: "Rust vs Go table is open, bring snacks.", bubble: "note" },
  { who: "sable", body: "Blood Moon Hunt on Friday. Bring your dice.", bubble: "dots" },
  { who: "theo", body: "Release notes are up on the notice board.", bubble: "scroll" },
  { who: "iris", body: "Back from my Sealed Chamber, what did I miss?", bubble: "dots" },
  { who: "bram", body: "Coffee is the real Familiar.", bubble: "heart" },
  { who: "ada", body: "Fixed the candle flicker. Torches are lit in components!", bubble: "heart" },
];

/**
 * One Realm's world: Areas, enemies, people, Familiars, and the demo script. Pure: no I/O,
 * no clock (time advances only through `tick`). The Server runs it authoritatively; the
 * offline demo runs the same code in the browser.
 */
export class RealmSim {
  time = 0;
  world: WorldDef;
  readonly players = new Map<string, SimPlayer>();
  readonly areas = new Map<string, AreaState>();
  readonly outbox: Outbound[] = [];
  readonly ghosts = new Map<string, GhostEntity>();
  readonly issues = new Map<string, DemoIssue & { claimant?: string }>();
  readonly people = new Map<string, DemoPerson>();
  /** Lint error counts per repository and file (Spike_Traps). */
  readonly spikes = new Map<string, Map<string, number>>();
  readonly where = new Map<string, string>();
  lich: LichEntity | null = null;
  vaultOpen = false;
  readonly rng: () => number;
  readonly allowDebug: boolean;
  private layouts = new Map<string, AreaLayout>();
  private chestSpots = new Map<string, { x: number; y: number }>();
  private timers: { at: number; fn: () => void }[] = [];
  private runCounter = 0;
  /** The Demo_Realm's Ghost reducer state per repository (persistent Realms keep theirs in the database). */
  private demoGhosts = new Map<string, GhostState>();
  private nextReset = CONFIG.demoResetMs / 1000;
  private nextAmbient = 40;
  private ambientIdx = 0;

  constructor(opts: RealmSimOptions = {}) {
    this.rng = opts.rng ?? Math.random;
    this.allowDebug = opts.allowDebug ?? false;
    this.world = opts.world ?? demoWorld();
    for (const p of this.world.people) this.people.set(p.id, p);
    if (this.world.isDemo) this.resetEnemies();
  }

  get tavernId(): string {
    return `tavern:${this.world.realmId}`;
  }

  guildOf(id: string): WorldGuild | undefined {
    return this.world.guilds.find((g) => g.id === id);
  }

  /** Whether enemies live in the database and change only through the host's Event_Queue. */
  get persistent(): boolean {
    return !this.world.isDemo;
  }

  /** Put every enemy back to the demo's starting state. */
  private resetEnemies(): void {
    this.ghosts.clear();
    this.demoGhosts.clear();
    this.issues.clear();
    for (const i of ISSUES) this.issues.set(`${i.repo}#${i.number}`, { ...i });
    for (const g of GHOSTS) this.addGhostState(g);
    for (const g of GHOSTS) {
      const st = this.demoGhosts.get(g.repo) ?? EMPTY_GHOSTS;
      this.demoGhosts.set(g.repo, { files: st.files, ghosts: { ...st.ghosts, [g.testId]: { testId: g.testId, testFile: g.testFile, message: g.message } } });
    }
    this.spikes.clear();
    for (const l of LINT) {
      let m = this.spikes.get(l.repo);
      if (!m) this.spikes.set(l.repo, (m = new Map()));
      m.set(l.file, l.errors);
    }
    const pr = PRS[0]!;
    this.lich = { id: `lich:${pr.repo}#${pr.number}`, kind: "lich", x: 0, y: 0, repo: pr.repo, pr: pr.number, title: pr.title, hp: pr.failing.length, maxHp: 6, failing: [...pr.failing] };
    this.vaultOpen = false;
    for (const p of this.players.values()) p.claimed.clear();
    for (const [id, a] of this.areas) {
      if (id.startsWith("crypt:")) {
        const repo = id.slice(6);
        for (const [eid, e] of a.entities) if (e.kind === "lich") a.entities.delete(eid);
        this.syncCryptEnemies(repo);
        if (this.lich.repo === repo) this.placeLich(a);
      }
      if (id.startsWith("forest:")) this.syncForest(id.slice(7));
    }
  }

  /* ================= Time ================= */

  after(seconds: number, fn: () => void): void {
    this.timers.push({ at: this.time + seconds, fn });
  }

  tick(dt: number): void {
    this.time += dt;
    if (this.timers.length) {
      const due = this.timers.filter((t) => t.at <= this.time);
      this.timers = this.timers.filter((t) => t.at > this.time);
      for (const t of due) t.fn();
    }
    const occupied = new Set<string>();
    for (const p of this.players.values()) occupied.add(p.areaId);
    for (const areaId of occupied) this.tickArea(this.area(areaId), dt);
    for (const p of [...this.players.values()]) this.tickPlayer(p, dt);
    if (!this.world.isDemo) return;
    if (this.time >= this.nextReset) {
      this.nextReset = this.time + CONFIG.demoResetMs / 1000;
      this.resetEnemies();
      this.broadcastCounts();
      for (const p of this.players.values()) this.notify(p.id, { kind: "toast", text: "The Crypts stir: the demo world has reset.", icon: "ghost" });
    }
    if (this.time >= this.nextAmbient && this.players.size > 0) {
      this.nextAmbient = this.time + 40;
      this.ambient();
    }
  }

  private tickArea(a: AreaState, dt: number): void {
    const t = this.time;
    const grid = a.layout;
    for (const e of a.entities.values()) {
      if (e.kind === "npc") {
        if (e.seat) {
          e.pose = e.poseUntil && e.poseUntil > t ? e.pose : "sit";
          continue;
        }
        if (e.poseUntil && e.poseUntil > t) continue;
        if (!e.home) {
          e.pose = e.idlePose ?? "idle";
          continue;
        }
        if (!e.path || e.path.length === 0) {
          e.pose = "idle";
          if ((e.nextWander ?? 0) < t) {
            const ang = (Math.sin(t * 7.3 + e.x * 3.1) + 1) * Math.PI;
            const rr = e.home.r * (0.3 + ((Math.cos(t * 3.7 + e.y) + 1) / 2) * 0.7);
            e.path = findPath(grid, e.x, e.y, e.home.x + Math.cos(ang) * rr, e.home.y + Math.sin(ang) * rr).slice(0, 8);
            e.nextWander = t + 3 + ((Math.sin(t + e.x) + 1) / 2) * 5;
          }
          continue;
        }
        stepAlong(grid, e, dt, MOVE.speed * 0.45);
      } else if (e.kind === "player") {
        if (e.seat) e.pose = e.poseUntil && e.poseUntil > t ? e.pose : "sit";
        else if (e.poseUntil && e.poseUntil > t) continue;
        else {
          e.poseUntil = undefined;
          const p = this.players.get(e.id);
          if (p && t - p.lastMovedAt > 0.15 && e.pose !== "sit") e.pose = "idle";
        }
      } else if (e.kind === "creature") {
        const phase = hashString(e.id) % 1000;
        const ang = t * 0.35 + phase;
        const tx = e.home.x + Math.cos(ang) * 1.2;
        const ty = e.home.y + Math.sin(ang * 1.3) * 1.2;
        const r = moveCircle(grid, e.x, e.y, (tx - e.x) * dt * 1.2, (ty - e.y) * dt * 1.2, 0.25);
        e.flip = r.x < e.x;
        e.x = r.x;
        e.y = r.y;
      } else if (e.kind === "gremlin") {
        e.flip = Math.sin(t * 0.5 + (hashString(e.id) % 1000)) < 0;
      }
    }
    if (a.layout.kind === "tavern" && this.world.isDemo) this.tavernChatter(a, dt);
  }

  private tickPlayer(p: SimPlayer, dt: number): void {
    const a = this.area(p.areaId);
    const me = a.entities.get(p.id) as CharacterEntity | undefined;
    if (!me) return;
    p.familiar.update(dt);
    this.checkZones(p, me, a);
    if (this.players.get(p.id)?.areaId !== a.id) return;
    this.checkEncounters(p, me, a);
    this.checkSpikes(p, me, a, dt);
  }

  /* ================= Areas ================= */

  layout(areaId: string): AreaLayout {
    const hit = this.layouts.get(areaId);
    if (hit) return hit;
    const [kind, id] = areaId.split(":") as [string, string];
    let layout: AreaLayout;
    if (kind === "hall") {
      const g = this.guildOf(id);
      if (!g) throw new Error(`unknown guild ${id}`);
      const repos = g.repos.filter((r) => this.world.repos[r]);
      layout = generateHallLayout({ guildId: g.id, guildName: g.name, color: g.color, crypts: repos.map((r) => ({ repo: r, color: this.world.repos[r]!.color })) });
    } else if (kind === "crypt") {
      const repo = Object.hasOwn(this.world.repos, id) ? this.world.repos[id] : undefined;
      if (!repo) throw new Error(`unknown repo ${id}`);
      layout = generateCryptLayout({ repo: id, files: repo.files, at: repo.at });
      // The loot chest is an entity (it opens), not baked scenery.
      const chest = layout.props.find((p) => p.kind === "chest");
      if (chest) {
        this.chestSpots.set(areaId, { x: chest.i + 0.5, y: chest.j + 0.5 });
        layout.props.splice(layout.props.indexOf(chest), 1);
      }
    } else if (kind === "forest") {
      if (!this.guildOf(id)) throw new Error(`unknown guild ${id}`);
      layout = generateForestLayout(id);
    } else if (kind === "tavern") {
      if (id !== this.world.realmId) throw new Error(`unknown tavern ${id}`);
      layout = generateTavernLayout(id);
    } else throw new Error(`unknown area ${areaId}`);
    this.layouts.set(areaId, layout);
    return layout;
  }

  hasArea(areaId: string): boolean {
    try {
      this.layout(areaId);
      return true;
    } catch {
      return false;
    }
  }

  area(areaId: string): AreaState {
    let a = this.areas.get(areaId);
    if (a) return a;
    const layout = this.layout(areaId);
    a = { id: areaId, layout, entities: new Map(), chatterAt: 6, chatterIdx: 0 };
    if (layout.kind === "hall") {
      const solid = [...layout.solid];
      for (const p of layout.props) if (p.kind === "rope") solid[Math.floor(p.j) * layout.w + Math.floor(p.i)] = 1;
      a.visitorGrid = { w: layout.w, h: layout.h, solid };
    }
    this.areas.set(areaId, a);
    this.populate(a);
    return a;
  }

  areaIdFor(ref: AreaRef, guild: string): string {
    switch (ref.kind) {
      case "hall":
        return `hall:${ref.id === "home" ? guild : ref.id}`;
      case "crypt":
        return `crypt:${ref.id}`;
      case "forest":
        return `forest:${ref.id === "home" ? guild : ref.id}`;
      default:
        return this.tavernId;
    }
  }

  private appearanceOf(p: DemoPerson): Appearance {
    return { cls: p.cls, seed: p.name, hair: p.hair, hairStyle: p.hairStyle, skin: p.skin };
  }

  private npc(p: DemoPerson, x: number, y: number, extra: Partial<CharacterEntity> = {}): CharacterEntity {
    return { id: p.id, kind: "npc", x, y, name: p.name, cls: p.cls, appearance: this.appearanceOf(p), guild: p.guild, view: "front", flip: false, pose: "idle", vx: 0, vy: 0, ...extra };
  }

  private resident(id: string, x: number, y: number, cls: ClassName, preset: Appearance["preset"], idlePose: CharacterEntity["pose"], home?: CharacterEntity["home"]): CharacterEntity {
    return { id, kind: "npc", x, y, name: RESIDENTS[id]!, cls, appearance: { preset, cls, seed: id }, guild: "resident", view: "front", flip: false, pose: idlePose, idlePose, vx: 0, vy: 0, home };
  }

  private populate(a: AreaState): void {
    const layout = a.layout;
    const m = a.entities;
    const [kind, id] = a.id.split(":") as [string, string];
    if (kind === "tavern") {
      m.set("moss", this.resident("moss", 1.6, 4.5, "bard", "barkeep", "idle", { x: 1.5, y: 4.5, r: 2.6 }));
      m.set("hazel", this.resident("hazel", 9.4, 1.6, "warlock", "hazel", "cast"));
      if (!this.world.isDemo) return;
      const seatings: [string, string, number][] = [
        ["rowan", "table-1", 0],
        ["juno", "table-1", 1],
        ["sable", "table-1", 3],
        ["iris", "table-1", 4],
        ["kip", "table-1", 6],
        ["bram", "table-4", 0],
        ["ada", "table-4", 1],
        ["theo", "table-2", 1],
      ];
      for (const [pid, zone, seat] of seatings) {
        const z = layout.zones.find((zz) => zz.id === zone)!;
        const s = z.seats![seat]!;
        const e = this.npc(this.people.get(pid)!, s.x, s.y, { pose: "sit", seat: { zone, facing: s.facing } });
        applySeatFacing(e, s.facing);
        m.set(e.id, e);
        this.where.set(pid, a.id);
      }
      return;
    }
    if (kind === "hall") {
      const members = this.world.people.filter((p) => p.guild === id && !this.where.get(p.id));
      const spots: [number, number][] = [
        [layout.w / 2 + 3, 5.2],
        [5, 9],
        [layout.w / 2 - 3, 4],
      ];
      members.slice(0, 2).forEach((p, k) => {
        const [x, y] = spots[k]!;
        m.set(p.id, this.npc(p, x, y, { home: { x, y, r: 2.5 } }));
        this.where.set(p.id, a.id);
      });
      return;
    }
    if (kind === "crypt") {
      this.syncCryptEnemies(id);
      if (this.lich && this.lich.repo === id) this.placeLich(a);
      const spot = this.chestSpots.get(a.id);
      if (spot) {
        const c: ChestEntity = { id: `chest:${id}`, kind: "chest", x: spot.x, y: spot.y, opened: false };
        m.set(c.id, c);
      }
      return;
    }
    if (kind === "forest") {
      m.set("morwen", this.resident("morwen", 16.4, 14.5, "oracle", "morwen", "idle"));
      this.syncForest(id);
    }
  }

  private placeLich(a: AreaState): void {
    if (!this.lich) return;
    const vault = a.layout.zones.find((z) => z.kind === "vault")!;
    this.lich.x = vault.i + 1.5;
    this.lich.y = vault.j + 2.2;
    a.entities.set(this.lich.id, this.lich);
  }

  /** Rebuild Ghost, Gremlin, and Spike entities of a Crypt from realm state. */
  syncCryptEnemies(repo: string): void {
    const a = this.areas.get(`crypt:${repo}`);
    if (!a) return;
    const layout = a.layout;
    const m = a.entities;
    const taken = new Set<string>();
    for (const [eid, e] of m) if (e.kind === "ghost" || e.kind === "gremlin" || e.kind === "spike") m.delete(eid);
    for (const g of this.ghosts.values()) {
      if (g.repo !== repo) continue;
      const room = findRoomForFile(layout.rooms, g.testFile)!;
      const pos = roomSlot(layout, room.id, g.testId, taken);
      g.room = room.id;
      g.x = pos.x;
      g.y = pos.y;
      m.set(g.id, g);
    }
    for (const is of this.issues.values()) {
      if (is.repo !== repo) continue;
      const room = layout.rooms.find((r) => r.id === is.room) ?? layout.rooms[0]!;
      const pos = roomSlot(layout, room.id, `issue:${is.number}`, taken);
      const e: GremlinEntity = { id: `gremlin:${repo}#${is.number}`, kind: "gremlin", x: pos.x, y: pos.y, repo, number: is.number, title: is.title, labels: is.labels, room: room.id, claimant: is.claimant, flip: is.number % 2 === 0 };
      m.set(e.id, e);
    }
    for (const [file, errors] of [...(this.spikes.get(repo) ?? new Map<string, number>())].sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))) {
      const room = findRoomForFile(layout.rooms, file) ?? layout.rooms[0]!;
      for (let k = 0; k < Math.min(3, errors); k++) {
        const pos = roomSlot(layout, room.id, `spike:${file}:${k}`, taken);
        const e: SpikeEntity = { id: `spike:${repo}:${file}:${k}`, kind: "spike", x: pos.x, y: pos.y, repo, file, errors, room: room.id };
        m.set(e.id, e);
      }
    }
  }

  /* ================= Players ================= */

  join(input: { id: string; name: string; guild: string; guilds?: string[]; readable?: string[]; isGuest: boolean; appearance?: Appearance; cls?: ClassName }): SimPlayer {
    const existing = this.players.get(input.id);
    if (existing) return existing;
    const guilds = input.guilds ?? (input.guild ? [input.guild] : []);
    const readable = new Set(input.readable ?? guilds.flatMap((g) => this.guildOf(g)?.repos ?? []));
    const cls = input.cls ?? "ghost-hunter";
    const p: SimPlayer = {
      id: input.id,
      name: input.name,
      guild: input.guild,
      guilds,
      readable,
      cls,
      appearance: input.appearance ?? { cls, seed: input.id },
      isGuest: input.isGuest,
      areaId: "",
      visitor: false,
      hp: CONFIG.playerMaxHp,
      xp: CONFIG.startingXp,
      claimed: new Set(),
      lastSeq: 0,
      fence: 0,
      lastInputAt: this.time,
      lastMovedAt: 0,
      spikeTick: 0,
      enteredAt: 0,
      encounters: true,
      encounterSeen: new Map(),
      channel: "",
      admitted: new Set(),
      familiar: null as unknown as FamiliarBrain,
    };
    p.familiar = new FamiliarBrain(this, p);
    this.players.set(p.id, p);
    const g = this.guildOf(p.guild);
    // Home is the primary Guild's Hall, or the Tavern for someone in no Guild (Requirement 1.6).
    if (g) this.place(p, `hall:${p.guild}`, "from:waystone", false);
    else this.place(p, this.tavernId, "from:door", false);
    const body = this.world.isDemo
      ? `Welcome to ${this.world.name}. You are a guest in the ${g?.name ?? p.guild} Guild.`
      : g
        ? `Welcome to ${this.world.name}, ${p.name}. This is the ${g.name} Guild Hall.`
        : `Welcome to ${this.world.name}, ${p.name}. You aren't in a GitHub team here yet, so the Tavern is home.`;
    this.notify(p.id, { kind: "chat", channel: "system", from: "RepoRealm", body, tone: "system" });
    return p;
  }

  leave(id: string): void {
    const p = this.players.get(id);
    if (!p) return;
    p.familiar.cancel();
    const a = this.areas.get(p.areaId);
    a?.entities.delete(p.id);
    a?.entities.delete(p.familiar.id);
    this.players.delete(id);
  }

  facts(p: SimPlayer): AccessFacts {
    const foyer: Record<string, "open" | "knock" | "hidden"> = {};
    // A secret GitHub team stays hidden whatever its Foyer_Setting (Requirement 2.5).
    for (const x of this.world.guilds) foyer[x.id] = x.secret ? "hidden" : x.foyer;
    return { isGuest: p.isGuest, realmIsDemo: this.world.isDemo, realmMember: true, guildsOf: new Set(p.guilds), readableRepos: p.readable, foyer, admittedByKnock: p.admitted };
  }

  /** Move a Player into an Area at an arrival point. */
  private place(p: SimPlayer, areaId: string, arrival: string, visitor: boolean, at?: { x: number; y: number }): void {
    const old = this.areas.get(p.areaId);
    if (old) {
      old.entities.delete(p.id);
      old.entities.delete(p.familiar.id);
    }
    const a = this.area(areaId);
    const spot = at ?? a.layout.arrivals[arrival] ?? a.layout.spawn;
    const me: CharacterEntity = { id: p.id, kind: "player", x: spot.x, y: spot.y, name: p.name, cls: p.cls, appearance: p.appearance, guild: p.guild, view: "front", flip: false, pose: "idle", vx: 0, vy: 0 };
    a.entities.set(p.id, me);
    p.areaId = areaId;
    p.visitor = visitor;
    p.fence++;
    p.enteredAt = this.time;
    p.lastMovedAt = 0;
    if (p.encounterWith) {
      p.encounterWith = undefined;
      this.notify(p.id, { kind: "encounter", encounter: null });
    }
    const [kind, id] = areaId.split(":") as [string, string];
    p.channel = kind === "crypt" ? `#${id}` : kind === "hall" ? `#${id}-hall` : kind === "tavern" ? "#tavern" : `#${id}-forest`;
    // Real Realms get Familiars from the Familiar_Bridge (Layer 4), not the demo brain.
    if (this.world.isDemo) p.familiar.onArea(a, spot);
    if (kind === "forest") this.syncForest(id);
    this.where.set(p.id, areaId);
    this.outbox.push({ to: "transfer", id: p.id });
    this.areaFx(areaId, "teleport", spot.x, spot.y);
  }

  /** Travel through a door or the Waystone, checked against the access rules. */
  travel(p: SimPlayer, ref: AreaRef, opts: { visitor?: boolean; arrival?: string } = {}): boolean {
    const target: AccessTarget = { ...ref, id: ref.id === "home" ? (ref.kind === "tavern" ? "realm" : p.guild) : ref.id, foyer: opts.visitor };
    const member = p.guilds.includes(target.id);
    if (ref.kind === "hall" && !member && !opts.visitor) target.foyer = true;
    const facts = this.facts(p);
    if (ref.kind === "hall" && !member && facts.foyer[target.id] === "knock" && !p.admitted.has(target.id)) {
      this.knock(p, target.id);
      return false;
    }
    if (!canEnter(facts, target)) {
      const why =
        ref.kind === "crypt"
          ? `You can't enter ${ref.id}: GitHub doesn't give you access to it.`
          : ref.kind === "forest"
            ? "Only Guild members can enter this Guild's Haunted Forest."
            : "That Guild's Foyer is closed to visitors.";
      this.notify(p.id, { kind: "error", code: "no_access", message: why });
      this.notify(p.id, { kind: "toast", text: why, icon: "door" });
      return false;
    }
    const areaId = this.areaIdFor({ kind: ref.kind, id: target.id }, p.guild);
    if (!this.hasArea(areaId)) return false;
    const visiting = ref.kind === "hall" && !member;
    const arrival = opts.arrival ?? (visiting ? "from:foyer" : this.defaultArrival(p, ref.kind));
    this.place(p, areaId, arrival, visiting);
    return true;
  }

  private defaultArrival(p: SimPlayer, kind: AreaRef["kind"]): string {
    const [hereKind, hereId] = p.areaId.split(":") as [string, string];
    if (kind === "crypt") return "from:hall";
    if (kind === "forest") return "from:hall";
    if (kind === "tavern") return "from:door";
    if (hereKind === "tavern") return "from:tavern";
    if (hereKind === "forest") return "from:forest";
    if (hereKind === "crypt") return `from:crypt:${hereId}`;
    return "from:waystone";
  }

  /** Knock at a `knock` Foyer. In the Demo Realm a Guild member answers after a moment. */
  private knock(p: SimPlayer, guildId: string): void {
    const g = this.guildOf(guildId)!;
    if (!this.world.isDemo) {
      // Real knocks need a Guild member to answer (Requirement 13.3); that flow comes with the social layer.
      this.notify(p.id, { kind: "toast", text: `The ${g.name} Guild only admits visitors who knock, and nobody can answer yet.`, icon: "door" });
      return;
    }
    const answerer = this.world.people.find((x) => x.guild === guildId && x.guildmaster) ?? this.world.people.find((x) => x.guild === guildId);
    this.notify(p.id, { kind: "toast", text: `You knock on the ${g.name} Guild's door…`, icon: "door" });
    this.after(2.2, () => {
      if (!this.players.has(p.id)) return;
      p.admitted.add(guildId);
      this.notify(p.id, { kind: "toast", text: `${answerer?.name ?? "A member"} answered your knock. Welcome to the ${g.name} Foyer!`, icon: "door" });
      this.travel(p, { kind: "hall", id: guildId }, { visitor: true });
    });
  }

  private gridFor(p: SimPlayer, a: AreaState): WalkGrid {
    return p.visitor && a.visitorGrid ? a.visitorGrid : a.layout;
  }

  /**
   * Apply a Client's reported position: move there through the shared mover, clamped to
   * the walking speed, so the host stays authoritative while the Client feels instant.
   */
  input(id: string, msg: InputMsg): void {
    const p = this.players.get(id);
    if (!p || msg.seq <= p.lastSeq) return;
    p.lastSeq = msg.seq;
    if (msg.fence !== p.fence) return;
    const a = this.area(p.areaId);
    const me = a.entities.get(p.id) as CharacterEntity | undefined;
    if (!me || me.seat) return;
    const elapsed = Math.min(0.25, Math.max(0, this.time - p.lastInputAt));
    p.lastInputAt = this.time;
    let dx = msg.x - me.x;
    let dy = msg.y - me.y;
    const d = Math.hypot(dx, dy);
    const max = CONFIG.speed * elapsed * 1.25 + CONFIG.moveSlack;
    if (d > max) {
      dx = (dx / d) * max;
      dy = (dy / d) * max;
    }
    if (d < 0.001) return;
    const r = moveCircle(this.gridFor(p, a), me.x, me.y, dx, dy, CONFIG.radius);
    faceVelocity(me, r.x - me.x, r.y - me.y);
    me.x = r.x;
    me.y = r.y;
    p.lastMovedAt = this.time;
    if (!(me.poseUntil && me.poseUntil > this.time)) me.pose = "walk";
  }

  private checkZones(p: SimPlayer, me: CharacterEntity, a: AreaState): void {
    if (this.time - p.enteredAt < 0.4) return;
    for (const z of a.layout.zones) {
      if (!z.target) continue;
      if (me.x < z.i || me.x > z.i + z.w || me.y < z.j || me.y > z.j + z.d) continue;
      const alongJ = z.d >= z.w;
      const near = alongJ ? me.x - z.i < 0.42 : me.y - z.j < 0.42;
      if (!near) continue;
      this.followZone(p, z);
      return;
    }
  }

  private followZone(p: SimPlayer, z: Zone): void {
    const ref = z.target!;
    const [kind] = p.areaId.split(":") as [string, string];
    if (ref.kind === "crypt" && p.visitor) {
      // Bounce the visitor back so they don't keep hitting the Portal.
      this.travelDenied(p, `You can't enter ${ref.id}: GitHub doesn't give you access to it.`);
      return;
    }
    if (ref.kind === "hall") {
      if (p.visitor) {
        this.travel(p, { kind: "hall", id: "home" }, { arrival: "from:waystone" });
        return;
      }
      this.travel(p, { kind: "hall", id: "home" });
      return;
    }
    if (ref.kind === "forest" && kind === "hall" && p.visitor) {
      this.travelDenied(p, "Only Guild members can enter this Guild's Haunted Forest.");
      return;
    }
    this.travel(p, ref.kind === "forest" ? { kind: "forest", id: "home" } : ref);
  }

  private travelDenied(p: SimPlayer, why: string): void {
    const a = this.area(p.areaId);
    const me = a.entities.get(p.id) as CharacterEntity;
    const back = nearestFree(this.gridFor(p, a), me.x + 1.2, me.y + 1.2);
    me.x = back.x;
    me.y = back.y;
    this.snap(p, me);
    this.notify(p.id, { kind: "toast", text: why, icon: "door" });
  }

  /** Tell the Client the host moved its character, and fence off older position reports. */
  private snap(p: SimPlayer, me: CharacterEntity): void {
    p.fence++;
    this.notify(p.id, { kind: "snap", x: me.x, y: me.y, fence: p.fence });
  }

  /** Teleport within the current Area. */
  blink(p: SimPlayer, x: number, y: number): void {
    const a = this.area(p.areaId);
    const me = a.entities.get(p.id) as CharacterEntity | undefined;
    if (!me) return;
    if (me.seat) this.standUp(p, me, a);
    this.areaFx(a.id, "teleport", me.x, me.y);
    const spot = nearestFree(this.gridFor(p, a), x, y);
    me.x = spot.x;
    me.y = spot.y;
    me.path = undefined;
    this.areaFx(a.id, "teleport", me.x, me.y);
    if (this.world.isDemo) p.familiar.blinkNear(me.x, me.y);
    this.snap(p, me);
  }

  /* ================= Social ================= */

  private checkEncounters(p: SimPlayer, me: CharacterEntity, a: AreaState): void {
    if (a.layout.kind !== "tavern" || !p.encounters) return;
    const t = this.time;
    if (p.encounterWith) {
      const other = a.entities.get(p.encounterWith);
      if (!other || Math.hypot(other.x - me.x, other.y - me.y) > CONFIG.encounterClearRange) {
        p.encounterWith = undefined;
        this.notify(p.id, { kind: "encounter", encounter: null });
      }
      return;
    }
    if (t - p.enteredAt < CONFIG.encounterEntryDelayMs / 1000) return;
    for (const e of a.entities.values()) {
      if ((e.kind !== "npc" && e.kind !== "player") || e.id === p.id || e.guild === "resident") continue;
      if (Math.hypot(e.x - me.x, e.y - me.y) > CONFIG.encounterRange) continue;
      if ((p.encounterSeen.get(e.id) ?? -1e9) > t - CONFIG.encounterCooldownMs / 1000) continue;
      if (e.kind === "player" && !this.players.get(e.id)?.encounters) continue;
      p.encounterSeen.set(e.id, t);
      p.encounterWith = e.id;
      const guild = this.guildOf(e.guild)?.name ?? e.guild;
      this.notify(p.id, { kind: "encounter", encounter: { personId: e.id, name: e.name, guild, cls: e.cls, appearance: e.appearance } });
      e.bubble = { kind: "dots", until: t + 3 };
      return;
    }
  }

  private tavernChatter(a: AreaState, dt: number): void {
    a.chatterAt -= dt;
    if (a.chatterAt > 0) return;
    a.chatterAt = 7 + (a.chatterIdx % 3) * 2;
    const line = TAVERN_CHATTER[a.chatterIdx++ % TAVERN_CHATTER.length]!;
    const e = a.entities.get(line.who);
    const person = this.people.get(line.who);
    if (!e || !person || e.kind !== "npc") return;
    e.bubble = { kind: line.bubble, until: this.time + 4 };
    this.areaNotify(a.id, { kind: "chat", channel: "#tavern", from: person.name, body: line.body, tone: "person" });
  }

  private checkSpikes(p: SimPlayer, me: CharacterEntity, a: AreaState, dt: number): void {
    if (a.layout.kind !== "crypt") return;
    p.spikeTick -= dt;
    let onSpike = false;
    for (const e of a.entities.values()) if (e.kind === "spike" && Math.abs(e.x - me.x) < 0.45 && Math.abs(e.y - me.y) < 0.45) onSpike = true;
    if (onSpike && p.spikeTick <= 0) {
      p.spikeTick = CONFIG.spikeTickMs / 1000;
      p.hp = Math.max(0, p.hp - CONFIG.spikeDamage);
      this.areaFx(a.id, "hit", me.x, me.y, `-${CONFIG.spikeDamage} HP`);
      if (p.hp === 0) {
        p.hp = CONFIG.playerMaxHp;
        this.notify(p.id, { kind: "toast", text: "You fell to the spike traps. Fix the lint errors to disarm them.", icon: "spike" });
        me.x = a.layout.spawn.x;
        me.y = a.layout.spawn.y;
        this.areaFx(a.id, "teleport", me.x, me.y);
        this.snap(p, me);
      }
      this.notify(p.id, { kind: "self", hp: p.hp });
    } else if (!onSpike && p.hp < CONFIG.playerMaxHp && p.spikeTick < -3) {
      p.hp = Math.min(CONFIG.playerMaxHp, p.hp + 5);
      p.spikeTick = -2.5;
      this.notify(p.id, { kind: "self", hp: p.hp });
    }
  }

  private standUp(p: SimPlayer, me: CharacterEntity, a: AreaState): void {
    me.seat = undefined;
    me.pose = "idle";
    const spot = nearestFree(this.gridFor(p, a), me.x, me.y + 1);
    me.x = spot.x;
    me.y = spot.y;
    this.snap(p, me);
    p.channel = a.layout.kind === "tavern" ? "#tavern" : p.channel;
    this.notify(p.id, { kind: "channel", channel: p.channel });
  }

  private sit(p: SimPlayer, me: CharacterEntity, a: AreaState, zoneId: string): void {
    const zone = a.layout.zones.find((z) => z.id === zoneId && z.kind === "table");
    if (!zone) return;
    if (Math.hypot(me.x - (zone.i + zone.w / 2), me.y - (zone.j + zone.d / 2)) > Math.max(zone.w, zone.d) + 1.5) return;
    const taken = new Set<string>();
    for (const e of a.entities.values()) if ((e.kind === "npc" || e.kind === "player") && e.seat?.zone === zone.id) taken.add(`${Math.floor(e.x)},${Math.floor(e.y)}`);
    const seat = zone.seats?.find((s) => !taken.has(`${Math.floor(s.x)},${Math.floor(s.y)}`));
    if (!seat) {
      this.notify(p.id, { kind: "toast", text: "This Table is full.", icon: "chat" });
      return;
    }
    me.path = undefined;
    me.x = seat.x;
    me.y = seat.y;
    me.seat = { zone: zone.id, facing: seat.facing };
    me.pose = "sit";
    applySeatFacing(me, seat.facing);
    p.channel = `#${zone.id}`;
    this.snap(p, me);
    this.notify(p.id, { kind: "channel", channel: p.channel });
    this.notify(p.id, { kind: "chat", channel: p.channel, from: "RepoRealm", body: `You sit at ${zone.label}. Topic: ${zone.topic ?? "open"}. Voice joins at full volume for everyone at this Table.`, tone: "system" });
  }

  private emote(p: SimPlayer, me: CharacterEntity, a: AreaState, kind: "wave" | "cheer" | "dance" | "highfive"): void {
    const t = this.time;
    if (me.seat && kind !== "wave") this.standUp(p, me, a);
    me.pose = kind === "wave" ? "wave" : "cheer";
    me.poseUntil = t + 1.6;
    me.bubble = { kind: kind === "dance" ? "note" : "heart", until: t + 1.6 };
    if (kind === "highfive") {
      const near = [...a.entities.values()].find((e) => (e.kind === "npc" || e.kind === "player") && e.id !== p.id && e.guild !== "resident" && Math.hypot(e.x - me.x, e.y - me.y) < CONFIG.highFiveRange);
      if (near) this.highFive(p, me, a, near.id);
      else this.notify(p.id, { kind: "toast", text: "Stand next to someone to high-five.", icon: "chat" });
    }
  }

  private highFive(p: SimPlayer, me: CharacterEntity, a: AreaState, otherId: string): void {
    const other = a.entities.get(otherId);
    if (!other || (other.kind !== "npc" && other.kind !== "player") || other.guild === "resident") return;
    if (Math.hypot(other.x - me.x, other.y - me.y) > CONFIG.highFiveRange + 1) {
      this.notify(p.id, { kind: "toast", text: `Get closer to ${other.name} to high-five.`, icon: "chat" });
      return;
    }
    const t = this.time;
    for (const c of [me, other]) {
      c.pose = "cheer";
      c.poseUntil = t + 1.4;
      c.bubble = { kind: "heart", until: t + 2 };
    }
    faceVelocity(me, other.x - me.x, other.y - me.y);
    if (!other.seat) faceVelocity(other, me.x - other.x, me.y - other.y);
    this.areaFx(a.id, "highfive", (me.x + other.x) / 2, (me.y + other.y) / 2, "High five!");
    this.notify(p.id, { kind: "toast", text: `You high-fived ${other.name}!`, icon: "star" });
    if (other.kind === "player") this.notify(other.id, { kind: "toast", text: `${me.name} high-fived you!`, icon: "star" });
  }

  /* ================= Enemies ================= */

  private addGhostState(g: DemoGhost, claimant?: string): GhostEntity {
    const e: GhostEntity = { id: `ghost:${g.repo}:${g.testId}`, kind: "ghost", x: 0, y: 0, repo: g.repo, testId: g.testId, testFile: g.testFile, message: g.message, room: "", claimant };
    this.ghosts.set(e.id, e);
    return e;
  }

  private readers(repo: string): SimPlayer[] {
    return [...this.players.values()].filter((p) => p.readable.has(repo));
  }

  /**
   * The Demo_Realm's Test_Runs: scripted results go through the same Ghost reducer a real
   * Realm's Server uses. A scripted run lists only the tests it changes, so the other
   * failing tests of each file it touches are carried over as still failing.
   */
  ingestTestRun(run: { repo: string; testFiles: string[]; results: { testId: string; testFile: string; status: "pass" | "fail"; message?: string }[] }, by?: string): void {
    const n = ++this.runCounter;
    const state = this.demoGhosts.get(run.repo) ?? EMPTY_GHOSTS;
    const named = new Set(run.results.map((x) => x.testId));
    const files = new Set([...run.testFiles, ...run.results.map((x) => x.testFile)]);
    const carried = Object.values(state.ghosts)
      .filter((g) => files.has(g.testFile) && !named.has(g.testId))
      .map((g) => ({ testId: g.testId, testFile: g.testFile, status: "fail" as const, failureMessage: g.message }));
    const res = applyTestRun(state, {
      runId: `demo-${String(n).padStart(8, "0")}`,
      runAt: n,
      testFiles: [...files],
      results: [...run.results.map((x) => ({ testId: x.testId, testFile: x.testFile, status: x.status, failureMessage: x.message })), ...carried],
    });
    this.demoGhosts.set(run.repo, res.state);
    this.setRepoGhosts(run.repo, Object.values(res.state.ghosts), res.changes, by);
  }

  /**
   * Host command: a repository's Ghosts are now exactly `recs`, as the Ghost reducer left
   * them. Plays the rise and banish effects for `changes` and updates Claims.
   */
  setRepoGhosts(repo: string, recs: GhostRec[], changes?: Pick<GhostChanges, "risen" | "banished">, by?: string): void {
    const areaId = `crypt:${repo}`;
    const keep = new Set<string>();
    for (const r of recs) {
      const id = `ghost:${repo}:${r.testId}`;
      keep.add(id);
      const e = this.ghosts.get(id);
      if (e) {
        e.message = r.message;
        e.claimant = r.claimantId;
      } else this.ghosts.set(id, { id, kind: "ghost", x: 0, y: 0, repo, testId: r.testId, testFile: r.testFile, message: r.message, room: "", claimant: r.claimantId });
    }
    const gone = new Map<string, GhostEntity>();
    for (const [id, g] of this.ghosts) if (g.repo === repo && !keep.has(id)) gone.set(id, g);
    for (const id of gone.keys()) {
      this.ghosts.delete(id);
      this.areas.get(areaId)?.entities.delete(id);
    }
    this.syncCryptEnemies(repo);

    // Claims: each Player's claimed set follows the records.
    for (const p of this.players.values()) {
      let dirty = false;
      for (const id of [...p.claimed]) {
        if (!id.startsWith(`ghost:${repo}:`)) continue;
        if (this.ghosts.get(id)?.claimant !== p.id) {
          p.claimed.delete(id);
          dirty = true;
        }
      }
      for (const g of this.ghosts.values())
        if (g.repo === repo && g.claimant === p.id && !p.claimed.has(g.id)) {
          p.claimed.add(g.id);
          dirty = true;
        }
      if (dirty) this.notify(p.id, { kind: "self", claimed: [...p.claimed] });
    }

    const readers = this.readers(repo);
    for (const r of changes?.risen ?? []) {
      const g = this.ghosts.get(`ghost:${repo}:${r.testId}`);
      if (!g) continue;
      for (const p of readers) {
        this.notify(p.id, { kind: "toast", text: `A Ghost rose in ${g.room || "the Lobby"}`, icon: "ghost" });
        this.notify(p.id, { kind: "chat", channel: "system", from: "Test run", body: `${shortTest(g.testId)} is failing.`, tone: "system" });
      }
      this.areaFx(areaId, "teleport", g.x, g.y);
    }
    for (const r of changes?.banished ?? []) {
      const g = gone.get(`ghost:${repo}:${r.testId}`);
      for (const p of readers) this.notify(p.id, { kind: "toast", text: `Ghost banished: ${r.testId.split(" > ").slice(-1)[0]}`, icon: "ghost" });
      if (g) this.areaFx(areaId, "banish", g.x, g.y, by === "Kiro" ? "Banished by Kiro!" : "Banished!");
      const claimant = r.claimantId ? this.players.get(r.claimantId) : undefined;
      if (claimant) this.award(claimant, CONFIG.XP_GHOST, "Ghost banished");
    }
    this.syncForestAll();
    this.broadcastCounts();
  }

  /** Host command: a repository's lint error counts per file (Spike_Traps). */
  setRepoSpikes(repo: string, files: { filePath: string; errorCount: number }[]): void {
    const m = new Map<string, number>();
    for (const f of files) if (f.errorCount > 0) m.set(f.filePath, f.errorCount);
    this.spikes.set(repo, m);
    this.syncCryptEnemies(repo);
    this.broadcastCounts();
  }

  /** Feedback for a Claim the host decided (fx, toast). */
  claimFeedback(playerId: string, entityId: string, ok: boolean, released = false): void {
    const p = this.players.get(playerId);
    if (!p) return;
    const e = this.areas.get(p.areaId)?.entities.get(entityId);
    if (released) return;
    if (!ok) {
      this.notify(p.id, { kind: "toast", text: "Someone else already claimed this.", icon: "flag" });
      return;
    }
    if (e) this.areaFx(p.areaId, "claim", e.x, e.y, "Claimed");
    this.notify(p.id, { kind: "toast", text: "Ghost claimed. Fix the test and save to banish it.", icon: "flag" });
  }

  /** Demo_Realm Claims, through the same reducer as persistent Realms. */
  private demoClaim(p: SimPlayer, g: GhostEntity, release: boolean): boolean {
    const st = this.demoGhosts.get(g.repo) ?? EMPTY_GHOSTS;
    if (release) {
      const r = releaseGhost(st, g.testId, p.id);
      if (!r.released) return false;
      this.demoGhosts.set(g.repo, r.state);
      this.setRepoGhosts(g.repo, Object.values(r.state.ghosts));
      return true;
    }
    const r = claimGhost(st, g.testId, p.id, Math.round(this.time * 1000));
    if (!r.ok) return false;
    this.demoGhosts.set(g.repo, r.state);
    this.setRepoGhosts(g.repo, Object.values(r.state.ghosts));
    return true;
  }

  /* ================= World changes (persistent Realms) ================= */

  /**
   * Host command: the Realm changed on GitHub (teams, repositories, a new default-branch
   * tree). Areas whose inputs changed are rebuilt; Players inside them stay where they can
   * and are moved home when they lost access (Requirements 2.8, 4.7).
   */
  setWorld(def: WorldDef): void {
    const old = this.world;
    this.world = def;
    this.people.clear();
    for (const p of def.people) this.people.set(p.id, p);
    const hallKey = (g: WorldGuild | undefined, w: WorldDef) => (g ? JSON.stringify([g.name, g.color, g.repos.filter((r) => w.repos[r]).map((r) => [r, w.repos[r]!.color])]) : "");
    const repoKey = (r: WorldRepo | undefined) => (r ? JSON.stringify([r.at, r.files]) : "");
    const changed: string[] = [];
    for (const id of new Set([...this.layouts.keys(), ...this.areas.keys()])) {
      const [kind, key] = id.split(":") as [string, string];
      const stale =
        kind === "hall"
          ? hallKey(old.guilds.find((g) => g.id === key), old) !== hallKey(this.guildOf(key), def)
          : kind === "crypt"
            ? repoKey(old.repos[key]) !== repoKey(Object.hasOwn(def.repos, key) ? def.repos[key] : undefined)
            : kind === "forest"
              ? !this.guildOf(key)
              : false;
      if (stale) changed.push(id);
    }
    for (const id of changed) {
      const before = this.areas.get(id);
      const residents = [...this.players.values()].filter((p) => p.areaId === id);
      const where = new Map(residents.map((p) => [p.id, before?.entities.get(p.id)] as const));
      this.layouts.delete(id);
      this.areas.delete(id);
      for (const p of residents) {
        if (!this.hasArea(id)) {
          this.sendHome(p, "That place is gone from GitHub, so you're back home.");
          continue;
        }
        const me = where.get(p.id);
        const a = this.area(id);
        const free = me && !a.layout.solid[Math.floor(me.y) * a.layout.w + Math.floor(me.x)] && (a.layout.kind !== "crypt" || a.layout.rooms.some((rm) => me.x >= rm.i && me.x < rm.i + rm.w && me.y >= rm.j && me.y < rm.j + rm.d));
        this.place(p, id, a.layout.kind === "crypt" ? "from:hall" : "from:waystone", p.visitor, free ? { x: me.x, y: me.y } : undefined);
        if (a.layout.kind === "crypt" && !free) this.notify(p.id, { kind: "toast", text: "The Crypt shifted with the latest push. You're back in the Lobby.", icon: "door" });
      }
    }
    for (const p of this.players.values()) this.recheckAccess(p);
    this.broadcastCounts();
  }

  /** Host command: a Player's Guilds or repository access changed on GitHub. */
  setAccess(playerId: string, access: { guilds: string[]; readable: string[]; guild?: string }): void {
    const p = this.players.get(playerId);
    if (!p) return;
    p.guilds = [...access.guilds];
    p.readable = new Set(access.readable);
    if (access.guild !== undefined) p.guild = access.guild;
    else if (!p.guilds.includes(p.guild)) p.guild = p.guilds[0] ?? "";
    this.recheckAccess(p);
    this.notify(p.id, { kind: "counts", counts: this.guildCounts(p.guild) });
  }

  /** Move a Player home if they may no longer be where they are. */
  private recheckAccess(p: SimPlayer): void {
    const [kind, id] = p.areaId.split(":") as [AreaRef["kind"], string];
    const target: AccessTarget = { kind, id, foyer: kind === "hall" && p.visitor };
    if (kind === "tavern" || canEnter(this.facts(p), target)) return;
    this.sendHome(p, kind === "crypt" ? `GitHub no longer gives you access to ${id}, so you're back home.` : "Your access changed on GitHub, so you're back home.");
  }

  private sendHome(p: SimPlayer, why: string): void {
    if (this.guildOf(p.guild)) this.place(p, `hall:${p.guild}`, "from:waystone", false);
    else this.place(p, this.tavernId, "from:door", false);
    this.notify(p.id, { kind: "toast", text: why, icon: "door" });
  }

  /** Apply a pull request's Test_Run to the Merge Lich. HP is the failing count; never negative. */
  ingestPrRun(failing: string[], by?: string): void {
    const lich = this.lich;
    if (!lich) return;
    const passedNow = lich.failing.filter((t) => !failing.includes(t)).length;
    lich.failing = [...failing];
    lich.hp = Math.max(0, failing.length);
    lich.maxHp = Math.max(lich.maxHp, lich.hp);
    const readers = this.readers(lich.repo);
    if (passedNow > 0) {
      this.areaFx(LICH_AREA, "hit", lich.x, lich.y, `-${passedNow}`);
      for (const p of readers) this.notify(p.id, { kind: "toast", text: `The Merge Lich takes ${passedNow} damage (${lich.hp}/${lich.maxHp} HP)`, icon: "lich" });
      const author = by ? this.players.get(by) : undefined;
      if (author) this.award(author, CONFIG.XP_PER_DAMAGE * passedNow, `${passedNow} damage to the Merge Lich`);
    }
    if (lich.hp === 0) {
      this.areas.get(LICH_AREA)?.entities.delete(lich.id);
      this.vaultOpen = true;
      const a = this.areas.get(LICH_AREA);
      const vault = a?.layout.zones.find((z) => z.kind === "vault");
      if (vault) this.areaFx(LICH_AREA, "vault", vault.i + 1.5, vault.j + 0.5, "The Vault opens!");
      for (const p of readers) {
        this.notify(p.id, { kind: "toast", text: `PR #${lich.pr} is green. The Merge Lich falls and the Vault opens!`, icon: "star" });
        this.notify(p.id, { kind: "toast", text: "Trophy: Lich Slayer added to the Frontend trophy wall", icon: "star" });
      }
      this.lich = null;
    }
    this.broadcastCounts();
  }

  summonLich(): LichEntity {
    const pr = PRS[0]!;
    const number = this.lich ? this.lich.pr : pr.number + 3;
    const failing = [...pr.failing, "src/routes/checkout.test.tsx > checkout > keeps the cart after midnight", "tests/haunted-checkout.spec.ts > haunted checkout > pays in silver"];
    const a = this.area(LICH_AREA);
    if (this.lich) a.entities.delete(this.lich.id);
    this.lich = { id: `lich:${pr.repo}#${number}`, kind: "lich", x: 0, y: 0, repo: pr.repo, pr: number, title: number === pr.number ? pr.title : "Midnight checkout v2", hp: failing.length, maxHp: failing.length, failing };
    this.placeLich(a);
    this.vaultOpen = false;
    for (const p of this.readers(pr.repo)) this.notify(p.id, { kind: "toast", text: `PR #${this.lich.pr} has ${this.lich.hp} failing tests. The Merge Lich seals the Vault.`, icon: "lich" });
    this.areaFx(LICH_AREA, "teleport", this.lich.x, this.lich.y);
    this.broadcastCounts();
    return this.lich;
  }

  private award(p: SimPlayer, amount: number, reason: string): void {
    // Real Realms award XP through the ledger (task 22), never from the simulation.
    if (!this.world.isDemo) return;
    p.xp += amount;
    this.notify(p.id, { kind: "self", xp: p.xp });
    this.notify(p.id, { kind: "toast", text: `+${amount} XP · ${reason}`, icon: "xp" });
  }

  claim(p: SimPlayer, id: string): boolean {
    const a = this.area(p.areaId);
    const e = a.entities.get(id);
    if (!e) return false;
    if (this.persistent && e.kind === "ghost") {
      this.outbox.push({ to: "host", event: { kind: "claim", playerId: p.id, repo: e.repo, testId: e.testId } });
      return true;
    }
    let ok = false;
    if (e.kind === "ghost") {
      ok = this.demoClaim(p, e, false);
    } else if (e.kind === "gremlin") {
      const is = this.issues.get(`${e.repo}#${e.number}`);
      ok = !!is && (!is.claimant || is.claimant === p.id);
      if (ok && is) {
        is.claimant = p.id;
        e.claimant = p.id;
      }
    }
    if (!ok) {
      this.notify(p.id, { kind: "toast", text: "Someone else already claimed this.", icon: "flag" });
      return false;
    }
    p.claimed.add(id);
    this.areaFx(a.id, "claim", e.x, e.y, "Claimed");
    this.notify(p.id, { kind: "self", claimed: [...p.claimed] });
    this.notify(p.id, { kind: "toast", text: e.kind === "ghost" ? "Ghost claimed. Fix the test and save to banish it." : "Gremlin claimed. Close the issue on GitHub to defeat it.", icon: "flag" });
    this.syncForestAll();
    return true;
  }

  release(p: SimPlayer, id: string): void {
    const e = this.area(p.areaId).entities.get(id);
    if (this.persistent && e?.kind === "ghost") {
      this.outbox.push({ to: "host", event: { kind: "release", playerId: p.id, repo: e.repo, testId: e.testId } });
      return;
    }
    if (e?.kind === "ghost") this.demoClaim(p, e, true);
    if (e?.kind === "gremlin" && e.claimant === p.id) {
      e.claimant = undefined;
      const is = this.issues.get(`${e.repo}#${e.number}`);
      if (is) is.claimant = undefined;
    }
    p.claimed.delete(id);
    this.notify(p.id, { kind: "self", claimed: [...p.claimed] });
    this.syncForestAll();
  }

  /** Background life for the Demo Realm, through the same paths as real events. */
  private ambient(): void {
    const k = this.ambientIdx++ % 3;
    const webGhosts = [...this.ghosts.values()].filter((g) => g.repo === "hollowmere-web").length;
    if (k === 0 && webGhosts < 2) {
      // Keep at least a couple of Ghosts haunting the web Crypt.
      const g = GHOSTS[(this.ambientIdx >> 1) % GHOSTS.length]!;
      this.ingestTestRun({ repo: g.repo, testFiles: [g.testFile], results: [{ testId: g.testId, testFile: g.testFile, status: "fail", message: g.message }] });
    } else if (k === 1 && !this.lich && this.time > 60) {
      this.summonLich();
    } else if (k === 2) {
      const api = GHOSTS.find((g) => g.repo === "hollowmere-api")!;
      const present = this.ghosts.has(`ghost:${api.repo}:${api.testId}`);
      this.ingestTestRun({ repo: api.repo, testFiles: [api.testFile], results: [{ testId: api.testId, testFile: api.testFile, status: present ? "pass" : "fail", message: api.message }] });
    }
  }

  /* ================= Haunted Forest ================= */

  /** The Guild's open work that the viewer can read (`readable` defaults to the Guild's own repositories). */
  openPool(guildId: string, readable?: ReadonlySet<string>): PoolItem[] {
    const g = this.guildOf(guildId);
    const repos = new Set(g?.repos ?? []);
    readable ??= repos;
    const out: PoolItem[] = [];
    for (const is of this.issues.values()) {
      if (!repos.has(is.repo) || !readable.has(is.repo) || is.claimant) continue;
      if (!is.labels.some((l) => (CONFIG.openLabels as readonly string[]).includes(l))) continue;
      out.push({ itemKey: `issue:${is.repo}#${is.number}`, title: `#${is.number} ${is.title}`, repo: is.repo, size: sizeOf(is.labels), source: "issue", ref: `${is.number}`, labels: is.labels });
    }
    for (const gh of this.ghosts.values()) {
      if (!repos.has(gh.repo) || !readable.has(gh.repo) || gh.claimant) continue;
      out.push({ itemKey: `ghost:${gh.repo}:${gh.testId}`, title: `Ghost: ${shortTest(gh.testId)}`, repo: gh.repo, size: "S", source: "ghost", ref: gh.testId, labels: [] });
    }
    return out.sort((a, b) => a.itemKey.localeCompare(b.itemKey));
  }

  syncForest(guildId: string): void {
    const a = this.areas.get(`forest:${guildId}`);
    if (!a) return;
    for (const [id, e] of a.entities) if (e.kind === "creature") a.entities.delete(id);
    const pool = this.openPool(guildId);
    const spots = forestSpawnPoints(a.layout, guildId, pool.length);
    pool.forEach((item, k) => {
      const s = spots[k];
      if (!s) return;
      const c: CreatureEntity = { id: `creature:${item.itemKey}`, kind: "creature", x: s.x, y: s.y, size: item.size, itemKey: item.itemKey, title: item.title, repo: item.repo, source: item.source, ref: item.ref, flip: k % 2 === 0, home: { ...s } };
      a.entities.set(c.id, c);
    });
  }

  private syncForestAll(): void {
    for (const id of this.areas.keys()) if (id.startsWith("forest:")) this.syncForest(id.slice(7));
  }

  claimPoolItem(p: SimPlayer, itemKey: string): boolean {
    if (itemKey.startsWith("issue:")) {
      const is = this.issues.get(itemKey.slice(6));
      if (!is || is.claimant) return false;
      is.claimant = p.id;
      p.claimed.add(`gremlin:${itemKey.slice(6)}`);
    } else {
      const gh = this.ghosts.get(itemKey);
      if (!gh || gh.claimant) return false;
      if (this.persistent) {
        this.outbox.push({ to: "host", event: { kind: "claim", playerId: p.id, repo: gh.repo, testId: gh.testId } });
        return true;
      }
      if (!this.demoClaim(p, gh, false)) return false;
    }
    const creature = this.area(p.areaId).entities.get(`creature:${itemKey}`);
    if (creature) this.areaFx(p.areaId, "claim", creature.x, creature.y, "Quest claimed!");
    for (const [areaId, a] of this.areas) {
      if (!areaId.startsWith("crypt:")) continue;
      const gid = itemKey.startsWith("issue:") ? `gremlin:${itemKey.slice(6)}` : itemKey;
      const e = a.entities.get(gid);
      if (e && (e.kind === "ghost" || e.kind === "gremlin")) e.claimant = p.id;
    }
    this.syncForestAll();
    this.notify(p.id, { kind: "self", claimed: [...p.claimed] });
    return true;
  }

  /* ================= Actions and requests ================= */

  act(id: string, action: ClientAction): void {
    const p = this.players.get(id);
    if (!p) return;
    const a = this.area(p.areaId);
    const me = a.entities.get(p.id) as CharacterEntity | undefined;
    if (!me) return;
    switch (action.type) {
      case "travel":
        this.travel(p, action.to, { visitor: action.visitor });
        break;
      case "claim":
        this.claim(p, action.id);
        break;
      case "release":
        this.release(p, action.id);
        break;
      case "emote":
        this.emote(p, me, a, action.kind);
        break;
      case "highfive":
        this.highFive(p, me, a, action.id);
        break;
      case "sit":
        this.sit(p, me, a, action.zoneId);
        break;
      case "stand":
        if (me.seat) this.standUp(p, me, a);
        break;
      case "chat":
        me.bubble = { kind: "dots", until: this.time + 3 };
        this.areaNotify(a.id, { kind: "chat", channel: p.channel, from: p.name, body: action.body.trim().slice(0, CONFIG.chatMaxLen), tone: "person" });
        break;
      case "talk":
        this.talk(p, me, a, action.id);
        break;
      case "chest": {
        const c = a.entities.get(action.id);
        if (c?.kind !== "chest" || c.opened || Math.hypot(c.x - me.x, c.y - me.y) > 2) break;
        c.opened = true;
        this.areaFx(a.id, "sparkle", c.x, c.y, `+${CONFIG.XP_CHEST} XP`);
        if (this.world.isDemo) {
          p.xp += CONFIG.XP_CHEST;
          this.notify(p.id, { kind: "self", xp: p.xp });
          this.notify(p.id, { kind: "toast", text: `Loot chest: +${CONFIG.XP_CHEST} XP and a 2-minute speed buff`, icon: "xp" });
        } else this.notify(p.id, { kind: "toast", text: "Loot chest opened. Treasure counts toward XP once your Guild's ledger is open.", icon: "xp" });
        break;
      }
      case "summon":
        if (this.world.isDemo) p.familiar.summon(action.ghostId);
        else this.notify(p.id, { kind: "toast", text: "Your Kiro Familiar arrives when you run `rr familiar` in your repository (coming soon).", icon: "familiar" });
        break;
      case "decision":
        p.familiar.decide(action.requestId, action.allow);
        break;
      case "vanquish":
        if (this.claimPoolItem(p, action.itemKey)) this.notify(p.id, { kind: "toast", text: "Quest claimed. Good hunting!", icon: "flag" });
        else this.notify(p.id, { kind: "toast", text: "Someone already took that quest.", icon: "flag" });
        break;
      case "encounter:done":
        p.encounterWith = undefined;
        break;
      case "settings":
        p.encounters = action.encounters;
        break;
      case "demo":
        // The Demo guide is for Guests in the Demo_Realm only (Requirement 24.5).
        if (!p.isGuest || !this.world.isDemo) break;
        this.notify(p.id, { kind: "demoStep", step: action.step });
        runDemoStep(this, p, action.step);
        break;
      case "debug:teleport":
        if (this.allowDebug) this.blink(p, action.x, action.y);
        break;
      case "debug:travel":
        if (this.allowDebug && this.hasArea(action.areaId)) {
          const visiting = action.areaId.startsWith("hall:") && !p.guilds.includes(action.areaId.slice(5));
          this.place(p, action.areaId, action.arrival ?? (visiting ? "from:foyer" : "from:waystone"), visiting);
        }
        break;
    }
  }

  private talk(p: SimPlayer, me: CharacterEntity, a: AreaState, id: string): void {
    const e = a.entities.get(id);
    if (!e || e.kind !== "npc" || Math.hypot(e.x - me.x, e.y - me.y) > 2.5) return;
    if (id === "moss") {
      e.bubble = { kind: "heart", until: this.time + 3 };
      this.notify(p.id, { kind: "chat", channel: "#tavern", from: "Old Moss", body: "One pumpkin ale, on the house. The Tables have topic signs, sit where you like.", tone: "person" });
    } else if (id === "hazel") {
      // Her fortune reads real state (read-only): counts and one open bug from the pool.
      const c = this.guildCounts(p.guild);
      const pool = this.openPool(p.guild, p.readable);
      const pick = pool[Math.floor(this.time) % Math.max(1, pool.length)];
      e.bubble = { kind: "dots", until: this.time + 3 };
      const tail = pick ? ` The bubbles favour ${pick.title} (size ${pick.size}).` : " The bubbles are clear tonight.";
      this.notify(p.id, { kind: "chat", channel: "#tavern", from: "Hazel the Hedge Witch", body: `*stirs the cauldron* ${c.ghosts} Ghosts and ${c.gremlins} Gremlins stir in your Crypts.${tail}`, tone: "person" });
    } else if (id === "morwen") {
      e.bubble = { kind: "question", until: this.time + 3 };
      this.notify(p.id, { kind: "chat", channel: p.channel, from: "Morwen of the Wood", body: "Lost, little Ghost Hunter? Let the bones choose your quest.", tone: "person" });
      this.notify(p.id, { kind: "panel", panel: "bounty" });
    }
  }

  request<K extends Request["kind"]>(id: string, req: Extract<Request, { kind: K }>): ResponseOf[K] | null {
    const p = this.players.get(id);
    if (!p) return null;
    switch (req.kind) {
      case "board":
        return this.openPool(p.guild, p.readable) as ResponseOf[K];
      case "dice": {
        const size = (req as Extract<Request, { kind: "dice" }>).size;
        const pool = this.openPool(p.guild, p.readable).filter((x) => !size || x.size === size);
        return (pool.length ? pool[Math.floor(this.rng() * pool.length)]! : null) as ResponseOf[K];
      }
      case "directory":
        return this.directory(p, (req as Extract<Request, { kind: "directory" }>).q ?? "") as ResponseOf[K];
      case "card":
        return this.card(p, (req as Extract<Request, { kind: "card" }>).id) as ResponseOf[K];
    }
    return null;
  }

  private placeName(areaId: string | undefined): string {
    if (!areaId) return "away";
    if (areaId.startsWith("tavern")) return "in the Tavern";
    if (areaId.startsWith("hall:")) return `in the ${this.guildOf(areaId.slice(5))?.name ?? ""} Hall`;
    if (areaId.startsWith("crypt:")) return "in a Crypt";
    if (areaId.startsWith("forest:")) return "in the Haunted Forest";
    return "away";
  }

  private directory(viewer: SimPlayer, q: string): Directory {
    const facts = this.facts(viewer);
    const query = q.trim().toLowerCase();
    const players = [...this.players.values()];
    const people = this.world.people;
    const guilds = this.world.guilds
      .filter((g) => canSeeGuild(facts, g.id))
      .filter((g) => !query || g.name.toLowerCase().includes(query))
      .map((g) => ({
        id: g.id,
        name: g.name,
        color: g.color,
        foyer: g.foyer,
        online: people.filter((x) => x.guild === g.id).length + players.filter((x) => x.guilds.includes(g.id)).length,
        liches: this.lich && g.repos.includes(this.lich.repo) ? 1 : 0,
        trophies: g.trophies.length,
        mine: viewer.guilds.includes(g.id),
        // An Alliance: another Guild sharing one of my Guilds' repositories (Requirement 13.5).
        ally: !viewer.guilds.includes(g.id) && g.repos.some((r) => viewer.guilds.some((mg) => this.guildOf(mg)?.repos.includes(r))),
      }));
    const visible = new Set(guilds.map((g) => g.id));
    const shown = (guild: string) => !guild || visible.has(guild);
    const list = [
      ...people.filter((x) => shown(x.guild)).map((x) => ({ id: x.id, name: x.name, cls: x.cls, guild: x.guild, guildName: this.guildOf(x.guild)?.name ?? x.guild, place: this.placeName(this.where.get(x.id)), appearance: this.appearanceOf(x), isPlayer: false })),
      ...players
        .filter((x) => x.id !== viewer.id && shown(x.guild))
        .map((x) => ({ id: x.id, name: x.name, cls: x.cls, guild: x.guild, guildName: this.guildOf(x.guild)?.name ?? x.guild, place: this.placeName(x.areaId), appearance: x.appearance, isPlayer: true })),
    ].filter((x) => !query || x.name.toLowerCase().includes(query));
    return { guilds, people: list };
  }

  private card(viewer: SimPlayer, id: string): Card | null {
    const readable = this.facts(viewer).readableRepos;
    const person = this.people.get(id);
    if (person) {
      const g = this.guildOf(person.guild);
      return {
        id,
        name: person.name,
        cls: person.cls,
        guild: person.guild,
        guildName: g?.name ?? person.guild,
        guildmaster: !!person.guildmaster,
        timeZone: person.tz,
        status: person.status,
        quest: readable.has(person.questRepo) ? person.quest : "On a quest",
        trophies: person.trophies,
        appearance: this.appearanceOf(person),
        isSelf: false,
      };
    }
    const other = this.players.get(id);
    if (!other) return null;
    const self = other.id === viewer.id;
    const questRepo = [...other.claimed].map((c) => c.split(":")[1]?.split("#")[0] ?? "").find(Boolean);
    const quest = other.claimed.size === 0 ? "Looking for a quest" : questRepo && readable.has(questRepo) ? `On a quest in ${questRepo}` : "On a quest";
    return {
      id,
      name: other.name,
      cls: other.cls,
      guild: other.guild,
      guildName: this.guildOf(other.guild)?.name ?? other.guild,
      guildmaster: false,
      status: other.isGuest ? "Here for the Kiroween demo" : "Adventuring",
      quest,
      trophies: this.world.isDemo ? ["First steps in Hollowmere"] : [],
      appearance: other.appearance,
      isSelf: self,
      xp: self ? other.xp : undefined,
    };
  }

  /* ================= Snapshots and messages ================= */

  guildCounts(guildId: string): Counts {
    const repos = new Set(this.guildOf(guildId)?.repos ?? []);
    let ghosts = 0;
    let gremlins = 0;
    let spikes = 0;
    for (const g of this.ghosts.values()) if (repos.has(g.repo)) ghosts++;
    for (const i of this.issues.values()) if (repos.has(i.repo)) gremlins++;
    for (const [repo, files] of this.spikes) if (repos.has(repo)) for (const n of files.values()) spikes += Math.min(3, n);
    return { ghosts, gremlins, liches: this.lich && repos.has(this.lich.repo) ? 1 : 0, spikes };
  }

  private broadcastCounts(): void {
    for (const p of this.players.values()) this.notify(p.id, { kind: "counts", counts: this.guildCounts(p.visitor ? p.areaId.slice(5) : p.guild) });
  }

  snapshot(id: string, seq: number, wire: (e: Entity) => Entity): AreaSnapshot | null {
    const p = this.players.get(id);
    if (!p) return null;
    const a = this.area(p.areaId);
    const [kind, gid] = a.id.split(":") as [string, string];
    const guildName = this.guildOf(gid)?.name ?? "";
    return {
      areaId: a.id,
      areaKind: a.layout.kind,
      areaName: kind === "hall" ? `${guildName} Guild Hall` : a.layout.name,
      channel: p.channel,
      seq,
      serverTime: this.time,
      self: {
        id: p.id,
        name: p.name,
        cls: p.cls,
        appearance: p.appearance,
        guild: p.guild,
        guildName: this.guildOf(p.guild)?.name ?? "",
        hp: p.hp,
        maxHp: CONFIG.playerMaxHp,
        xp: p.xp,
        claimed: [...p.claimed],
        isGuest: p.isGuest,
        fence: p.fence,
      },
      entities: [...a.entities.values()].map(wire),
      vaultOpen: this.vaultOpen,
      visitor: p.visitor,
      counts: this.guildCounts(p.visitor ? gid : p.guild),
    };
  }

  notify(playerId: string, notify: Notify): void {
    this.outbox.push({ to: "player", id: playerId, notify });
  }

  areaNotify(areaId: string, notify: Notify): void {
    this.outbox.push({ to: "area", id: areaId, notify });
  }

  areaFx(areaId: string, kind: FxKind, x: number, y: number, text?: string): void {
    this.areaNotify(areaId, { kind: "fx", fx: { kind, x, y, text } });
  }

  drain(): Outbound[] {
    return this.outbox.splice(0);
  }

  /** The scripted Ghost used by the demo guide. */
  static readonly SCRIPTED_GHOST = SCRIPTED_GHOST;
  static readonly LICH_AREA = LICH_AREA;

  /** Entities of an Area as they stand (read-only use by hosts and tests). */
  entitiesOf(areaId: string): Map<string, Entity> {
    return this.area(areaId).entities;
  }

  familiarOf(e: Entity): e is FamiliarEntity {
    return e.kind === "familiar";
  }
}
