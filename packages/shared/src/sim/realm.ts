import { canEnter, canSeeGuild, canSeeLeaderboard, canSetKeeper, guildIsPublic, warRoomsOf, type AccessFacts, type AccessTarget } from "../access.ts";
import { CONFIG } from "../config.ts";
import { DEMO_ALLIANCES, DEMO_CREATURES, DEMO_CRIER, DEMO_NOW, demoBusyUntil, GHOSTS, ISSUES, LINT, PRS, RESIDENTS, SCRIPTED_GHOST, type DemoGhost, type DemoIssue, type DemoPerson } from "../demo/data.ts";
import { checkProposal, pairTaken, warRoomPool, type WorldAlliance } from "../domain/alliance.ts";
import { applyTestRun, claimGhost, EMPTY_GHOSTS, releaseGhost, type GhostChanges, type GhostRec, type GhostState } from "../domain/ghosts.ts";
import { digest, ghostNews, gremlinNews, inCrierWindow, lichNews, type CrierEvent, type Digest } from "../domain/crier.ts";
import { NO_CREATURES, type Creatures } from "../domain/creatures.ts";
import { applyCompany, companyView, type CompanyChange, type CompanyState, type CompanyView } from "../domain/company.ts";
import { forestBeat, forestCreatures, openPool } from "../domain/forest.ts";
import { roomAt, summonOrder } from "./summonPick.ts";
import { demoCompany } from "../demo/company.ts";
import type { GremlinChanges, IssueRec } from "../domain/gremlins.ts";
import type { LichChanges, PrRec } from "../domain/lich.ts";
import { applyGreenPush, EMPTY_LOOT, rankLeaderboard, type LeaderboardEntry, type LootState } from "../domain/loot.ts";
import type { XpAward } from "../domain/progress.ts";
import type { AreaChanges } from "./broadcast.ts";
import type { Appearance, BubbleKind, CharacterEntity, ChestEntity, CreatureEntity, Entity, FamiliarEntity, FxKind, GhostEntity, GremlinEntity, LichEntity } from "../entities.ts";
import { hashString } from "../hash.ts";
import { roomSlot } from "../layout/crypt.ts";
import { cryptLayout, lichSpot, nearestSnapshot, replayEntities, snapshotEnemies } from "../layout/replay.ts";
import { commitList, demoSnapshots, generateHistory, type HistoryCommit } from "../demo/history.ts";
import type { ReplayEnemies } from "../protocol.ts";
import type { VoicePeer } from "../protocol.ts";
import { forestSpawnPoints, generateForestLayout } from "../layout/forest.ts";
import { generateHallLayout, lockPortals, portalOrder, PRIVATE_REPO, privateCryptId, warDoorOrder } from "../layout/hall.ts";
import { roomWalkTarget } from "../layout/map.ts";
import { generateTavernLayout } from "../layout/tavern.ts";
import { generateWarRoomLayout } from "../layout/warroom.ts";
import { moveCircle, MOVE, type WalkGrid } from "../physics/movement.ts";
import { findPath } from "../physics/path.ts";
import type { AllianceProposal, AreaCreatures, AreaSnapshot, BridgeAction, BridgePermission, Card, ChatLine, ClientAction, Counts, Directory, DirectoryPerson, DirectoryWarRoom, GuildDigest, Hunt, InputMsg, KeeperInfo, KeeperView, Leaderboard, MapCounts, MapPlace, MapRoom, MapView, MeetSpots, Notice, Notify, PoolItem, PortalHealth, Request, ResponseOf, SpotRef, SummonTarget, WarRoomInfo } from "../protocol.ts";
import type { AreaLayout, AreaRef, ClassName, RoomInfo, Zone } from "../types.ts";
import { FamiliarBrain } from "./familiar.ts";
import { runDemoStep } from "./script.ts";
import { StreamBoard } from "./stream.ts";
import { CardBoard } from "./cards.ts";
import { DiffBoard, type DiffContent } from "./diff.ts";
import { selectVoicePeers, voicePeersChanged, type VoiceParticipant } from "./voice.ts";
import { applySeatFacing, faceVelocity, nearestFree, shortTest, stepAlong } from "./util.ts";
import { castAppearance, castKeeper, demoKeeper, demoWorld, foyerSettings, type WorldDef, type WorldGuild, type WorldRepo } from "./world.ts";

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
  guildmasterOf: string[];
  /** A Realm admin: an owner of the GitHub organization (Requirement 50.2). */
  admin: boolean;
  sealed: boolean;
  hideLocation: boolean;
  status: string;
  timeZone?: string;
  /** The Crypt Room the Player stands in ("" outside Crypts): its chat channel. */
  room: string;
  /** Times of recent chat messages (rate limit). */
  chatTimes: number[];
  highFiveWith?: string;
  highFiveAt: number;
  /** Loot_Buff end (simulation seconds; 0 for none). */
  buffUntil: number;
  /** Opted in to the Guild leaderboard (Requirement 29.2; off by default). */
  onLeaderboard: boolean;
  /**
   * Busy until (epoch ms; 0 for none), shared from the Player's calendar when they opt in
   * (Requirement 36.5). Only this time, never the event; it lives here alone, never persisted.
   */
  busyUntil: number;
  /** The Alliance proposal last shown to this Guildmaster ("" for none). */
  proposal: string;
  /** The Portal health last sent to this Player ("" outside Halls). */
  portals: string;
  /** Proximity voice (Requirement 25): joined or not, and the peers last sent (in memory only, never persisted). */
  voice: "off" | "on" | "muted";
  voicePeers: VoicePeer[];
  /** A private call (Requirement 65): with whom, its id, since when (simulation seconds). */
  call: { with: string; id: string; since: number } | null;
}

export interface AreaState {
  id: string;
  layout: AreaLayout;
  entities: Map<string, Entity>;
  /** The Hall grid as a visitor sees it: velvet-rope tiles are solid. */
  visitorGrid?: WalkGrid;
  chatterAt: number;
  chatterIdx: number;
  /** Table topics changed by Players (the layout keeps the defaults). */
  topics: Map<string, string>;
}

/** A message from the simulation to its host, addressed to a Player, an Area, or everyone. */
export type Outbound =
  | { to: "player"; id: string; notify: Notify }
  | { to: "area"; id: string; notify: Notify }
  /** The Player changed Area: the host must send them a fresh snapshot. */
  | { to: "transfer"; id: string }
  /** A state-changing request the host must run through the Realm's Event_Queue (persistent Realms). */
  | { to: "host"; event: HostEvent };

/**
 * State changes a persistent Realm makes through its Event_Queue (persist, then command),
 * never in the simulation: Claims, chests, chat, notices, and trophies.
 */
export type HostEvent =
  | { kind: "claim" | "release"; playerId: string; repo: string; testId: string }
  | { kind: "claim-issue" | "release-issue"; playerId: string; repo: string; number: number }
  | { kind: "chest"; playerId: string; repo: string; chestId: string }
  /** A Player's own setting to persist (the leaderboard opt-in). */
  | { kind: "player-settings"; playerId: string; leaderboard: boolean }
  | { kind: "chat"; playerId: string; areaId: string; channel: string; body: string }
  | { kind: "notice"; guildId: string; text: string }
  | { kind: "trophy"; guildId: string; title: string }
  /** Familiars: a summon for the bridge, and the Player's answer to a Permission_Request. */
  | { kind: "summon"; playerId: string; target: SummonTarget }
  | { kind: "decision"; playerId: string; requestId: string; allow: boolean }
  /** Manual Alliances (Requirement 31): the host checks Guildmasters, persists, then rebuilds the world. */
  | { kind: "alliance-propose"; playerId: string; guildId: string; name: string; label?: string }
  | { kind: "alliance-answer"; playerId: string; allianceId: string; accept: boolean }
  | { kind: "alliance-dissolve"; playerId: string; allianceId: string }
  /** Keepers (Requirement 50.2): the host checks who asks and who it would be, persists, then rebuilds the world. */
  | { kind: "keeper-set"; playerId: string; repo: string; keeperId: string | null }
  | { kind: "keeper-list"; playerId: string; repo: string }
  | { kind: "company"; playerId: string; change: CompanyChange }
  /** History_Replay (Requirement 34): read-only; the host asks the Repo_Mirror and answers the Player alone. */
  | { kind: "replay-open"; playerId: string; repo: string }
  | { kind: "replay-pick"; playerId: string; repo: string; sha: string }
  /** Diff_View (Requirement 33): read-only; the host reads GitHub and the Repo_Mirror, then answers or shows it to the Room. */
  | { kind: "diff-files"; playerId: string; repo: string; pr: number }
  | { kind: "diff-open"; playerId: string; repo: string; path: string; pr?: number };

export interface RealmSimOptions {
  /** Randomness for Roll the Dice only. Reducers and generators never use it. */
  rng?: () => number;
  /** Allow `debug:*` actions (offline demo, development Server). */
  allowDebug?: boolean;
  /** The Realm to build. Defaults to the Demo_Realm. */
  world?: WorldDef;
  /**
   * The host's wall clock (epoch ms), used only for busy times (Requirement 36.5), which are
   * calendar times rather than simulation seconds. With it, a busy time that has passed is
   * cleared and one more than a day ahead is refused, and the Demo_Realm's cast has meetings;
   * without it, a busy time stays as sent until the Player clears it or leaves.
   */
  clock?: () => number;
}

const LICH_AREA = "crypt:hollowmere-web";
/** Most news kept in memory. */
const CRIER_KEPT = 5000;
/** How often voice pairs and volumes are recomputed (seconds). */
const VOICE_INTERVAL = 0.25;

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

/** Where the Demo_Realm's cast sits in the Tavern: person, Table, seat. */
const TAVERN_CAST: readonly (readonly [string, string, number])[] = [
  ["rowan", "table-1", 0],
  ["juno", "table-1", 1],
  ["sable", "table-1", 3],
  ["iris", "table-1", 4],
  ["kip", "table-1", 6],
  ["bram", "table-4", 0],
  ["ada", "table-4", 1],
  ["theo", "table-2", 1],
];

/**
 * One Realm's world: Areas, enemies, people, Familiars, and the demo script. Pure: no I/O,
 * no clock of its own (time advances only through `tick`; busy times read the host's
 * `clock` option when given). The Server runs it authoritatively; the offline demo runs the
 * same code in the browser.
 */
export class RealmSim {
  time = 0;
  world: WorldDef;
  readonly players = new Map<string, SimPlayer>();
  readonly areas = new Map<string, AreaState>();
  readonly outbox: Outbound[] = [];
  readonly ghosts = new Map<string, GhostEntity>();
  readonly issues = new Map<string, DemoIssue & { claimant?: string; url?: string }>();
  readonly people = new Map<string, DemoPerson>();
  /** Lint error counts per repository and file (Spike_Traps). */
  readonly spikes = new Map<string, Map<string, number>>();
  /** Merge_Liches of persistent Realms, by `repo#pr` (the Demo_Realm keeps its one `lich`). */
  readonly liches = new Map<string, LichEntity>();
  /** Halloween creatures by repository (Requirement 43), derived by the host from GitHub facts. */
  private creatures = new Map<string, Creatures>();
  readonly chatLog = new Map<string, ChatLine[]>();
  notices: Notice[] = [];
  private hunts = new Map<string, { endsAt: number; counts: Map<string, number> }>();
  private idSeq = 0;
  private forestEpoch = 0;
  readonly where = new Map<string, string>();
  lich: LichEntity | null = null;
  vaultOpen = false;
  readonly rng: () => number;
  readonly allowDebug: boolean;
  private layouts = new Map<string, AreaLayout>();
  /** A hash of each built layout, so Clients know when the one they hold is stale. */
  private layoutHash = new Map<string, number>();
  private chestSpots = new Map<string, { x: number; y: number }>();
  private timers: { at: number; fn: () => void }[] = [];
  private runCounter = 0;
  /** The Demo_Realm's Ghost reducer state per repository (persistent Realms keep theirs in the database). */
  private demoGhosts = new Map<string, GhostState>();
  private nextReset = CONFIG.demoResetMs / 1000;
  private nextAmbient = 40;
  private ambientIdx = 0;
  /** Guild leaderboards computed by the host (persistent Realms). */
  private leaderboards = new Map<string, LeaderboardEntry[]>();
  /** Loot_Chests by repository (Requirement 30.1); `until` in simulation seconds. */
  private lootChests = new Map<string, { id: string; room: string; until: number }[]>();
  /** Who opened each Loot_Chest: once per Player per chest. */
  private lootOpened = new Map<string, Set<string>>();
  /** Loot_Buffs of the Demo_Realm's cast. */
  private npcBuffs = new Map<string, number>();
  /** The Demo_Director's green pushes, through the same reducer a real Realm uses. */
  private demoLoot: LootState = EMPTY_LOOT;
  private nextLoot = 30;
  private lootIdx = 0;
  /** The host's wall clock (epoch ms) for busy times, when it gave one. */
  private readonly clock: (() => number) | undefined;
  /** The Demo_Realm cast's busy-until times (epoch ms) as their entities show them. */
  private castBusy = new Map<string, number>();
  private nextCastBusy = 0;
  /** Open Alliance proposals (the host's, or the Demo_Realm's while the cast reads them). */
  private proposals: AllianceProposal[] = [];
  /** Terminal_Streams (Requirement 32): in memory only, never persisted. */
  readonly streams = new StreamBoard(this);
  /** Diff_Views (Requirement 33): one per Crypt Room, in memory only. */
  readonly diffs = new DiffBoard(this);
  /** Join_Cards (Requirement 42): invites, flares, and knocks, in memory only. */
  readonly cards = new CardBoard(this);
  /** When voice pairs are next recomputed (simulation seconds). */
  private nextVoice = 0;

  constructor(opts: RealmSimOptions = {}) {
    this.rng = opts.rng ?? Math.random;
    this.allowDebug = opts.allowDebug ?? false;
    this.clock = opts.clock;
    this.world = opts.world ?? demoWorld();
    for (const p of this.world.people) this.people.set(p.id, p);
    if (this.world.isDemo) this.resetEnemies();
    if (this.world.isDemo) this.streams.scheduleDemo();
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
    const now = this.crierNow();
    this.crierNews = DEMO_CRIER.map((e) => ({ repo: e.repo, kind: e.kind, at: now - e.hoursAgo * 3_600_000 }));
    for (const [repo, c] of Object.entries(DEMO_CREATURES)) this.setRepoCreatures(repo, c, { quiet: true });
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
    this.tickSocial();
    this.streams.tick();
    this.diffs.tick();
    if (this.time >= this.nextVoice) {
      this.nextVoice = this.time + VOICE_INTERVAL;
      this.tickVoice();
    }
    if (!this.world.isDemo) return;
    if (this.time >= this.nextReset) {
      this.nextReset = this.time + CONFIG.demoResetMs / 1000;
      this.resetEnemies();
      // A Guest may have dissolved the demo Alliance or made new ones: back to the one from the story.
      const demoAlliances = DEMO_ALLIANCES.map((a): WorldAlliance => ({ ...a, guilds: [...a.guilds] }));
      this.proposals = [];
      this.resetKeepers(() => true);
      if (JSON.stringify(this.alliances) !== JSON.stringify(demoAlliances)) this.setAlliances(demoAlliances);
      this.broadcastCounts();
      for (const p of this.players.values()) this.notify(p.id, { kind: "toast", text: "The Crypts stir: the demo world has reset.", icon: "ghost" });
    }
    if (this.time >= this.nextAmbient && this.players.size > 0) {
      this.nextAmbient = this.time + 40;
      this.ambient();
    }
    // A cast member's green push now and then (every five ambient cycles), the first one soon after joining.
    if (this.time >= this.nextLoot && this.players.size > 0) {
      this.nextLoot = this.time + 200;
      this.demoGreenPush();
    }
  }

  /** Lapsing Join_Cards and hunts; Forest epochs. */
  private tickSocial(): void {
    const t = this.time;
    this.cards.tick();
    for (const [g, h] of this.hunts) if (h.endsAt <= t) this.endHunt(g);
    for (const [id, until] of this.npcBuffs)
      if (until <= t) {
        this.npcBuffs.delete(id);
        const e = this.areas.get(this.where.get(id) ?? "")?.entities.get(id);
        if (e && (e.kind === "npc" || e.kind === "player")) {
          e.buff = undefined;
          e.buffUntil = undefined;
        }
      }
    for (const [repo, list] of this.lootChests) {
      const keep = list.filter((c) => c.until > t);
      if (keep.length === list.length) continue;
      for (const c of list) if (c.until <= t) this.lootOpened.delete(c.id);
      this.lootChests.set(repo, keep);
      this.placeLootChests(repo);
    }
    const epoch = Math.floor((t * 1000) / CONFIG.forestEpochMs);
    if (epoch !== this.forestEpoch) {
      this.forestEpoch = epoch;
      this.syncForestAll();
    }
    if (t >= this.nextCastBusy) {
      this.nextCastBusy = t + 1;
      this.syncCastBusy();
    }
  }

  /* ================= Busy sharing (Requirement 36.5) ================= */

  /** Whether a busy-until time still holds: set, and (on the host's clock, when given) not yet past. */
  private busyHolds(until: number): boolean {
    return until > 0 && (!this.clock || until > this.clock());
  }

  /**
   * A Player's own "busy until" from their calendar (opt-in), or null to clear it. Nothing but
   * the time is kept, and only here (never persisted). On the host's clock a time already past
   * clears it, and one more than `busyMaxMs` ahead is refused (it changes nothing).
   */
  private setBusy(p: SimPlayer, me: CharacterEntity, busy: { until: number } | null): void {
    let until = busy?.until ?? 0;
    if (until > 0 && this.clock) {
      const now = this.clock();
      if (until > now + CONFIG.busyMaxMs) return;
      if (until <= now) until = 0;
    }
    if (until === p.busyUntil) return;
    p.busyUntil = until;
    me.busy = until || undefined;
  }

  /** The Demo_Realm cast's meetings on the host's clock, so Guests see busy markers (none without a clock). */
  private syncCastBusy(): void {
    if (!this.world.isDemo || !this.clock) return;
    const now = this.clock();
    for (const person of this.world.people) {
      const until = demoBusyUntil(person.id, now) ?? 0;
      if ((this.castBusy.get(person.id) ?? 0) === until) continue;
      if (until) this.castBusy.set(person.id, until);
      else this.castBusy.delete(person.id);
      // A cast member can stand in more than one Area (a Hall and a Tavern seat).
      for (const a of this.areas.values()) {
        const e = a.entities.get(person.id);
        if (e?.kind === "npc") e.busy = until || undefined;
      }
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
        // Walk for a while, then stand still for a while, each creature on its own beat. Its path
        // goes on from where it stopped (walked time, not clock time).
        const beat = forestBeat(t, phase);
        if (beat.resting) continue;
        const ang = beat.walked * 0.35 + phase;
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
    if (p.buffUntil && p.buffUntil <= this.time) {
      p.buffUntil = 0;
      me.buff = undefined;
      me.buffUntil = undefined;
      this.notify(p.id, { kind: "toast", text: "Your Loot Buff wore off. Land another green commit for more.", icon: "star" });
    }
    // The meeting ended: clear it even if the Client never says so.
    if (p.busyUntil && !this.busyHolds(p.busyUntil)) {
      p.busyUntil = 0;
      me.busy = undefined;
    }
    this.checkZones(p, me, a);
    if (this.players.get(p.id)?.areaId !== a.id) return;
    this.roomChannel(p, me, a);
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
      const warRooms = this.alliancesOf(g.id).map((x) => ({ id: x.id, name: x.name }));
      layout = generateHallLayout({ guildId: g.id, guildName: g.name, color: g.color, crypts: repos.map((r) => ({ repo: r, color: this.world.repos[r]!.color })), ...(warRooms.length ? { warRooms } : {}) });
    } else if (kind === "warroom") {
      const al = this.allianceOf(id);
      const ga = al && this.guildOf(al.guilds[0]);
      const gb = al && this.guildOf(al.guilds[1]);
      if (!al || !ga || !gb) throw new Error(`unknown war room ${id}`);
      const side = (g: WorldGuild) => ({ id: g.id, name: g.name, color: g.color });
      layout = generateWarRoomLayout({ allianceId: al.id, name: al.name, ...(al.label ? { label: al.label } : {}), guilds: [side(ga), side(gb)] });
    } else if (kind === "crypt") {
      const repo = Object.hasOwn(this.world.repos, id) ? this.world.repos[id] : undefined;
      if (!repo) throw new Error(`unknown repo ${id}`);
      // The loot chest is an entity (it opens), not baked scenery; a History_Replay builds the same.
      const built = cryptLayout({ repo: id, files: repo.files, at: repo.at });
      layout = built.layout;
      if (built.chest) this.chestSpots.set(areaId, built.chest);
    } else if (kind === "forest") {
      if (!this.guildOf(id)) throw new Error(`unknown guild ${id}`);
      layout = generateForestLayout(id);
    } else if (kind === "tavern") {
      if (id !== this.world.realmId) throw new Error(`unknown tavern ${id}`);
      layout = generateTavernLayout(id);
    } else throw new Error(`unknown area ${areaId}`);
    this.layouts.set(areaId, layout);
    this.layoutHash.set(areaId, hashString(JSON.stringify(layout)));
    return layout;
  }

  /**
   * An Area's layout as one viewer may see it (Requirement 50.5). Only a Hall differs: a Portal
   * to a repository they can't read shows that it is private, and nothing else.
   */
  layoutFor(facts: AccessFacts, areaId: string): AreaLayout {
    const layout = this.layout(areaId);
    if (layout.kind !== "hall") return layout;
    return lockPortals(layout, areaId.slice(5), (repo) => canEnter(facts, { kind: "crypt", id: repo }));
  }

  /** Changes whenever `layoutFor` would give this viewer something else. */
  layoutKey(facts: AccessFacts, areaId: string): string {
    const portals = this.layout(areaId).zones.filter((z) => z.kind === "portal" && z.target);
    return `${(this.layoutHash.get(areaId) ?? 0) >>> 0}-${portals.map((z) => (canEnter(facts, { kind: "crypt", id: z.target!.id }) ? 1 : 0)).join("")}`;
  }

  /** Whether a text names a repository this viewer can't read. */
  private namesPrivate(facts: AccessFacts, text: string): boolean {
    return Object.keys(this.world.repos).some((r) => text.includes(r) && !canEnter(facts, { kind: "crypt", id: r }) && new RegExp(`(?<![\\w.-])${r.replace(/[^\w]/g, "\\$&")}(?![\\w-]|\\.\\w)`).test(text));
  }

  /** Trophies as one viewer may read them: what was won, without a repository they can't read. */
  private trophiesFor(facts: AccessFacts, titles: readonly string[]): string[] {
    return titles.map((t) => (this.namesPrivate(facts, t) ? t.split(" · ")[0]! : t)).map((t) => (this.namesPrivate(facts, t) ? "Trophy" : t));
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
    a = { id: areaId, layout, entities: new Map(), chatterAt: 6, chatterIdx: 0, topics: new Map() };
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
      case "warroom":
        return `warroom:${ref.id}`;
      default:
        return this.tavernId;
    }
  }

  /* ================= Alliances and War_Rooms (Requirement 31) ================= */

  /** Active manual Alliances whose Guilds both still exist. */
  get alliances(): WorldAlliance[] {
    return (this.world.alliances ?? []).filter((a) => a.guilds[0] !== a.guilds[1] && !!this.guildOf(a.guilds[0]) && !!this.guildOf(a.guilds[1]));
  }

  allianceOf(id: string): WorldAlliance | undefined {
    return this.alliances.find((a) => a.id === id);
  }

  /** The Alliances of one Guild, sorted by name (the order of its Hall's doors). */
  private alliancesOf(guildId: string): WorldAlliance[] {
    return this.alliances.filter((a) => a.guilds.includes(guildId)).sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
  }

  /** The War_Rooms a Player may enter, through access.ts. */
  private warRoomsFor(p: SimPlayer): WorldAlliance[] {
    const facts = this.facts(p);
    return this.alliances.filter((a) => canEnter(facts, { kind: "warroom", id: a.id }));
  }

  private warRoomInfo(viewer: SimPlayer, a: WorldAlliance, facts: AccessFacts = this.facts(viewer)): WarRoomInfo {
    return { id: a.id, name: a.name, ...(a.label ? { label: a.label } : {}), guilds: a.guilds.map((g) => ({ id: g, name: this.guildFor(viewer, g, facts).guildName })) };
  }

  /**
   * A War_Room's Bounty_Board for one viewer (Requirement 31.3): open issues with the
   * Alliance's label in either Guild's repositories that the viewer can read. Empty for
   * someone who may not enter it.
   */
  warRoomPool(p: SimPlayer, allianceId: string): PoolItem[] {
    const a = this.allianceOf(allianceId);
    if (!a || !canEnter(this.facts(p), { kind: "warroom", id: a.id })) return [];
    const guilds = a.guilds.map((g) => this.guildOf(g)!);
    return warRoomPool({
      alliance: a,
      repos: guilds.flatMap((g) => g.repos),
      readable: p.readable,
      fallbackLabels: [...new Set(guilds.flatMap((g) => g.openLabels ?? CONFIG.openLabels))],
      issues: [...this.issues.values()].map((i) => ({ repo: i.repo, number: i.number, title: i.title, state: "open" as const, labels: i.labels, claimantId: i.claimant })),
    });
  }

  /** Change the Realm's Alliances (the Demo_Realm; a persistent Realm's host sends a new world instead). */
  private setAlliances(list: WorldAlliance[]): void {
    this.setWorld({ ...this.world, alliances: list });
  }

  /**
   * Host command (or the demo directly): the open Alliance proposals. Each Guildmaster of an
   * asked Guild is shown the first one for them, or told there is none.
   */
  setProposals(list: AllianceProposal[]): void {
    this.proposals = list.map((x) => ({ ...x, fromGuild: { ...x.fromGuild }, toGuild: { ...x.toGuild } }));
    for (const p of this.players.values()) this.sendProposal(p);
  }

  private sendProposal(p: SimPlayer): void {
    const next = this.proposals.find((x) => p.guildmasterOf.includes(x.toGuild.id) && x.fromId !== p.id) ?? null;
    if ((next?.id ?? "") === p.proposal) return;
    p.proposal = next?.id ?? "";
    this.notify(p.id, { kind: "alliance", proposal: next ? { ...next } : null });
  }

  /** Guild pairs with an Alliance or an open proposal. */
  private takenPairs(): [string, string][] {
    return [...this.alliances.map((a) => a.guilds), ...this.proposals.map((x): [string, string] => [x.fromGuild.id, x.toGuild.id])];
  }

  private propose(p: SimPlayer, guildId: string, name: string, label?: string): void {
    if (this.persistent) {
      this.outbox.push({ to: "host", event: { kind: "alliance-propose", playerId: p.id, guildId, name, ...(label ? { label } : {}) } });
      return;
    }
    const toast = (text: string) => this.notify(p.id, { kind: "toast", text, icon: "door" });
    const target = this.guildOf(guildId);
    const check = checkProposal({ guildmasterOf: p.guildmasterOf, primary: p.guild, target: guildId, targetVisible: !!target && canSeeGuild(this.facts(p), guildId), taken: this.takenPairs() });
    if (!check.ok || !target) return toast(check.ok ? "There's no such Guild to ally with." : check.reason);
    const from = this.guildOf(check.from)!;
    // In the Demo_Realm a Guildmaster of the cast reads it and accepts after a moment.
    const answerer = this.world.people.find((x) => x.guild === guildId && x.guildmaster) ?? this.world.people.find((x) => x.guild === guildId);
    if (!answerer) return toast(`Nobody from the ${target.name} Guild is around to answer.`);
    const proposal: AllianceProposal = { id: this.newId("alliance-"), fromGuild: { id: from.id, name: from.name }, toGuild: { id: target.id, name: target.name }, fromId: p.id, fromName: p.name, name, ...(label ? { label } : {}) };
    this.setProposals([...this.proposals, proposal]);
    toast(`You proposed the Alliance "${name}" to the ${target.name} Guild. ${answerer.name} is reading it…`);
    this.after(2.5, () => {
      // Unless a Guest leading that Guild answered first.
      if (!this.proposals.some((x) => x.id === proposal.id)) return;
      this.setProposals(this.proposals.filter((x) => x.id !== proposal.id));
      this.formDemoAlliance(proposal, answerer.name);
    });
  }

  private formDemoAlliance(x: AllianceProposal, answeredBy: string): void {
    if (!this.guildOf(x.fromGuild.id) || !this.guildOf(x.toGuild.id) || pairTaken(this.alliances.map((a) => a.guilds), x.fromGuild.id, x.toGuild.id)) return;
    this.setAlliances([...(this.world.alliances ?? []), { id: x.id, name: x.name, guilds: [x.fromGuild.id, x.toGuild.id], ...(x.label ? { label: x.label } : {}) }]);
    this.allianceNews([x.fromGuild.id, x.toGuild.id], `${answeredBy} accepted for the ${x.toGuild.name} Guild: the War Room "${x.name}" is open. Its door is in your Guild Hall.`);
  }

  private answerAlliance(p: SimPlayer, allianceId: string, accept: boolean): void {
    if (this.persistent) {
      this.outbox.push({ to: "host", event: { kind: "alliance-answer", playerId: p.id, allianceId, accept } });
      return;
    }
    // A Guest leading the asked Guild may answer a demo proposal before the cast does.
    const x = this.proposals.find((y) => y.id === allianceId);
    if (!x || !p.guildmasterOf.includes(x.toGuild.id) || x.fromId === p.id) return;
    this.setProposals(this.proposals.filter((y) => y.id !== x.id));
    if (accept) this.formDemoAlliance(x, p.name);
    else this.notify(x.fromId, { kind: "toast", text: `${p.name} declined the Alliance "${x.name}" for the ${x.toGuild.name} Guild.`, icon: "door" });
  }

  private dissolve(p: SimPlayer, allianceId: string): void {
    if (this.persistent) {
      this.outbox.push({ to: "host", event: { kind: "alliance-dissolve", playerId: p.id, allianceId } });
      return;
    }
    const a = this.allianceOf(allianceId);
    if (!a) return this.notify(p.id, { kind: "toast", text: "That Alliance isn't active.", icon: "door" });
    if (!a.guilds.some((g) => p.guildmasterOf.includes(g))) return this.notify(p.id, { kind: "toast", text: "Only a Guildmaster of one of its two Guilds can dissolve an Alliance.", icon: "door" });
    const guilds = a.guilds;
    this.setAlliances((this.world.alliances ?? []).filter((x) => x.id !== a.id));
    this.allianceNews(guilds, `${p.name} dissolved the Alliance "${a.name}". Its War Room is closed.`);
  }

  /** Host command (or the demo directly): tell the online members of both Guilds about an Alliance. */
  allianceNews(guilds: readonly string[], text: string): void {
    for (const q of this.players.values()) if (q.guilds.some((g) => guilds.includes(g))) this.notify(q.id, { kind: "toast", text, icon: "door" });
  }

  appearanceOf(p: DemoPerson): Appearance {
    return castAppearance(p);
  }

  private npc(p: DemoPerson, x: number, y: number, extra: Partial<CharacterEntity> = {}): CharacterEntity {
    const until = this.npcBuffs.get(p.id) ?? 0;
    const busy = this.castBusy.get(p.id) ?? 0;
    return { id: p.id, kind: "npc", x, y, name: p.name, cls: p.cls, appearance: this.appearanceOf(p), guild: this.publicGuild(p.guild), view: "front", flip: false, pose: "idle", vx: 0, vy: 0, ...(until > this.time ? { buff: "loot" as const, buffUntil: until } : {}), ...(busy ? { busy } : {}), ...extra };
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
      for (const [pid, zone, seat] of TAVERN_CAST) {
        const z = layout.zones.find((zz) => zz.id === zone)!;
        const s = z.seats![seat]!;
        const e = this.npc(this.people.get(pid)!, s.x, s.y, { pose: "sit", seat: { zone, facing: s.facing } });
        applySeatFacing(e, s.facing);
        m.set(e.id, e);
        this.where.set(pid, a.id);
      }
      return;
    }
    if (kind === "warroom") {
      // In the Demo_Realm the last cast member of each Guild sits at the war table (also seen elsewhere).
      if (!this.world.isDemo) return;
      const al = this.allianceOf(id);
      const z = layout.zones.find((zz) => zz.kind === "table");
      if (!al || !z?.seats) return;
      al.guilds.forEach((g, k) => {
        const person = this.world.people.filter((x) => x.guild === g).at(-1);
        const s = z.seats![k * 4 + 1];
        if (!person || !s) return;
        const e = this.npc(person, s.x, s.y, { pose: "sit", seat: { zone: z.id, facing: s.facing } });
        applySeatFacing(e, s.facing);
        m.set(e.id, e);
      });
      return;
    }
    if (kind === "hall") {
      // Cast members already placed here (before a rebuild) come back.
      const members = this.world.people.filter((p) => p.guild === id && (!this.where.get(p.id) || this.where.get(p.id) === a.id));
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
      this.placeLich(a);
      const spot = this.chestSpots.get(a.id);
      if (spot) {
        const c: ChestEntity = { id: `chest:${id}`, kind: "chest", x: spot.x, y: spot.y, opened: false };
        m.set(c.id, c);
      }
      this.placeLootChests(id);
      return;
    }
    if (kind === "forest") {
      m.set("morwen", this.resident("morwen", 16.4, 14.5, "oracle", "morwen", "idle"));
      this.syncForest(id);
    }
  }

  private placeLich(a: AreaState): void {
    const repo = a.id.slice(6);
    // In pull request order, as a History_Replay places them.
    const here = this.allLiches()
      .filter((l) => l.repo === repo)
      .sort((x, y) => x.pr - y.pr);
    if (!a.layout.zones.some((z) => z.kind === "vault")) return;
    for (const [eid, e] of a.entities) if (e.kind === "lich" && !here.includes(e)) a.entities.delete(eid);
    here.forEach((l, k) => {
      // The first Lich guards the Vault; more stand beside it.
      const at = lichSpot(a.layout, k)!;
      l.x = at.x;
      l.y = at.y;
      a.entities.set(l.id, l);
    });
  }

  /** Every active Merge_Lich: the demo's, or a persistent Realm's. */
  allLiches(): LichEntity[] {
    return this.world.isDemo ? (this.lich ? [this.lich] : []) : [...this.liches.values()];
  }

  /** The Vault of a Crypt is open while no Merge_Lich stands in it (Requirement 8.4). */
  vaultOpenIn(areaId: string): boolean {
    if (this.world.isDemo) return this.vaultOpen;
    if (!areaId.startsWith("crypt:")) return false;
    const repo = areaId.slice(6);
    return !this.allLiches().some((l) => l.repo === repo);
  }

  /** A Crypt's current enemies, as a State_Snapshot records them (claims and links included). */
  cryptEnemies(repo: string): ReplayEnemies {
    return {
      ghosts: [...this.ghosts.values()].filter((g) => g.repo === repo).map((g) => ({ testId: g.testId, testFile: g.testFile, message: g.message, ...(g.claimant ? { claimant: g.claimant } : {}) })),
      gremlins: [...this.issues.values()].filter((i) => i.repo === repo).map((i) => ({ number: i.number, title: i.title, labels: i.labels, room: i.room, ...(i.url ? { url: i.url } : {}), ...(i.claimant ? { claimant: i.claimant } : {}) })),
      spikes: [...(this.spikes.get(repo) ?? new Map<string, number>())].map(([file, errors]) => ({ file, errors })),
      liches: this.allLiches()
        .filter((l) => l.repo === repo)
        .map((l) => ({ pr: l.pr, title: l.title, hp: l.hp, maxHp: l.maxHp, failing: l.failing, ...(l.url ? { url: l.url } : {}) })),
    };
  }

  /**
   * Rebuild Ghost, Gremlin, and Spike entities of a Crypt from realm state, placed by the
   * shared `replayEntities` so a History_Replay of the head shows them in the same Rooms.
   */
  syncCryptEnemies(repo: string): void {
    const a = this.areas.get(`crypt:${repo}`);
    if (!a) return;
    const m = a.entities;
    for (const [eid, e] of m) if (e.kind === "ghost" || e.kind === "gremlin" || e.kind === "spike") m.delete(eid);
    const placed = replayEntities(a.layout, { ...this.cryptEnemies(repo), liches: [] });
    for (const p of placed.ghosts) {
      // Ghost entities are shared with realm state: move them, don't replace them.
      const g = this.ghosts.get(p.id);
      if (!g) continue;
      g.room = p.room;
      g.x = p.x;
      g.y = p.y;
      m.set(g.id, g);
    }
    for (const e of [...placed.gremlins, ...placed.spikes]) m.set(e.id, e);
  }

  /* ================= History_Replay (Requirement 34) ================= */

  /** The Demo_Realm's recorded histories, built on first use from the demo's trees and DEMO_NOW. */
  private demoHistories = new Map<string, { commits: HistoryCommit[]; snapshots: Map<string, ReplayEnemies> }>();

  private demoHistory(repo: string): { commits: HistoryCommit[]; snapshots: Map<string, ReplayEnemies> } | null {
    const hit = this.demoHistories.get(repo);
    if (hit) return hit;
    const wr = Object.hasOwn(this.world.repos, repo) ? this.world.repos[repo] : undefined;
    if (!wr) return null;
    const commits = generateHistory({ repo, files: wr.files, now: wr.at, count: 14 });
    // The demo's starting enemies, varied per commit (the head's are the live ones).
    const pr = PRS.find((x) => x.repo === repo);
    const base: ReplayEnemies = {
      ghosts: GHOSTS.filter((g) => g.repo === repo).map((g) => ({ testId: g.testId, testFile: g.testFile, message: g.message })),
      gremlins: ISSUES.filter((i) => i.repo === repo).map((i) => ({ number: i.number, title: i.title, labels: [...i.labels], room: i.room })),
      spikes: LINT.filter((l) => l.repo === repo).map((l) => ({ file: l.file, errors: l.errors })),
      liches: pr ? [{ pr: pr.number, title: pr.title, hp: pr.failing.length, maxHp: 6 }] : [],
    };
    const h = { commits, snapshots: demoSnapshots(repo, commits, base) };
    this.demoHistories.set(repo, h);
    return h;
  }

  /** The History_Slider opened or moved: only for Crypts GitHub lets the Player read (Requirement 34.1). */
  private replay(p: SimPlayer, repo: string, sha?: string): void {
    const readable = Object.hasOwn(this.world.repos, repo) && canEnter(this.facts(p), { kind: "crypt", id: repo });
    if (!readable) {
      // The same answer for a Crypt that doesn't exist and one the Player can't read.
      this.notify(p.id, { kind: "toast", text: "There's no history you can read for that Crypt.", icon: "door" });
      this.notify(p.id, { kind: "replay:list", repo, commits: [] });
      return;
    }
    if (this.persistent) {
      this.outbox.push({ to: "host", event: sha ? { kind: "replay-pick", playerId: p.id, repo, sha } : { kind: "replay-open", playerId: p.id, repo } });
      return;
    }
    const h = this.demoHistory(repo);
    if (!h) return;
    if (!sha) {
      this.notify(p.id, { kind: "replay:list", repo, commits: commitList(h.commits) });
      return;
    }
    const c = h.commits.find((x) => x.sha === sha);
    if (!c) {
      this.notify(p.id, { kind: "toast", text: "That commit isn't in this Crypt's history.", icon: "door" });
      return;
    }
    // The head's snapshot is the Crypt as it is now; older ones were recorded.
    const head = h.commits[0]!.sha;
    const snap = nearestSnapshot(h.commits, (s) => s === head || h.snapshots.has(s), sha);
    const enemies = snap === null ? undefined : snap === head ? snapshotEnemies(this.cryptEnemies(repo)) : h.snapshots.get(snap);
    this.notify(p.id, { kind: "replay:view", repo, sha: c.sha, date: c.date, message: c.message, files: c.files.map((f) => ({ ...f })), ...(enemies && snap ? { enemies, snapshotSha: snap } : {}) });
  }

  /* ================= Players ================= */

  join(input: { id: string; name: string; guild: string; guilds?: string[]; readable?: string[]; isGuest: boolean; appearance?: Appearance; cls?: ClassName; guildmasterOf?: string[]; xp?: number; leaderboard?: boolean; admin?: boolean }): SimPlayer {
    const existing = this.players.get(input.id);
    if (existing) {
      // A reconnect inside the grace period: apply the access computed for this connection, not the old one.
      const guilds = input.guilds ?? (input.guild ? [input.guild] : []);
      this.setAccess(existing.id, { guilds, readable: input.readable ?? guilds.flatMap((g) => this.guildOf(g)?.repos ?? []), guild: input.guild, ...(input.guildmasterOf ? { guildmasterOf: input.guildmasterOf } : {}), ...(input.admin !== undefined ? { admin: input.admin } : {}) });
      // The new connection hasn't seen its Room's Diff_View yet.
      this.diffs.resend(existing.id);
      this.cards.resend(existing);
      return existing;
    }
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
      // Guests start with demo XP; GitHub Players see their ledger total.
      xp: input.xp ?? CONFIG.startingXp,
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
      // In the demo every Guest leads their Guild, so they can try Guildmaster things.
      guildmasterOf: input.guildmasterOf ?? (this.world.isDemo ? [input.guild] : []),
      admin: input.admin ?? false,
      sealed: false,
      hideLocation: false,
      status: "",
      room: "",
      chatTimes: [],
      highFiveAt: -1e9,
      buffUntil: 0,
      onLeaderboard: input.leaderboard ?? false,
      busyUntil: 0,
      proposal: "",
      portals: "",
      voice: "off",
      voicePeers: [],
      call: null,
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
    this.sendProposal(p);
    return p;
  }

  leave(id: string): void {
    this.demoCompanies.delete(id);
    const p = this.players.get(id);
    if (!p) return;
    p.familiar.cancel();
    // Their Terminal_Stream ends with them (Requirement 32), and they stop watching any.
    this.streams.leave(id);
    // So does the Diff_View they opened (Requirement 33.4).
    this.diffs.leave(id);
    this.cards.leave(id);
    this.endCall(p, "left");
    // Nothing of a busy time outlives the visit (Requirement 36.5).
    p.busyUntil = 0;
    const a = this.areas.get(p.areaId);
    a?.entities.delete(p.id);
    a?.entities.delete(p.familiar.id);
    this.players.delete(id);
    // A Guest who kept a demo Crypt leaves it to its default Keeper.
    this.resetKeepers((k) => k?.id === id);
  }

  facts(p: SimPlayer): AccessFacts {
    const guildsOf = new Set(p.guilds);
    // War_Rooms follow Guild (GitHub team) membership alone; they add no readable repositories.
    return { isGuest: p.isGuest, realmIsDemo: this.world.isDemo, realmMember: true, guildsOf, readableRepos: p.readable, foyer: this.foyers(), admittedByKnock: p.admitted, warRooms: warRoomsOf(guildsOf, this.alliances) };
  }

  private foyers(): Record<string, "open" | "knock" | "hidden"> {
    // A secret GitHub team stays hidden whatever its Foyer_Setting (Requirement 2.5).
    return foyerSettings(this.world.guilds);
  }

  /**
   * The Guild shown on a world entity. Entities are the same for every viewer, so they name a
   * Guild only when every Realm member may see it (not secret, Foyer not hidden); else "".
   */
  private publicGuild(guildId: string): string {
    return guildIsPublic(this.foyers(), guildId) ? guildId : "";
  }

  /** A Guild as one viewer may see it on a card or in the directory: hidden ones are redacted. */
  private guildFor(viewer: SimPlayer, guildId: string, facts: AccessFacts = this.facts(viewer)): { guild: string; guildName: string; visible: boolean } {
    if (!guildId || !canSeeGuild(facts, guildId)) return { guild: "", guildName: "", visible: false };
    return { guild: guildId, guildName: this.guildOf(guildId)?.name ?? guildId, visible: true };
  }

  /** Where someone is, as one viewer may know it: a Hall of a Guild the viewer can't see isn't named. */
  placeFor(viewer: SimPlayer, areaId: string | undefined, facts: AccessFacts = this.facts(viewer)): string {
    if (areaId?.startsWith("hall:") && !canSeeGuild(facts, areaId.slice(5))) return "in a Guild Hall";
    return this.placeName(areaId);
  }

  /** Entities name a Player's Guild only while every member may see it; re-tag after a change. */
  private retag(players: Iterable<SimPlayer>): void {
    for (const p of players) {
      const e = this.areas.get(p.areaId)?.entities.get(p.id);
      if (e?.kind === "player") e.guild = this.publicGuild(p.guild);
    }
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
    const me: CharacterEntity = { id: p.id, kind: "player", x: spot.x, y: spot.y, name: p.name, cls: p.cls, appearance: p.appearance, guild: this.publicGuild(p.guild), view: "front", flip: false, pose: "idle", vx: 0, vy: 0, ...(p.buffUntil > this.time ? { buff: "loot" as const, buffUntil: p.buffUntil } : {}), ...(this.busyHolds(p.busyUntil) ? { busy: p.busyUntil } : {}), ...(p.voice !== "off" ? { voice: p.voice } : {}) };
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
    p.room = "";
    me.sealed = p.sealed || undefined;
    // Foyer visitors get the Foyer's channel: a Guild's own Hall chat and its history stay with its members.
    // A War_Room has its own channel for both Guilds (Requirement 31.2).
    this.setChannel(p, kind === "crypt" ? `#${id}/lobby` : kind === "hall" ? (visitor ? `#${id}-foyer` : `#${id}-hall`) : kind === "tavern" ? "#tavern" : kind === "warroom" ? `#war-${id}` : `#${id}-forest`);
    // Real Realms get Familiars from the Familiar_Bridge (Layer 4), not the demo brain.
    if (this.world.isDemo) p.familiar.onArea(a, spot);
    if (kind === "forest") {
      this.syncForest(id);
      this.notify(p.id, { kind: "hunt", hunt: this.huntInfo(id) });
    }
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
          ? "You can't enter that Crypt: you don't have access to it."
          : ref.kind === "forest"
            ? "Only Guild members can enter this Guild's Haunted Forest."
            : ref.kind === "warroom"
              ? "Only members of the two allied Guilds can enter this War Room."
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
    // Into a War_Room by the door of the Hall you came from; back out by the same door.
    if (kind === "warroom") return hereKind === "hall" ? `from:hall:${hereId}` : "from:waystone";
    if (kind === "hall" && hereKind === "warroom") return `from:warroom:${hereId}`;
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
      this.cards.knock(p, guildId);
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
    if (ref.kind === "crypt" && (p.visitor || !canEnter(this.facts(p), ref))) {
      // Bounce them back so they don't keep hitting the Portal, without naming what is behind it.
      this.travelDenied(p, canEnter(this.facts(p), ref) ? "Visitors stay in the Foyer. Use the Realm Map to enter that Crypt." : "That Portal is locked: you don't have access. You can ask its Keeper.");
      return;
    }
    if (ref.kind === "hall" && kind === "warroom") {
      // A War_Room's door leads to that Guild's Hall for its members, and home for the other side.
      this.travel(p, { kind: "hall", id: p.guilds.includes(ref.id) ? ref.id : "home" });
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
    if (a.layout.kind !== "tavern" || !p.encounters || p.sealed) return;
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
      const other = e.kind === "player" ? this.players.get(e.id) : undefined;
      if (e.kind === "player") {
        // An Encounter is offered to both people of a pair (Requirement 12.2): the other Player
        // must be free, past their own entry delay, and outside their own cooldown for us.
        if (!other?.encounters || other.sealed || other.encounterWith) continue;
        if (t - other.enteredAt < CONFIG.encounterEntryDelayMs / 1000) continue;
        if ((other.encounterSeen.get(p.id) ?? -1e9) > t - CONFIG.encounterCooldownMs / 1000) continue;
      }
      p.encounterSeen.set(e.id, t);
      p.encounterWith = e.id;
      const guild = this.guildOf(e.guild)?.name ?? e.guild;
      this.notify(p.id, { kind: "encounter", encounter: { personId: e.id, name: e.name, guild, cls: e.cls, appearance: e.appearance } });
      e.bubble = { kind: "dots", until: t + 3 };
      if (other) {
        other.encounterSeen.set(p.id, t);
        other.encounterWith = p.id;
        this.notify(other.id, { kind: "encounter", encounter: { personId: p.id, name: me.name, guild: this.guildOf(me.guild)?.name ?? me.guild, cls: me.cls, appearance: me.appearance } });
        me.bubble = { kind: "dots", until: t + 3 };
      }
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
    this.postChat(a.id, "#tavern", { from: person.name, body: line.body, tone: "person" });
  }

  private checkSpikes(p: SimPlayer, me: CharacterEntity, a: AreaState, dt: number): void {
    if (a.layout.kind !== "crypt") return;
    p.spikeTick -= dt;
    let onSpike = false;
    for (const e of a.entities.values()) if (e.kind === "spike" && Math.abs(e.x - me.x) < 0.45 && Math.abs(e.y - me.y) < 0.45) onSpike = true;
    if (onSpike && p.spikeTick <= 0 && p.buffUntil > this.time) {
      // A Loot_Buff: the spikes don't take HP (Requirement 30.2).
      p.spikeTick = 2;
      this.areaFx(a.id, "sparkle", me.x, me.y, "Loot shield!");
    } else if (onSpike && p.spikeTick <= 0) {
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
    if (a.layout.kind === "tavern") this.setChannel(p, "#tavern");
  }

  /** The seats of a Table someone sits on, as tiles. */
  private takenSeats(a: AreaState, zone: Zone): Set<string> {
    const taken = new Set<string>();
    for (const e of a.entities.values()) if ((e.kind === "npc" || e.kind === "player") && e.seat?.zone === zone.id) taken.add(`${Math.floor(e.x)},${Math.floor(e.y)}`);
    return taken;
  }

  private freeSeat(a: AreaState, zone: Zone): NonNullable<Zone["seats"]>[number] | undefined {
    const taken = this.takenSeats(a, zone);
    return zone.seats?.find((s) => !taken.has(`${Math.floor(s.x)},${Math.floor(s.y)}`));
  }

  private sit(p: SimPlayer, me: CharacterEntity, a: AreaState, zoneId: string): void {
    const zone = a.layout.zones.find((z) => z.id === zoneId && z.kind === "table");
    if (!zone) return;
    if (Math.hypot(me.x - (zone.i + zone.w / 2), me.y - (zone.j + zone.d / 2)) > Math.max(zone.w, zone.d) + 1.5) return;
    const seat = this.freeSeat(a, zone);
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
    this.snap(p, me);
    // Tavern Tables have their own channels; the war table stays on the War_Room's (its id is the same in every War_Room).
    if (a.layout.kind === "tavern") this.setChannel(p, `#${zone.id}`);
    this.notify(p.id, { kind: "chat", channel: p.channel, from: "RepoRealm", body: `You sit at ${zone.label}. Topic: ${a.topics.get(zone.id) ?? zone.topic ?? "open"}. Voice joins at full volume for everyone at this Table.`, tone: "system" });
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
    if (Math.hypot(other.x - me.x, other.y - me.y) > CONFIG.highFiveRange) {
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
    // Both chose high-five within 3 s, standing close: a joint high-five (Requirement 12.5).
    const op = other.kind === "player" ? this.players.get(other.id) : undefined;
    const joint = !!op && op.highFiveWith === p.id && t - op.highFiveAt <= CONFIG.jointHighFiveMs / 1000 && Math.hypot(other.x - me.x, other.y - me.y) <= 1.5;
    p.highFiveWith = other.id;
    p.highFiveAt = t;
    if (joint && op) {
      op.highFiveWith = undefined;
      p.highFiveWith = undefined;
      this.areaFx(a.id, "highfive", (me.x + other.x) / 2, (me.y + other.y) / 2, "DOUBLE HIGH FIVE!");
      this.areaFx(a.id, "sparkle", (me.x + other.x) / 2, (me.y + other.y) / 2);
      this.notify(p.id, { kind: "toast", text: `Double high-five with ${other.name}!`, icon: "star" });
      this.notify(op.id, { kind: "toast", text: `Double high-five with ${me.name}!`, icon: "star" });
      return;
    }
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
    if (changes) this.recordNews(ghostNews(repo, changes, this.crierNow()));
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
      if (claimant) {
        this.award(claimant, CONFIG.XP_GHOST, "Ghost banished");
        this.huntScore(repo, claimant.id);
      }
      if (r.claimantId) for (const g of this.guildsOfRepo(repo)) this.notice(g.id, `${claimant?.name ?? "Someone"} banished a Ghost in ${repo}: ${shortTest(r.testId)}`);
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
    const ghost = entityId.startsWith("ghost:");
    this.notify(p.id, { kind: "toast", text: ghost ? "Ghost claimed. Fix the test and save to banish it." : "Gremlin claimed. Close the issue on GitHub to defeat it.", icon: "flag" });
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

  /* ================= Host commands: Gremlins, Liches, XP (persistent Realms) ================= */

  /** Guilds whose Crypts include this repository. */
  private guildsOfRepo(repo: string): WorldGuild[] {
    return this.world.guilds.filter((g) => g.repos.includes(repo));
  }

  /** Host command: a repository's open issues are now exactly `open` (Requirement 7.1). */
  setRepoIssues(repo: string, open: IssueRec[], changes?: GremlinChanges, closers?: Map<number, string>): void {
    if (changes) this.recordNews(gremlinNews(repo, changes, this.crierNow()));
    const areaId = `crypt:${repo}`;
    const before = new Map([...this.issues].filter(([, i]) => i.repo === repo));
    for (const k of before.keys()) this.issues.delete(k);
    for (const r of open) this.issues.set(`${repo}#${r.number}`, { repo, number: r.number, title: r.title, labels: r.labels, room: r.roomHint, url: r.url, claimant: r.claimantId });
    const area = this.areas.get(areaId);
    const oldPos = new Map([...(area?.entities.values() ?? [])].filter((e) => e.kind === "gremlin").map((e) => [e.id, { x: e.x, y: e.y }]));
    this.syncCryptEnemies(repo);
    this.syncClaims(`gremlin:${repo}#`, (id) => {
      const e = this.issues.get(id.slice(8));
      return e?.claimant;
    });
    const readers = this.readers(repo);
    for (const r of changes?.opened ?? []) {
      const e = area?.entities.get(`gremlin:${repo}#${r.number}`);
      for (const p of readers) this.notify(p.id, { kind: "toast", text: `A Gremlin crept into ${(e as GremlinEntity | undefined)?.room || "the Lobby"}: #${r.number} ${r.title}`, icon: "gremlin" });
      if (e) this.areaFx(areaId, "teleport", e.x, e.y);
    }
    for (const r of changes?.closed ?? []) {
      const at = oldPos.get(`gremlin:${repo}#${r.number}`);
      if (at) this.areaFx(areaId, "banish", at.x, at.y, "Gremlin defeated!");
      const closer = closers?.get(r.number);
      for (const p of readers) this.notify(p.id, { kind: "toast", text: `Gremlin #${r.number} defeated: the issue was closed${closer ? ` by ${this.players.get(closer)?.name ?? "a teammate"}` : ""}.`, icon: "gremlin" });
      if (closer) this.huntScore(repo, closer);
    }
    void before;
    this.syncForestAll();
    this.broadcastCounts();
  }

  /** Host command: a repository's active Merge_Liches (Requirement 8). */
  setRepoLiches(repo: string, active: PrRec[], changes?: LichChanges): void {
    if (changes) this.recordNews(lichNews(repo, changes, this.crierNow()));
    const areaId = `crypt:${repo}`;
    const keep = new Set<string>();
    for (const pr of active) {
      const id = `lich:${repo}#${pr.number}`;
      keep.add(id);
      const failing = pr.failing ?? [];
      const prev = this.liches.get(id);
      if (prev) Object.assign(prev, { title: pr.title, hp: pr.hp, maxHp: pr.maxHp, failing, url: pr.url || undefined });
      else this.liches.set(id, { id, kind: "lich", x: 0, y: 0, repo, pr: pr.number, title: pr.title, hp: pr.hp, maxHp: pr.maxHp, failing, ...(pr.url ? { url: pr.url } : {}) });
    }
    const gone = new Map<string, LichEntity>();
    for (const [id, l] of this.liches) if (l.repo === repo && !keep.has(id)) gone.set(id, l);
    for (const id of gone.keys()) this.liches.delete(id);
    const a = this.areas.get(areaId);
    if (a) this.placeLich(a);
    const readers = this.readers(repo);
    const vault = a?.layout.zones.find((z) => z.kind === "vault");
    for (const pr of changes?.summoned ?? []) {
      const l = this.liches.get(`lich:${repo}#${pr.number}`);
      for (const p of readers) this.notify(p.id, { kind: "toast", text: `PR #${pr.number} has ${pr.hp} failing tests. The Merge Lich seals the Vault of ${repo}.`, icon: "lich" });
      if (l) this.areaFx(areaId, "teleport", l.x, l.y);
    }
    for (const d of changes?.damaged ?? []) {
      const l = this.liches.get(`lich:${repo}#${d.pr}`) ?? gone.get(`lich:${repo}#${d.pr}`);
      if (l) this.areaFx(areaId, "hit", l.x, l.y, `-${d.amount}`);
      for (const p of readers) this.notify(p.id, { kind: "toast", text: `The Merge Lich of PR #${d.pr} takes ${d.amount} damage (${d.hp}/${d.maxHp} HP)`, icon: "lich" });
    }
    for (const pr of changes?.defeated ?? []) {
      if (vault) this.areaFx(areaId, "vault", vault.i + 1.5, vault.j + 0.5, "The Vault opens!");
      for (const p of readers) this.notify(p.id, { kind: "toast", text: `PR #${pr.number} is green. The Merge Lich falls and the Vault opens!`, icon: "star" });
      for (const g of this.guildsOfRepo(repo)) this.notice(g.id, `${g.name} defeated the Merge Lich of ${repo} PR #${pr.number}`);
    }
    for (const pr of changes?.dismissed ?? []) for (const p of readers) this.notify(p.id, { kind: "toast", text: `PR #${pr.number} was closed. Its Merge Lich fades away.`, icon: "lich" });
    this.broadcastCounts();
  }

  /* ================= Town_Crier (Requirement 46) ================= */

  /** News of the last day: repositories, kinds, and times, never people. The host persists its own copy. */
  private crierNews: CrierEvent[] = [];

  /** The time news is dated by: the host's clock, or the demo's fixed day without one. */
  private crierNow(): number {
    return this.clock?.() ?? DEMO_NOW + this.time * 1000;
  }

  /** Host command: the stored news (on load). */
  loadCrier(events: readonly CrierEvent[]): void {
    this.crierNews = [...events];
  }

  private recordNews(events: readonly CrierEvent[]): void {
    if (events.length === 0) return;
    const now = this.crierNow();
    this.crierNews = [...this.crierNews, ...events].filter((e) => inCrierWindow(e.at, now, CONFIG.crierWindowMs)).slice(-CRIER_KEPT);
  }

  /** Each Guild's digest for one viewer: Guilds they can see, over the repositories they can read. */
  private crier(p: SimPlayer): GuildDigest[] {
    const facts = this.facts(p);
    const now = this.crierNow();
    return this.world.guilds
      .filter((g) => canSeeGuild(facts, g.id))
      .flatMap((g) => {
        const repos = this.portalRepos(g).filter((r) => this.canRead(p, r));
        if (repos.length === 0) return [];
        return [{ guildId: g.id, guildName: g.name, color: g.color, mine: p.guilds.includes(g.id), digest: digest({ events: this.crierNews, repos, creatures: (r) => this.creaturesOf(r), now, windowMs: CONFIG.crierWindowMs }) }];
      })
      .sort((a, b) => Number(b.guildId === p.guild) - Number(a.guildId === p.guild) || Number(b.mine) - Number(a.mine) || a.guildName.localeCompare(b.guildName));
  }

  /* ================= The company (Requirements 51–53) ================= */

  /** Each Guest's own copy of the demo company, gone with them. */
  private demoCompanies = new Map<string, CompanyState>();

  private companyOf(p: SimPlayer): CompanyState | null {
    if (!this.world.isDemo) return p.isGuest ? null : (this.world.company ?? null);
    let s = this.demoCompanies.get(p.id);
    if (!s) this.demoCompanies.set(p.id, (s = demoCompany({ id: p.id, name: p.name })));
    return s;
  }

  private companyNow(): number {
    return this.clock ? this.clock() : this.time * 1000;
  }

  private companyFor(p: SimPlayer): CompanyView | null {
    const s = this.companyOf(p);
    return s && { ...companyView(s, p.id, p.readable, this.companyNow()), ...(this.world.isDemo ? { sandbox: true } : {}) };
  }

  private companySeq = 0;

  private changeCompany(p: SimPlayer, change: CompanyChange): void {
    if (p.isGuest && !this.world.isDemo) return;
    // A repository the Player can't read gets the same answer as one that doesn't exist. In company mode
    // a repository in no Project is nobody's yet, and placing it is how it opens (Requirement 60.2).
    if (change.t === "repo:set" && change.projectId !== null && this.world.company?.mode !== "company" && !this.canRead(p, change.repo)) return this.notify(p.id, { kind: "toast", text: "You can't change that.", icon: "door" });
    if (!this.world.isDemo) {
      this.outbox.push({ to: "host", event: { kind: "company", playerId: p.id, change } });
      return;
    }
    const r = applyCompany(this.companyOf(p)!, p.id, change, { now: this.companyNow(), newId: `demo${++this.companySeq}`, githubLevel: "admin" });
    if (!r.ok) return this.notify(p.id, { kind: "toast", text: r.why, icon: "door" });
    this.demoCompanies.set(p.id, r.state);
    if (change.t === "invite:create") {
      const t = r.state.teams[change.guildId]!;
      this.notify(p.id, { kind: "invite", code: "demo", guildName: t.name, login: change.login?.trim() || null });
    }
    this.notify(p.id, { kind: "company" });
  }

  /* ================= Creatures (Requirement 43) ================= */

  creaturesOf(repo: string): Creatures {
    return this.creatures.get(repo) ?? NO_CREATURES;
  }

  /** Host command: a repository's creatures are now exactly these. `quiet`: the Realm just loaded. */
  setRepoCreatures(repo: string, creatures: Creatures, opts: { quiet?: boolean } = {}): void {
    const before = this.creaturesOf(repo);
    this.creatures.set(repo, creatures);
    const halls = new Set(this.guildsOfRepo(repo).map((g) => `hall:${g.id}`));
    for (const p of this.players.values()) if (halls.has(p.areaId) || p.areaId === `crypt:${repo}`) this.notify(p.id, { kind: "creatures", creatures: this.creaturesIn(p, p.areaId) });
    this.sendPortals();
    if (opts.quiet) return;
    // A new Headless_Horseman or Banshee is news for the Keeper, when they are online (Requirement 50.4).
    const known = new Set(before.horsemen.map((h) => h.pr));
    const keeper = this.keeperOf(repo);
    const fresh = creatures.horsemen.filter((h) => !known.has(h.pr));
    if (!keeper || !this.players.has(keeper.id)) return;
    if (creatures.banshee && !before.banshee) this.notify(keeper.id, { kind: "toast", text: `A Banshee wails in ${repo}: the latest checks on main failed.`, icon: "lich" });
    if (fresh.length === 0) return;
    const which = fresh.length === 1 ? `PR #${fresh[0]!.pr}` : `${fresh.length} pull requests`;
    this.notify(keeper.id, { kind: "toast", text: `A Headless Horseman rides for ${repo}: ${which} ${fresh.length === 1 ? "waits" : "wait"} for a review.`, icon: "flag" });
  }

  /** The health of the Crypts behind a Hall's Portals that one viewer can read (Requirement 45.2). */
  private portalsIn(p: SimPlayer, areaId: string, tally: Map<string, Counts> = this.repoCounts()): Record<string, PortalHealth> {
    const g = areaId.startsWith("hall:") ? this.guildOf(areaId.slice(5)) : undefined;
    const out: Record<string, PortalHealth> = {};
    for (const repo of g ? this.portalRepos(g) : []) {
      if (!this.canRead(p, repo)) continue;
      const t = tally.get(repo);
      out[repo] = (t && t.ghosts + t.gremlins + t.liches + t.spikes > 0) || this.creaturesOf(repo).banshee ? "haunted" : "clean";
    }
    return out;
  }

  /** Tell everyone in a Hall whose Portals changed their glow. */
  private sendPortals(): void {
    let tally: Map<string, Counts> | null = null;
    for (const p of this.players.values()) {
      if (!p.areaId.startsWith("hall:")) continue;
      const portals = this.portalsIn(p, p.areaId, (tally ??= this.repoCounts()));
      const key = JSON.stringify(portals);
      if (key === p.portals) continue;
      p.portals = key;
      this.notify(p.id, { kind: "portals", portals });
    }
  }

  /** An Area's creatures as one viewer may see them: those of repositories they can read. */
  private creaturesIn(p: SimPlayer, areaId: string): AreaCreatures {
    const [kind, id] = areaId.split(/:(.*)/s) as [string, string];
    const g = kind === "hall" ? this.guildOf(id) : undefined;
    const repos = (g ? this.portalRepos(g) : kind === "crypt" ? [id] : []).filter((r) => this.canRead(p, r));
    const refs = (pick: (c: Creatures) => Creatures["horsemen"]) => repos.flatMap((repo) => pick(this.creaturesOf(repo)).map((x) => ({ repo, pr: x.pr, title: x.title, url: x.url })));
    // A Hall draws no creature, but its Portals say which Crypts have one (Requirement 55.2).
    return { horsemen: refs((c) => c.horsemen), mummies: refs((c) => c.mummies), banshee: kind === "crypt" && repos.some((r) => this.creaturesOf(r).banshee), ...(kind === "hall" ? { bansheeIn: repos.filter((r) => this.creaturesOf(r).banshee) } : {}) };
  }

  /** Keep each Player's claimed set in step with what the records say. */
  private syncClaims(prefix: string, claimantOf: (entityId: string) => string | undefined): void {
    const ids = new Set<string>();
    for (const a of this.areas.values()) for (const e of a.entities.values()) if (e.id.startsWith(prefix)) ids.add(e.id);
    for (const k of this.issues.keys()) if (`gremlin:${k}`.startsWith(prefix)) ids.add(`gremlin:${k}`);
    for (const p of this.players.values()) {
      let dirty = false;
      for (const id of [...p.claimed])
        if (id.startsWith(prefix) && claimantOf(id) !== p.id) {
          p.claimed.delete(id);
          dirty = true;
        }
      for (const id of ids)
        if (claimantOf(id) === p.id && !p.claimed.has(id)) {
          p.claimed.add(id);
          dirty = true;
        }
      if (dirty) this.notify(p.id, { kind: "self", claimed: [...p.claimed] });
    }
  }

  /** Host command: a Player's XP total after ledger awards (Requirement 10.3). */
  setXp(playerId: string, total: number, added: XpAward[] = []): void {
    const p = this.players.get(playerId);
    if (!p) return;
    p.xp = total;
    this.notify(p.id, { kind: "self", xp: total });
    for (const a of added) this.notify(p.id, { kind: "toast", text: `+${a.amount} XP · ${a.reason}`, icon: "xp" });
  }

  /** Host command (or the demo directly): a trophy joins a Guild's wall. */
  addTrophy(guildId: string, title: string): void {
    const g = this.guildOf(guildId);
    if (!g) return;
    if (!g.trophies.includes(title)) g.trophies = [...g.trophies, title];
    for (const p of this.players.values()) if (p.guilds.includes(guildId)) this.notify(p.id, { kind: "toast", text: `Trophy: ${this.trophiesFor(this.facts(p), [title])[0]} added to the ${g.name} trophy wall`, icon: "star" });
  }

  /** A win for the notice board. Persistent Realms record it through the Event_Queue first. */
  notice(guildId: string, text: string): void {
    if (this.persistent) this.outbox.push({ to: "host", event: { kind: "notice", guildId, text } });
    else this.pushNotice({ id: `n${++this.idSeq}`, guildName: this.guildOf(guildId)?.name ?? guildId, text }, guildId);
  }

  private noticeGuild = new Map<string, string>();

  /** Host command: show a recorded notice. */
  pushNotice(n: Notice, guildId: string): void {
    this.notices = [n, ...this.notices.filter((x) => x.id !== n.id)].slice(0, CONFIG.noticeLimit);
    this.noticeGuild.set(n.id, guildId);
  }

  private trophy(guildId: string, title: string): void {
    if (this.persistent) this.outbox.push({ to: "host", event: { kind: "trophy", guildId, title } });
    else this.addTrophy(guildId, title);
  }

  /* ================= Chat (Requirement 11) ================= */

  /** Host command (or the demo directly): a chat message goes to its channel's listeners and history. */
  postChat(areaId: string, channel: string, line: ChatLine, speakerId?: string): void {
    const log = this.chatLog.get(channel) ?? [];
    log.push(line);
    if (log.length > CONFIG.chatHistory) log.splice(0, log.length - CONFIG.chatHistory);
    this.chatLog.set(channel, log);
    if (speakerId) {
      const a = this.areas.get(areaId);
      const me = a?.entities.get(speakerId);
      if (me && (me.kind === "player" || me.kind === "npc")) me.bubble = { kind: "dots", until: this.time + 3 };
    }
    for (const p of this.players.values()) if (p.areaId === areaId && p.channel === channel) this.notify(p.id, { kind: "chat", channel, from: line.from, body: line.body, tone: line.tone });
  }

  /** Host command: history read from the database at start-up. */
  loadChat(channel: string, lines: ChatLine[]): void {
    this.chatLog.set(channel, lines.slice(-CONFIG.chatHistory));
  }

  private setChannel(p: SimPlayer, channel: string): void {
    if (p.channel === channel) return;
    p.channel = channel;
    this.notify(p.id, { kind: "channel", channel });
    this.notify(p.id, { kind: "history", channel, lines: [...(this.chatLog.get(channel) ?? [])] });
  }

  private chat(p: SimPlayer, body: string): void {
    const text = body.trim().slice(0, CONFIG.chatMaxLen);
    if (!text) return;
    // Rate limit per Player (Requirement 11.2).
    p.chatTimes = p.chatTimes.filter((t) => t > this.time - CONFIG.chatWindowMs / 1000);
    if (p.chatTimes.length >= CONFIG.chatBurst) {
      this.notify(p.id, { kind: "toast", text: "Slow down: a few messages at a time.", icon: "chat" });
      return;
    }
    p.chatTimes.push(this.time);
    if (this.persistent) this.outbox.push({ to: "host", event: { kind: "chat", playerId: p.id, areaId: p.areaId, channel: p.channel, body: text } });
    else this.postChat(p.areaId, p.channel, { from: p.name, body: text, tone: "person" }, p.id);
  }

  /** The Crypt Room the Player stands in, as a channel (`#repo/room`). */
  private roomChannel(p: SimPlayer, me: CharacterEntity, a: AreaState): void {
    if (a.layout.kind !== "crypt") return;
    const room = a.layout.rooms.find((r) => me.x >= r.i && me.x < r.i + r.w && me.y >= r.j && me.y < r.j + r.d);
    if (!room || room.id === p.room) return;
    p.room = room.id;
    this.setChannel(p, `#${a.id.slice(6)}/${room.id || "lobby"}`);
  }

  /* ================= Proximity voice (Requirement 25) ================= */

  /**
   * Join or leave voice, or mute. Guests get no voice (Requirement 25.2); what the Player says
   * never reaches the simulation, which only pairs people and sets volumes.
   */
  private setVoice(p: SimPlayer, me: CharacterEntity, state: SimPlayer["voice"]): void {
    if (p.isGuest) {
      if (state !== "off") this.notify(p.id, { kind: "toast", text: "Voice is for signed-in Players.", icon: "chat" });
      return;
    }
    if (p.voice === state) return;
    p.voice = state;
    me.voice = state === "off" ? undefined : state;
    // Leaving voice ends a private call.
    if (state === "off") this.endCall(p, "hung up");
    // Pair at once rather than on the next pass.
    this.nextVoice = this.time;
  }

  /**
   * Recompute everyone's voice peers (Requirement 25.1): the same Area and Room, or the same
   * Table, the 6 nearest within 10 tiles (dropping at 11.5), symmetric. Sealed Players and
   * Guests have none. A Player hears about it only when the set or a volume step changes.
   */
  private tickVoice(): void {
    this.checkCalls();
    const people: VoiceParticipant[] = [];
    for (const p of this.players.values()) {
      if (p.voice === "off" || p.isGuest || p.sealed) continue;
      const me = this.areas.get(p.areaId)?.entities.get(p.id);
      if (me?.kind !== "player") continue;
      // A private call is a room of two: they hear only each other, at full volume, and nobody hears them.
      const group = p.call ? `call:${p.call.id}` : me.seat ? `${p.areaId}|table:${me.seat.zone}` : `${p.areaId}|${p.channel}`;
      people.push({ id: p.id, name: p.name, group, table: !!p.call || !!me.seat, x: me.x, y: me.y });
    }
    const prev = new Map<string, Map<string, number>>();
    for (const p of this.players.values()) if (p.voicePeers.length) prev.set(p.id, new Map(p.voicePeers.map((q) => [q.id, q.gain])));
    const next = selectVoicePeers(people, prev);
    for (const p of this.players.values()) {
      const peers = next.get(p.id) ?? [];
      if (!voicePeersChanged(p.voicePeers, peers)) continue;
      p.voicePeers = peers;
      this.notify(p.id, { kind: "voice", peers });
    }
  }

  /* ================= Private calls (Requirement 65) ================= */

  private callSeq = 0;

  /** Both agreed: the two of them hear only each other until one hangs up, walks away, or leaves. */
  startCall(a: SimPlayer, b: SimPlayer): boolean {
    const ma = this.areas.get(a.areaId)?.entities.get(a.id);
    const mb = this.areas.get(b.areaId)?.entities.get(b.id);
    if (!ma || !mb || a.areaId !== b.areaId || a.sealed || b.sealed || a.isGuest || b.isGuest) return false;
    if (Math.hypot(ma.x - mb.x, ma.y - mb.y) > CONFIG.callEndRange) return false;
    this.endCall(a, "hung up");
    this.endCall(b, "hung up");
    const id = `c${++this.callSeq}`;
    for (const [p, other, me] of [[a, b, ma], [b, a, mb]] as const) {
      p.call = { with: other.id, id, since: this.time };
      (me as CharacterEntity).call = true;
      this.notify(p.id, { kind: "call", with: { id: other.id, name: other.name }, since: Date.now() });
    }
    this.nextVoice = this.time;
    return true;
  }

  /** End a Player's call, and the other side's. `why` is said to the other side. */
  endCall(p: SimPlayer, why: "hung up" | "walked away" | "left" | "sealed"): void {
    if (!p.call) return;
    const other = this.players.get(p.call.with);
    for (const q of [p, other]) {
      if (!q?.call) continue;
      q.call = null;
      const me = this.areas.get(q.areaId)?.entities.get(q.id) as CharacterEntity | undefined;
      if (me) delete me.call;
      this.notify(q.id, { kind: "call", with: null });
    }
    const words = { "hung up": "hung up", "walked away": "walked too far away", left: "left", sealed: "went into a Sealed Chamber" }[why];
    if (other) this.notify(other.id, { kind: "toast", text: `Private call ended: ${p.name} ${words}.`, icon: "chat" });
    if (why === "walked away") this.notify(p.id, { kind: "toast", text: "Private call ended: you walked too far away.", icon: "chat" });
    this.nextVoice = this.time;
  }

  /** Calls end when the two are in different places, too far apart, or one is sealed. */
  private checkCalls(): void {
    for (const p of this.players.values()) {
      if (!p.call) continue;
      const other = this.players.get(p.call.with);
      if (!other?.call) {
        this.endCall(p, "left");
        continue;
      }
      if (p.sealed) {
        this.endCall(p, "sealed");
        continue;
      }
      const a = this.areas.get(p.areaId)?.entities.get(p.id);
      const b = this.areas.get(other.areaId)?.entities.get(other.id);
      if (!a || !b || p.areaId !== other.areaId || Math.hypot(a.x - b.x, a.y - b.y) > CONFIG.callEndRange) this.endCall(p, "walked away");
    }
  }

  /** Whether two Players are voice peers right now: the only pairs the Server relays signalling between. */
  voicePeer(a: string, b: string): boolean {
    const pa = this.players.get(a);
    const pb = this.players.get(b);
    if (!pa || !pb || a === b || pa.isGuest || pb.isGuest) return false;
    return pa.voicePeers.some((q) => q.id === b) && pb.voicePeers.some((q) => q.id === a);
  }

  /* ================= Social (Requirements 12, 13) ================= */

  private newId(prefix: string): string {
    return `${prefix}${++this.idSeq}`;
  }

  /**
   * Put a Player beside a spot in another Area, if `canEnter` lets them in at this moment.
   * Someone visiting another Guild's Hall arrives in its Foyer, never past the velvet rope.
   */
  placeNear(p: SimPlayer, areaId: string, x: number, y: number): boolean {
    const [kind, key] = areaId.split(":") as [AreaRef["kind"], string];
    const member = kind !== "hall" || p.guilds.includes(key);
    if (!this.hasArea(areaId) || !canEnter(this.facts(p), { kind, id: key, foyer: !member })) {
      // Never which repository: the Player may not know it exists.
      const why = kind === "hall" ? "That Guild's Foyer isn't open to you." : kind === "warroom" ? "Only members of the two allied Guilds can enter that War Room." : kind === "forest" ? "Only Guild members can enter that Haunted Forest." : "You don't have access.";
      this.notify(p.id, { kind: "toast", text: `You can't go there: ${why}`, icon: "door" });
      return false;
    }
    const a = this.area(areaId);
    const grid = !member && a.visitorGrid ? a.visitorGrid : a.layout;
    const foyer = member ? undefined : a.layout.zones.find((z) => z.kind === "foyer");
    const inFoyer = !foyer || (x >= foyer.i && x < foyer.i + foyer.w && y >= foyer.j && y < foyer.j + foyer.d);
    const spot = inFoyer ? nearestFree(grid, x + 1, y + 0.5) : (a.layout.arrivals["from:foyer"] ?? a.layout.spawn);
    this.place(p, areaId, "from:waystone", !member, spot);
    return true;
  }

  /* ================= Keepers (Requirement 50) ================= */

  /** Whether a Player can read a repository right now, as `canEnter` says. */
  canRead(p: SimPlayer, repo: string): boolean {
    return Object.hasOwn(this.world.repos, repo) && canEnter(this.facts(p), { kind: "crypt", id: repo });
  }

  /** A Crypt's Keeper, unless the world knows they can't read it (any more). */
  keeperOf(repo: string): KeeperInfo | null {
    const k = Object.hasOwn(this.world.repos, repo) ? this.world.repos[repo]!.keeper : undefined;
    if (!k) return null;
    const online = this.players.get(k.id);
    if (online) return this.canRead(online, repo) ? k : null;
    if (!this.world.isDemo) return k;
    const cast = this.people.get(k.id);
    return cast && canEnter(this.castFacts(cast), { kind: "crypt", id: repo }) ? k : null;
  }

  /** The repositories of a Guild's Portals, in order. */
  private portalRepos(g: WorldGuild): string[] {
    return portalOrder(g.repos.filter((r) => Object.hasOwn(this.world.repos, r)).map((repo) => ({ repo }))).map((x) => x.repo);
  }

  /** The Crypt a place names for one viewer: its repository if they can read it, or a Portal of a Hall or Foyer they may enter. */
  private cryptAt(p: SimPlayer, place: string): { repo: string; readable: boolean } | null {
    if (this.canRead(p, place)) return { repo: place, readable: true };
    const m = /^private\/(.+)\/(\d{1,4})$/.exec(place);
    const g = m && this.guildOf(m[1]!);
    if (!g || (p.areaId !== `hall:${g.id}` && !canEnter(this.facts(p), { kind: "hall", id: g.id, foyer: !p.guilds.includes(g.id) }))) return null;
    const repo = this.portalRepos(g)[Number(m[2])];
    return repo ? { repo, readable: this.canRead(p, repo) } : null;
  }

  /** The Keepers shown in an Area, by place: a Hall's Portals, or the Crypt itself. */
  private keepersIn(p: SimPlayer, areaId: string): Record<string, KeeperInfo> {
    const [kind, id] = areaId.split(/:(.*)/s) as [string, string];
    const out: Record<string, KeeperInfo> = {};
    const g = kind === "hall" ? this.guildOf(id) : undefined;
    if (g) {
      this.portalRepos(g).forEach((repo, k) => {
        const keeper = this.keeperOf(repo);
        if (keeper) out[this.canRead(p, repo) ? repo : privateCryptId(g.id, k)] = keeper;
      });
    } else if (kind === "crypt" && this.canRead(p, id)) {
      const keeper = this.keeperOf(id);
      if (keeper) out[id] = keeper;
    }
    return out;
  }

  private sendKeepers(): void {
    for (const p of this.players.values()) if (/^(hall|crypt):/.test(p.areaId)) this.notify(p.id, { kind: "keepers", keepers: this.keepersIn(p, p.areaId) });
  }

  private maySetKeeper(p: SimPlayer, repo: string): boolean {
    return Object.hasOwn(this.world.repos, repo) && canSetKeeper(this.facts(p), { guildmasterOf: p.guildmasterOf, realmAdmin: p.admin }, repo, this.guildsOfRepo(repo).map((g) => g.id));
  }

  private keeperView(p: SimPlayer, place: string): KeeperView | null {
    const c = this.cryptAt(p, place);
    if (!c) return null;
    const keeper = this.keeperOf(c.repo);
    return {
      place: c.readable ? c.repo : place,
      label: c.readable ? c.repo : PRIVATE_REPO,
      locked: !c.readable,
      keeper,
      mine: keeper?.id === p.id,
      canAsk: !!keeper && this.cards.canJoin(p, keeper.id),
      canSet: this.maySetKeeper(p, c.repo),
    };
  }

  /** "Ask the Keeper": a Join_Card, also from someone who can't read the repository. It opens nothing. */
  private askKeeper(p: SimPlayer, place: string): void {
    const c = this.cryptAt(p, place);
    const keeper = c && this.keeperOf(c.repo);
    if (!keeper) return this.notify(p.id, { kind: "toast", text: "That Crypt has no Keeper to ask.", icon: "door" });
    if (keeper.id === p.id) return this.notify(p.id, { kind: "toast", text: "You're its Keeper.", icon: "star" });
    if (!this.players.has(keeper.id) && !this.castSpot(keeper.id)) return this.notify(p.id, { kind: "toast", text: `${keeper.name}, its Keeper, isn't online right now.`, icon: "chat" });
    this.cards.join(p, keeper.id, { repo: c.repo, access: !c.readable });
  }

  /** Who could be a Demo_Realm Crypt's Keeper: the cast and Players who can read it. */
  private demoKeepers(repo: string): KeeperInfo[] {
    const ref: AreaRef = { kind: "crypt", id: repo };
    return [...this.world.people.filter((x) => canEnter(this.castFacts(x), ref)).map(castKeeper), ...this.readers(repo).map((q) => ({ id: q.id, name: q.name, cls: q.cls, appearance: q.appearance }))];
  }

  private listKeepers(p: SimPlayer, repo: string): void {
    if (!this.maySetKeeper(p, repo)) return;
    if (this.persistent) this.outbox.push({ to: "host", event: { kind: "keeper-list", playerId: p.id, repo } });
    else this.notify(p.id, { kind: "keeper:list", repo, people: this.demoKeepers(repo) });
  }

  private setKeeper(p: SimPlayer, repo: string, keeperId: string | null): void {
    if (!this.maySetKeeper(p, repo)) return this.notify(p.id, { kind: "toast", text: "Only a Guildmaster or a Realm admin can change a Crypt's Keeper.", icon: "door" });
    if (this.persistent) {
      this.outbox.push({ to: "host", event: { kind: "keeper-set", playerId: p.id, repo, keeperId } });
      return;
    }
    const keeper = keeperId === null ? demoKeeper(repo) : this.demoKeepers(repo).find((x) => x.id === keeperId);
    if (!keeper) return this.notify(p.id, { kind: "toast", text: "A Keeper must be able to read the repository.", icon: "door" });
    this.demoSetKeeper(repo, keeper);
    this.notify(p.id, { kind: "toast", text: `${keeper.name} is now the Keeper of ${repo}.`, icon: "star" });
  }

  private demoSetKeeper(repo: string, keeper: KeeperInfo | undefined): void {
    const { keeper: _, ...rest } = this.world.repos[repo]!;
    this.world.repos[repo] = keeper ? { ...rest, keeper } : rest;
    this.sendKeepers();
  }

  /** The Demo_Realm only: back to each Crypt's default Keeper where `when` says so. */
  private resetKeepers(when: (k: KeeperInfo | undefined) => boolean): void {
    if (this.world.isDemo) for (const r of Object.values(this.world.repos)) if (when(r.keeper) && r.keeper?.id !== demoKeeper(r.name)?.id) this.demoSetKeeper(r.name, demoKeeper(r.name));
  }

  /* ================= Meet (Requirement 41) ================= */

  /** The Area and zone or Room a Spot names, if it exists. */
  private spotTarget(spot: SpotRef): { areaId: string; ref: AreaRef; zone?: Zone; room?: RoomInfo } | null {
    if (spot.kind === "table") {
      const zone = this.layout(this.tavernId).zones.find((z) => z.id === spot.zoneId && z.kind === "table");
      return zone ? { areaId: this.tavernId, ref: { kind: "tavern", id: this.world.realmId }, zone } : null;
    }
    if (spot.kind === "warroom") return this.allianceOf(spot.id) ? { areaId: `warroom:${spot.id}`, ref: { kind: "warroom", id: spot.id } } : null;
    if (!Object.hasOwn(this.world.repos, spot.repo)) return null;
    const room = this.layout(`crypt:${spot.repo}`).rooms.find((r) => r.id === spot.room);
    return room ? { areaId: `crypt:${spot.repo}`, ref: { kind: "crypt", id: spot.repo }, room } : null;
  }

  /** Whether a Player may go to a Spot right now: it exists and `canEnter` says so. */
  canReach(p: SimPlayer, spot: SpotRef): boolean {
    // Access first, so a repository the Player can't read is never even looked up.
    if (spot.kind === "room" && !canEnter(this.facts(p), { kind: "crypt", id: spot.repo })) return false;
    const t = this.spotTarget(spot);
    return !!t && canEnter(this.facts(p), t.ref);
  }

  /** A Spot as one viewer may know it: a Crypt or War_Room they can't enter isn't named. */
  spotName(viewer: SimPlayer, spot: SpotRef): string {
    if (!this.canReach(viewer, spot)) return spot.kind === "room" ? "in a Crypt" : spot.kind === "warroom" ? "in a War Room" : "in the Tavern";
    const t = this.spotTarget(spot)!;
    if (t.zone) return `at ${/\d$/.test(t.zone.label) ? t.zone.label : `the ${t.zone.label}`} in the Tavern`;
    if (t.room) return t.room.id === "" ? `in the Lobby of ${t.ref.id}` : `in ${t.room.id} of ${t.ref.id}`;
    return `in the ${this.allianceOf(t.ref.id)?.name ?? ""} War Room`;
  }

  /** Where the next person stands at a Spot: by a Table's free seat, in the middle of a Room, at a War_Room's Waystone, each on a tile of their own. */
  private spotPoint(t: { areaId: string; zone?: Zone; room?: RoomInfo }): { x: number; y: number } {
    const a = this.area(t.areaId);
    if (t.zone) {
      const seat = this.freeSeat(a, t.zone) ?? { x: t.zone.i + t.zone.w / 2, y: t.zone.j + t.zone.d / 2 };
      return this.openTile(a, seat.x, seat.y);
    }
    const at = (t.room && roomWalkTarget(a.layout, t.room)) ?? a.layout.arrivals["from:waystone"] ?? a.layout.spawn;
    return this.openTile(a, at.x, at.y);
  }

  /** The free tile nearest (x, y) that nobody stands on. */
  private openTile(a: AreaState, x: number, y: number): { x: number; y: number } {
    const solid = [...a.layout.solid];
    for (const e of a.entities.values()) if (e.kind === "npc" || e.kind === "player") solid[Math.floor(e.y) * a.layout.w + Math.floor(e.x)] = 1;
    return nearestFree({ w: a.layout.w, h: a.layout.h, solid }, x, y);
  }

  /** Put a Player at a Spot, seated when it is a Table with room. False when they can't go there. */
  placeAtSpot(p: SimPlayer, spot: SpotRef): boolean {
    const t = this.canReach(p, spot) ? this.spotTarget(spot) : null;
    if (!t) return false;
    this.place(p, t.areaId, "from:waystone", false, this.spotPoint(t));
    const a = this.area(t.areaId);
    const me = a.entities.get(p.id) as CharacterEntity | undefined;
    if (t.zone && me) this.sit(p, me, a, t.zone.id);
    return true;
  }

  /** The Spots a Player can pick; the Rooms of one Crypt at a time, so no other layout is built. */
  private meetSpots(p: SimPlayer, repo?: string): MeetSpots {
    const tavern = this.area(this.tavernId);
    const facts = this.facts(p);
    const rooms = repo !== undefined && Object.hasOwn(this.world.repos, repo) && canEnter(facts, { kind: "crypt", id: repo }) ? this.layout(`crypt:${repo}`).rooms.map((r) => ({ id: r.id, label: r.id === "" ? "Lobby" : r.id })) : undefined;
    return {
      tables: tavern.layout.zones.filter((z) => z.kind === "table").map((z) => ({ zoneId: z.id, label: z.label, topic: tavern.topics.get(z.id) ?? z.topic ?? "", free: (z.seats ?? []).length - this.takenSeats(tavern, z).size })),
      crypts: portalOrder([...p.readable].filter((r) => Object.hasOwn(this.world.repos, r) && canEnter(facts, { kind: "crypt", id: r })).map((r) => ({ repo: r }))).map((x) => x.repo),
      warRooms: warDoorOrder(this.warRoomsFor(p)).map((a) => ({ id: a.id, name: a.name })),
      ...(rooms ? { rooms } : {}),
    };
  }

  /** Where cast members called to a Meet came from, to go back to. */
  private castHomes = new Map<string, { areaId: string; e: CharacterEntity }>();
  private castMeets = new Map<string, number>();

  /** A Demo_Realm cast member's access: that of a Player in their Guild. */
  private castFacts(person: DemoPerson): AccessFacts {
    const guildsOf = new Set([person.guild]);
    return { isGuest: false, realmIsDemo: true, realmMember: true, guildsOf, readableRepos: new Set(this.guildOf(person.guild)?.repos ?? []), foyer: this.foyers(), admittedByKnock: new Set(), warRooms: warRoomsOf(guildsOf, this.alliances) };
  }

  /** A Demo_Realm cast member walks to a Spot, by the same access rules as a Player of their Guild, and goes back after a few minutes. */
  moveCast(id: string, spot: SpotRef): boolean {
    const person = this.people.get(id);
    const at = this.castSpot(id);
    const t = this.spotTarget(spot);
    if (!person || !at || !t) return false;
    if (!canEnter(this.castFacts(person), t.ref)) return false;
    const old = this.area(at.areaId);
    const home = old.entities.get(id) as CharacterEntity;
    if (!this.castHomes.has(id)) this.castHomes.set(id, { areaId: at.areaId, e: { ...home, bubble: undefined } });
    // Not only where they stand: some of the cast are drawn in a Hall and at a Table.
    for (const a of this.areas.values()) if (a.entities.get(id)?.kind === "npc") a.entities.delete(id);
    const a = this.area(t.areaId);
    const seat = t.zone && this.freeSeat(a, t.zone);
    const p = seat ?? this.spotPoint(t);
    const e = this.npc(person, p.x, p.y, seat ? { pose: "sit", seat: { zone: t.zone!.id, facing: seat.facing } } : {});
    if (seat) applySeatFacing(e, seat.facing);
    a.entities.set(id, e);
    this.where.set(id, t.areaId);
    this.areaFx(t.areaId, "teleport", p.x, p.y);
    const meet = (this.castMeets.get(id) ?? 0) + 1;
    this.castMeets.set(id, meet);
    this.after(240, () => {
      // Unless another Meet called them since.
      if (this.castMeets.get(id) !== meet) return;
      const h = this.castHomes.get(id);
      this.castHomes.delete(id);
      if (!h || !this.hasArea(h.areaId)) return;
      for (const b of this.areas.values()) if (b.entities.get(id)?.kind === "npc") b.entities.delete(id);
      // Someone may have taken their chair: then they stand beside it.
      const back = this.area(h.areaId);
      const zone = h.e.seat && back.layout.zones.find((z) => z.id === h.e.seat!.zone);
      const taken = !!zone && this.takenSeats(back, zone).has(`${Math.floor(h.e.x)},${Math.floor(h.e.y)}`);
      back.entities.set(id, taken ? { ...h.e, seat: undefined, pose: "idle", ...nearestFree(back.layout, h.e.x, h.e.y + 1) } : h.e);
      this.where.set(id, h.areaId);
    });
    return true;
  }

  /** Change a Table's topic sign; any Guild member may (Requirement 12.4). */
  private setTopic(p: SimPlayer, a: AreaState, zoneId: string, topic: string): void {
    const z = a.layout.zones.find((x) => x.id === zoneId && x.kind === "table");
    if (!z) return;
    if (p.isGuest && !this.world.isDemo) return;
    if (!p.isGuest && p.guilds.length === 0) {
      this.notify(p.id, { kind: "toast", text: "Only Guild members can change a Table's topic.", icon: "chat" });
      return;
    }
    const text = topic.trim().slice(0, 40);
    a.topics.set(zoneId, text);
    this.areaNotify(a.id, { kind: "topic", zoneId, topic: text });
  }

  /* ================= Blood_Moon_Hunt (Requirement 14.5) ================= */

  private huntInfo(guildId: string): Hunt | null {
    const h = this.hunts.get(guildId);
    if (!h) return null;
    const leaderboard = [...h.counts]
      .map(([id, count]) => ({ name: this.players.get(id)?.name ?? "Someone", count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, 5);
    return { guildId, guildName: this.guildOf(guildId)?.name ?? guildId, endsAt: h.endsAt, leaderboard };
  }

  private huntNotify(guildId: string): void {
    const hunt = this.huntInfo(guildId);
    for (const p of this.players.values()) if (p.guilds.includes(guildId) || p.areaId === `forest:${guildId}`) this.notify(p.id, { kind: "hunt", hunt });
  }

  private startHunt(p: SimPlayer, minutes: number): void {
    const guildId = p.guild;
    if (!p.guildmasterOf.includes(guildId)) {
      this.notify(p.id, { kind: "toast", text: "Only a Guildmaster can call a Blood Moon Hunt.", icon: "moon" });
      return;
    }
    this.hunts.set(guildId, { endsAt: this.time + minutes * 60, counts: new Map() });
    this.syncForest(guildId);
    this.huntNotify(guildId);
    for (const q of this.players.values()) if (q.guilds.includes(guildId)) this.notify(q.id, { kind: "toast", text: `${p.name} called a Blood Moon Hunt for ${minutes} minutes! Every open bug roams the Haunted Forest.`, icon: "moon" });
  }

  /** Running Blood_Moon_Hunts and when each ends (simulation seconds), for the host's Almanac items (Requirement 36.4). */
  runningHunts(): { guildId: string; endsAt: number }[] {
    return [...this.hunts].map(([guildId, h]) => ({ guildId, endsAt: h.endsAt }));
  }

  endHunt(guildId: string): void {
    const h = this.hunts.get(guildId);
    if (!h) return;
    const info = this.huntInfo(guildId)!;
    this.hunts.delete(guildId);
    const total = [...h.counts.values()].reduce((a, b) => a + b, 0);
    const top = info.leaderboard[0];
    this.notice(guildId, `${info.guildName} finished a Blood Moon Hunt: ${total} bug${total === 1 ? "" : "s"} fixed${top ? `, led by ${top.name} (${top.count})` : ""}`);
    if (total > 0) this.trophy(guildId, `Blood Moon Hunt · ${total} fixed`);
    this.syncForest(guildId);
    this.huntNotify(guildId);
  }

  /** Finished work during a hunt counts for the hunter. */
  private huntScore(repo: string, playerId: string): void {
    for (const g of this.guildsOfRepo(repo)) {
      const h = this.hunts.get(g.id);
      if (!h) continue;
      h.counts.set(playerId, (h.counts.get(playerId) ?? 0) + 1);
      this.huntNotify(g.id);
    }
  }

  /* ================= Familiars (Requirement 15; persistent Realms) ================= */

  /** What a summon is aimed at: the given enemy, else this Crypt's first open Ghost, Gremlin, or Lich. */
  private summonTarget(p: SimPlayer, targetId?: string): SummonTarget | null {
    const a = this.areas.get(p.areaId);
    if (!a || a.layout.kind !== "crypt") return null;
    const repo = a.id.slice(6);
    const fullName = this.world.repos[repo]?.fullName ?? repo;
    const ents = [...a.entities.values()];
    // Unnamed: the nearest open Ghost (the Player's own Room first), then Gremlin, then the Lich.
    const me = a.entities.get(p.id);
    const open = (e: Entity) => (e.kind === "ghost" || e.kind === "gremlin") && (!e.claimant || e.claimant === p.id);
    const near = <T extends Entity>(list: T[]): T | undefined => (me ? summonOrder(list as (T & { room?: string })[], me, roomAt(a.layout.rooms, me))[0] : list[0]);
    const pick = (targetId ? ents.find((e) => e.id === targetId) : undefined) ?? near(ents.filter((e) => e.kind === "ghost" && open(e))) ?? near(ents.filter((e) => e.kind === "gremlin" && open(e))) ?? ents.find((e) => e.kind === "lich");
    if (!pick) return null;
    if (pick.kind === "ghost") return { kind: "ghost", repo: fullName, testId: pick.testId, testFile: pick.testFile, message: pick.message, room: pick.room };
    if (pick.kind === "gremlin") return { kind: "gremlin", repo: fullName, number: pick.number, title: pick.title, labels: pick.labels, room: pick.room, ...(pick.url ? { url: pick.url } : {}) };
    if (pick.kind === "lich") return { kind: "lich", repo: fullName, pr: pick.pr, title: pick.title, failing: pick.failing, ...(pick.url ? { url: pick.url } : {}) };
    return null;
  }

  /** A summon refused here (absent, busy, wrong place) or sent to the bridge (Requirement 15.6). */
  private remoteSummon(p: SimPlayer, targetId?: string): void {
    const toast = (text: string) => this.notify(p.id, { kind: "toast", text, icon: "familiar" });
    const r = p.familiar.remote;
    if (!r || r.lostUntil !== undefined) return toast("No Familiar yet: Portal → Me → Connect Kiro, then ask Kiro CLI in your repository to use the reporealm tools.");
    // Kiro over the web takes its work from Kiro CLI, not from a summon here (Requirement 64.4).
    if (r.via === "kiro") return toast("Kiro is working from Kiro CLI: ask it there to fix this, and watch it here.");
    if (p.areaId !== `crypt:${r.repo}`) return toast(`Kiro works in the Crypt of ${r.repo}. Walk through its Portal first.`);
    if (r.busy) return toast("Kiro is already working on something. One summon at a time.");
    const target = this.summonTarget(p, targetId);
    if (!target) return toast("Nothing to fight here: no Ghosts, Gremlins, or Merge Liches in this Crypt.");
    r.busy = true;
    this.outbox.push({ to: "host", event: { kind: "summon", playerId: p.id, target } });
    // The Familiar heads for the target's Room (a Ghost's or Gremlin's), wherever it was.
    if (target.kind === "ghost" || target.kind === "gremlin") p.familiar.goToRoom(target.room);
    toast("Kiro heard you. It's on its way.");
  }

  /** Host commands from the Familiar_Bridge. None of them touch an enemy (rule 8). */
  familiarConnect(playerId: string, repo: string): void {
    this.players.get(playerId)?.familiar.remoteConnect(repo);
  }

  /** Kiro called a tool over the web for a repository the Player can read (Requirement 64.4). */
  familiarKiroSeen(playerId: string, repo: string): boolean {
    const p = this.players.get(playerId);
    if (!p || !this.world.repos[repo] || !p.readable.has(repo)) return false;
    p.familiar.kiroSeen(repo);
    return true;
  }

  familiarDisconnect(playerId: string): void {
    this.players.get(playerId)?.familiar.remoteDisconnect();
  }

  familiarAction(playerId: string, a: BridgeAction): void {
    this.players.get(playerId)?.familiar.remoteAction(a);
  }

  familiarBusy(playerId: string, busy: boolean): void {
    this.players.get(playerId)?.familiar.remoteBusy(busy);
  }

  familiarPermission(playerId: string, p: BridgePermission | null): void {
    this.players.get(playerId)?.familiar.remotePermission(p);
  }

  /**
   * Host command (Requirement 33): show a diff the host computed (after checking GitHub read
   * access) in the opener's Room, replacing the one open there. False when the opener has left
   * that repository's Crypt meanwhile.
   */
  openDiff(playerId: string, diff: DiffContent): boolean {
    return this.diffs.show(playerId, diff);
  }

  /** Host commands from the Streams hub (`rr stream`, Requirement 32). Output is relayed, never stored. */
  streamStart(playerId: string, id: string, title: string): boolean {
    return this.streams.start(playerId, id, title);
  }

  streamData(id: string, chunk: string): void {
    this.streams.data(id, chunk);
  }

  streamTruncated(id: string): void {
    this.streams.truncate(id);
  }

  streamEnd(id: string, code: number | null): void {
    this.streams.end(id, code);
  }

  /** MCP `dispatch_agent_to_room`. */
  familiarDispatch(playerId: string, room: string): boolean {
    return this.players.get(playerId)?.familiar.goToRoom(room) ?? false;
  }

  /** MCP `report_progress`. */
  familiarReport(playerId: string, message: string, status: string): boolean {
    const p = this.players.get(playerId);
    if (!p?.familiar.remote) return false;
    p.familiar.report(message, status);
    return true;
  }

  /** MCP `get_dungeon_state`: what the agent may know about a Crypt it can read. Read-only. */
  dungeonState(playerId: string, repo: string): { repo: string; rooms: { id: string; label: string }[]; ghosts: unknown[]; gremlins: unknown[]; liches: unknown[]; spikes: unknown[]; openPool: PoolItem[]; creatures: Creatures; last24h: Digest } | null {
    const p = this.players.get(playerId);
    if (!this.world.repos[repo]) return null;
    const layout = this.layout(`crypt:${repo}`);
    const a = this.area(`crypt:${repo}`);
    const ents = [...a.entities.values()];
    return {
      repo: this.world.repos[repo]!.fullName,
      rooms: layout.rooms.map((r) => ({ id: r.id || "/", label: r.label })),
      ghosts: ents.flatMap((e) => (e.kind === "ghost" ? [{ testId: e.testId, testFile: e.testFile, room: e.room || "/", message: e.message, claimed: !!e.claimant }] : [])),
      gremlins: ents.flatMap((e) => (e.kind === "gremlin" ? [{ number: e.number, title: e.title, labels: e.labels, room: e.room || "/", url: e.url, claimed: !!e.claimant }] : [])),
      liches: this.allLiches().filter((l) => l.repo === repo).map((l) => ({ pr: l.pr, title: l.title, hp: l.hp, maxHp: l.maxHp, failing: l.failing, url: l.url })),
      spikes: [...(this.spikes.get(repo) ?? new Map<string, number>())].map(([file, errors]) => ({ file, errors })),
      openPool: p ? this.openPool(p.guild, p.readable).filter((x) => x.repo === repo) : [],
      // For a digest (Requirement 46.4): what stands there now, and the last day in counts.
      creatures: this.creaturesOf(repo),
      last24h: digest({ events: this.crierNews, repos: [repo], creatures: (r) => this.creaturesOf(r), now: this.crierNow(), windowMs: CONFIG.crierWindowMs }),
    };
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
    // Alliances whose two Guilds both exist, in a world (the `alliances` getter, for either world).
    const alliancesIn = (w: WorldDef) => (w.alliances ?? []).filter((a) => a.guilds[0] !== a.guilds[1] && a.guilds.every((g) => w.guilds.some((x) => x.id === g)));
    const warDoors = (guildId: string, w: WorldDef) =>
      alliancesIn(w)
        .filter((a) => a.guilds.includes(guildId))
        .map((a) => [a.id, a.name])
        .sort();
    const hallKey = (g: WorldGuild | undefined, w: WorldDef) => (g ? JSON.stringify([g.name, g.color, g.repos.filter((r) => w.repos[r]).map((r) => [r, w.repos[r]!.color]), warDoors(g.id, w)]) : "");
    const repoKey = (r: WorldRepo | undefined) => (r ? JSON.stringify([r.at, r.files]) : "");
    const keeperKey = (w: WorldDef) => JSON.stringify(Object.values(w.repos).map((r) => [r.name, r.keeper ?? null]));
    const warKey = (allianceId: string, w: WorldDef) => {
      const a = alliancesIn(w).find((x) => x.id === allianceId);
      return a ? JSON.stringify([a.name, a.label ?? "", a.guilds.map((g) => w.guilds.find((x) => x.id === g)).map((g) => [g?.id, g?.name, g?.color])]) : "";
    };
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
              : kind === "warroom"
                ? warKey(key, old) !== warKey(key, def)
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
          // A dissolved Alliance's War_Room sends everyone to their own Guild_Hall (Requirement 31.5).
          this.sendHome(p, id.startsWith("warroom:") ? "The Alliance was dissolved, so its War Room is closed. You're back in your Guild Hall." : "That place is gone from GitHub, so you're back home.");
          continue;
        }
        const me = where.get(p.id);
        const a = this.area(id);
        const free = me && !a.layout.solid[Math.floor(me.y) * a.layout.w + Math.floor(me.x)] && (a.layout.kind !== "crypt" || a.layout.rooms.some((rm) => me.x >= rm.i && me.x < rm.i + rm.w && me.y >= rm.j && me.y < rm.j + rm.d));
        this.place(p, id, a.layout.kind === "crypt" ? "from:hall" : "from:waystone", p.visitor, free ? { x: me.x, y: me.y } : undefined);
        if (a.layout.kind === "crypt" && !free) this.notify(p.id, { kind: "toast", text: "The Crypt shifted with the latest push. You're back in the Lobby.", icon: "door" });
      }
    }
    // A Guild may have turned secret or hidden its Foyer: entities stop naming it.
    this.retag(this.players.values());
    for (const p of this.players.values()) this.recheckAccess(p);
    if (keeperKey(old) !== keeperKey(def)) this.sendKeepers();
    if (JSON.stringify(old.company ?? null) !== JSON.stringify(def.company ?? null)) for (const p of this.players.values()) this.notify(p.id, { kind: "company" });
    this.broadcastCounts();
  }

  /** Host command: a Player's Guilds or repository access changed on GitHub. */
  setAccess(playerId: string, access: { guilds: string[]; readable: string[]; guild?: string; guildmasterOf?: string[]; admin?: boolean }): void {
    const p = this.players.get(playerId);
    if (!p) return;
    const [wasIn, wasSeen] = [p.areaId, this.layoutKey(this.facts(p), p.areaId)];
    p.guilds = [...access.guilds];
    if (access.guildmasterOf) p.guildmasterOf = [...access.guildmasterOf];
    p.readable = new Set(access.readable);
    if (access.admin !== undefined) p.admin = access.admin;
    if (access.guild !== undefined) p.guild = access.guild;
    else if (!p.guilds.includes(p.guild)) p.guild = p.guilds[0] ?? "";
    this.retag([p]);
    this.recheckAccess(p);
    // Portals here opened or locked for them, or Forest Creatures came or went: they get the Area again.
    if (p.areaId === wasIn && (this.layoutKey(this.facts(p), p.areaId) !== wasSeen || p.areaId.startsWith("forest:"))) this.outbox.push({ to: "transfer", id: p.id });
    this.notify(p.id, { kind: "counts", counts: this.guildCounts(p.guild, p) });
    this.sendProposal(p);
    // Someone who can no longer read a repository isn't shown as its Keeper.
    if (Object.values(this.world.repos).some((r) => r.keeper?.id === p.id)) this.sendKeepers();
  }

  /** Move a Player home if they may no longer be where they are. */
  private recheckAccess(p: SimPlayer): void {
    const [kind, id] = p.areaId.split(":") as [AreaRef["kind"], string];
    const target: AccessTarget = { kind, id, foyer: kind === "hall" && p.visitor };
    if (kind === "tavern" || canEnter(this.facts(p), target)) return;
    this.sendHome(
      p,
      kind === "crypt"
        ? "You no longer have access to that Crypt, so you're back home."
        : kind === "warroom"
          ? "You're no longer in either of this War Room's Guilds on GitHub, so you're back home."
          : "Your access changed, so you're back home.",
    );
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
      this.recordNews([{ repo: lich.repo, kind: "lich-defeated", at: this.crierNow() }]);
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
    this.recordNews([{ repo: pr.repo, kind: "lich-summoned", at: this.crierNow() }]);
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
    // Only work in a repository GitHub lets this Player read (the host checks again).
    if ((e.kind === "ghost" || e.kind === "gremlin") && !p.readable.has(e.repo)) {
      this.notify(p.id, { kind: "toast", text: "You can't claim that.", icon: "flag" });
      return false;
    }
    if (this.persistent && e.kind === "ghost") {
      this.outbox.push({ to: "host", event: { kind: "claim", playerId: p.id, repo: e.repo, testId: e.testId } });
      return true;
    }
    if (this.persistent && e.kind === "gremlin") {
      this.outbox.push({ to: "host", event: { kind: "claim-issue", playerId: p.id, repo: e.repo, number: e.number } });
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
    if (this.persistent && e?.kind === "gremlin") {
      this.outbox.push({ to: "host", event: { kind: "release-issue", playerId: p.id, repo: e.repo, number: e.number } });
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
    const repos = g?.repos ?? [];
    return openPool({
      repos,
      readable: readable ?? new Set(repos),
      openLabels: g?.openLabels ?? CONFIG.openLabels,
      issues: [...this.issues.values()].map((i) => ({ repo: i.repo, number: i.number, title: i.title, state: "open" as const, labels: i.labels, claimantId: i.claimant })),
      ghosts: [...this.ghosts.values()].map((x) => ({ repo: x.repo, testId: x.testId, claimantId: x.claimant })),
    });
  }

  /** The Forest's Creatures: a deterministic share of the pool per 10-minute epoch, or all of it during a hunt. */
  syncForest(guildId: string): void {
    const a = this.areas.get(`forest:${guildId}`);
    if (!a) return;
    for (const [id, e] of a.entities) if (e.kind === "creature") a.entities.delete(id);
    const pool = forestCreatures(this.openPool(guildId), guildId, this.forestEpoch, CONFIG.forestMaxCreatures, this.hunts.has(guildId));
    const spots = forestSpawnPoints(a.layout, guildId, pool.length);
    pool.forEach((item, k) => {
      const s = spots[k];
      if (!s) return;
      const c: CreatureEntity = { id: `creature:${item.itemKey}`, kind: "creature", x: s.x, y: s.y, size: item.size, itemKey: item.itemKey, title: item.title, repo: item.repo, source: item.source, ref: item.ref, flip: k % 2 === 0, home: { ...s } };
      a.entities.set(c.id, c);
    });
  }

  /**
   * Whether a Player is shown an entity. Everyone in an Area shares its entities, except Forest
   * Creatures: each stands for an issue or test of one repository, and is there only for people
   * who can read it (Requirement 53.3).
   */
  shows(p: SimPlayer, entityId: string): boolean {
    const m = /^creature:(?:issue|ghost):([^:#]+)[:#]/.exec(entityId);
    return !m || this.canRead(p, m[1]!);
  }

  /** An Area's changes as one Player may see them (the ids of hidden Creatures are left out too). */
  changesFor(p: SimPlayer, c: AreaChanges): AreaChanges {
    if (!p.areaId.startsWith("forest:")) return c;
    return { ...c, upserts: c.upserts.filter((e) => this.shows(p, e.id)), removes: c.removes.filter((id) => this.shows(p, id)), positions: c.positions.filter(([id]) => this.shows(p, id)) };
  }

  private syncForestAll(): void {
    for (const id of this.areas.keys()) if (id.startsWith("forest:")) this.syncForest(id.slice(7));
  }

  claimPoolItem(p: SimPlayer, itemKey: string): boolean {
    // Only open work this Player's Guild offers and GitHub lets them read (Property 10). Anything
    // else, taken or in a repository they can't read, gets the same answer.
    const guilds = new Set([p.guild, ...p.guilds].filter(Boolean));
    const offered = (pool: PoolItem[]) => pool.some((x) => x.itemKey === itemKey);
    // Or a War_Room's board of one of their Alliances (Requirement 31.3), filtered the same way.
    if (![...guilds].some((g) => offered(this.openPool(g, p.readable))) && !this.warRoomsFor(p).some((a) => offered(this.warRoomPool(p, a.id)))) return false;
    if (itemKey.startsWith("issue:")) {
      const is = this.issues.get(itemKey.slice(6));
      if (!is || is.claimant) return false;
      if (this.persistent) {
        this.outbox.push({ to: "host", event: { kind: "claim-issue", playerId: p.id, repo: is.repo, number: is.number } });
        return true;
      }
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
      case "door": {
        // The same rules as walking into it: locked Portals, Foyer visitors, War Room doors.
        const z = a.layout.zones.find((x) => x.id === action.zoneId && x.target);
        if (z) this.followZone(p, z);
        break;
      }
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
        this.chat(p, action.body);
        break;
      case "talk":
        this.talk(p, me, a, action.id);
        break;
      case "chest": {
        const c = a.entities.get(action.id);
        if (c?.kind !== "chest" || Math.hypot(c.x - me.x, c.y - me.y) > 2) break;
        if (c.loot) {
          this.openLootChest(p, a, c);
          break;
        }
        if (c.opened) break;
        c.opened = true;
        this.areaFx(a.id, "sparkle", c.x, c.y, `+${CONFIG.XP_CHEST} XP`);
        if (this.persistent) this.outbox.push({ to: "host", event: { kind: "chest", playerId: p.id, repo: a.id.slice(6), chestId: c.id } });
        if (this.world.isDemo) {
          p.xp += CONFIG.XP_CHEST;
          this.notify(p.id, { kind: "self", xp: p.xp });
          this.notify(p.id, { kind: "toast", text: `Loot chest: +${CONFIG.XP_CHEST} XP and a 2-minute speed buff`, icon: "xp" });
        }
        break;
      }
      case "summon":
        if (this.world.isDemo) p.familiar.summon(action.ghostId);
        else this.remoteSummon(p, action.ghostId);
        break;
      case "decision":
        if (this.world.isDemo) p.familiar.decide(action.requestId, action.allow);
        else if (p.familiar.takeDecision(action.requestId)) this.outbox.push({ to: "host", event: { kind: "decision", playerId: p.id, requestId: action.requestId, allow: action.allow } });
        break;
      case "vanquish":
        if (this.claimPoolItem(p, action.itemKey)) this.notify(p.id, { kind: "toast", text: "Quest claimed. Good hunting!", icon: "flag" });
        else this.notify(p.id, { kind: "toast", text: "That quest isn't available any more.", icon: "flag" });
        break;
      case "encounter:done":
        p.encounterWith = undefined;
        break;
      case "settings":
        if (action.encounters !== undefined) p.encounters = action.encounters;
        if (action.hideLocation !== undefined) p.hideLocation = action.hideLocation;
        if (action.status !== undefined) p.status = action.status.slice(0, 80);
        if (action.timeZone !== undefined) p.timeZone = action.timeZone;
        if (action.leaderboard !== undefined && action.leaderboard !== p.onLeaderboard) {
          p.onLeaderboard = action.leaderboard;
          this.notify(p.id, { kind: "self", leaderboard: p.onLeaderboard });
          this.notify(p.id, { kind: "toast", text: p.onLeaderboard ? "You're on your Guild's leaderboard: XP from finished work only." : "You're off the Guild leaderboard.", icon: "star" });
          // Persistent Realms keep it in Player.settings and recompute the rankings (Requirement 29.2).
          if (this.persistent) this.outbox.push({ to: "host", event: { kind: "player-settings", playerId: p.id, leaderboard: p.onLeaderboard } });
        }
        // Shared busy time (Requirement 36.5): kept in memory only, so no host event persists it.
        if (action.busy !== undefined) this.setBusy(p, me, action.busy);
        if (action.sealed !== undefined && action.sealed !== p.sealed) {
          p.sealed = action.sealed;
          me.sealed = p.sealed || undefined;
          if (p.sealed) this.cards.sealed(p);
          if (p.sealed) this.endCall(p, "sealed");
          if (p.sealed && p.encounterWith) {
            p.encounterWith = undefined;
            this.notify(p.id, { kind: "encounter", encounter: null });
          }
          this.notify(p.id, { kind: "self", sealed: p.sealed });
          this.notify(p.id, { kind: "toast", text: p.sealed ? "Sealed Chamber: no encounters, invites, or flares until you leave it." : "You left the Sealed Chamber.", icon: "door" });
        }
        break;
      case "topic":
        this.setTopic(p, a, action.zoneId, action.topic);
        break;
      case "invite":
        this.cards.invite(p, action.id);
        break;
      case "flare":
        this.cards.flare(p);
        break;
      case "join:ask":
        this.cards.join(p, action.id);
        break;
      case "keeper:ask":
        this.askKeeper(p, action.place);
        break;
      case "keeper:list":
        this.listKeepers(p, action.repo);
        break;
      case "company":
        this.changeCompany(p, action.change);
        break;
      case "keeper:set":
        this.setKeeper(p, action.repo, action.playerId);
        break;
      case "meet":
        this.cards.meet(p, action.spot, action.people);
        break;
      case "card:answer":
        this.cards.answer(p, action.cardId, action.accept);
        break;
      case "alliance:propose":
        this.propose(p, action.guildId, action.name, action.label);
        break;
      case "alliance:answer":
        this.answerAlliance(p, action.allianceId, action.accept);
        break;
      case "alliance:dissolve":
        this.dissolve(p, action.allianceId);
        break;
      case "hunt:start":
        this.startHunt(p, action.minutes);
        break;
      case "hunt:end":
        if (p.guildmasterOf.includes(p.guild)) this.endHunt(p.guild);
        break;
      case "demo":
        // The tour's scripted moments are for Guests in the Demo_Realm only (Requirement 24.5).
        if (!p.isGuest || !this.world.isDemo) break;
        this.notify(p.id, { kind: "demoStep", step: action.step });
        runDemoStep(this, p, action.step);
        break;
      case "replay:open":
        this.replay(p, action.repo);
        break;
      case "replay:pick":
        this.replay(p, action.repo, action.sha);
        break;
      case "replay:close":
        // Only the Client changed what it draws; the Player's character never left the live Crypt.
        break;
      case "stream:watch":
        this.streams.watch(p, action.streamId);
        break;
      case "stream:unwatch":
        this.streams.unwatch(p, action.streamId);
        break;
      case "diff:files":
        this.diffs.files(p, action.repo, action.pr);
        break;
      case "diff:open":
        this.diffs.open(p, action.repo, action.path, action.pr);
        break;
      case "diff:close":
        this.diffs.close(p);
        break;
      case "voice":
        this.setVoice(p, me, action.state);
        break;
      case "call":
        this.cards.call(p, action.id);
        break;
      case "call:end":
        this.endCall(p, "hung up");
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
      const c = this.guildCounts(p.guild, p);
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
        return this.boardFor(p) as ResponseOf[K];
      case "dice": {
        // In a War_Room the dice pick only from its board (Requirement 31.3).
        const size = (req as Extract<Request, { kind: "dice" }>).size;
        const pool = this.boardFor(p).filter((x) => !size || x.size === size);
        return (pool.length ? pool[Math.floor(this.rng() * pool.length)]! : null) as ResponseOf[K];
      }
      case "directory":
        return this.directory(p, (req as Extract<Request, { kind: "directory" }>).q ?? "") as ResponseOf[K];
      case "map":
        return this.mapView(p) as ResponseOf[K];
      case "keeper":
        return this.keeperView(p, (req as Extract<Request, { kind: "keeper" }>).place) as ResponseOf[K];
      case "crier":
        return this.crier(p) as ResponseOf[K];
      case "company":
        return this.companyFor(p) as ResponseOf[K];
      case "spots":
        return this.meetSpots(p, (req as Extract<Request, { kind: "spots" }>).repo) as ResponseOf[K];
      case "card":
        return this.card(p, (req as Extract<Request, { kind: "card" }>).id) as ResponseOf[K];
      case "notices": {
        // Wins from Guilds the viewer can see (Requirement 12.8).
        const facts = this.facts(p);
        return this.notices.filter((n) => canSeeGuild(facts, this.noticeGuild.get(n.id) ?? "") && !this.namesPrivate(facts, n.text)) as ResponseOf[K];
      }
      case "leaderboard":
        return this.leaderboardFor(p, (req as Extract<Request, { kind: "leaderboard" }>).guildId) as ResponseOf[K];
    }
    return null;
  }

  /** The Bounty_Board where the Player stands: a War_Room's own, else their Guild's Open_Pool. */
  private boardFor(p: SimPlayer): PoolItem[] {
    return p.areaId.startsWith("warroom:") ? this.warRoomPool(p, p.areaId.slice(8)) : this.openPool(p.guild, p.readable);
  }

  /* ================= Leaderboard (Requirement 29) ================= */

  /** Host command: a Guild's ranked entries (opted-in members, XP from the ledger). */
  setLeaderboard(guildId: string, entries: LeaderboardEntry[]): void {
    this.leaderboards.set(guildId, entries);
  }

  /** A Guild's leaderboard for a viewer: members, or Foyer visitors while the Foyer is open. */
  leaderboardFor(viewer: SimPlayer, guildId: string): Leaderboard | null {
    const g = this.guildOf(guildId);
    if (!g) return null;
    const inFoyer = viewer.visitor && viewer.areaId === `hall:${guildId}`;
    if (!canSeeLeaderboard(this.facts(viewer), guildId, inFoyer)) return null;
    const enabled = g.leaderboard !== false;
    let entries: LeaderboardEntry[] = [];
    if (enabled && this.world.isDemo) {
      // The cast's demo XP plus Guests who opted in.
      const cast = this.world.people.filter((x) => x.guild === guildId).map((x) => ({ id: x.id, name: x.name, xp: x.xp ?? 0 }));
      const guests = [...this.players.values()].filter((x) => x.onLeaderboard && x.guilds.includes(guildId)).map((x) => ({ id: x.id, name: x.name, xp: x.xp }));
      entries = rankLeaderboard([...cast, ...guests]);
    } else if (enabled) entries = this.leaderboards.get(guildId) ?? [];
    return { guildId, guildName: g.name, enabled, entries: entries.map((e) => ({ ...e })) };
  }

  /* ================= Loot (Requirement 30) ================= */

  /**
   * Host command (or the demo directly): a Loot_Buff for `seconds` on a Player or a cast
   * member. It gives no XP; Spike_Traps don't hurt while it lasts.
   */
  grantBuff(personId: string, seconds: number, opts: { quiet?: boolean } = {}): void {
    if (seconds <= 0) return;
    const until = this.time + seconds;
    const p = this.players.get(personId);
    let e: Entity | undefined;
    if (p) {
      p.buffUntil = Math.max(p.buffUntil, until);
      e = this.areas.get(p.areaId)?.entities.get(p.id);
      if (!opts.quiet) this.notify(p.id, { kind: "toast", text: `Loot Buff! Your green commit shines for ${Math.round(seconds / 60)} minutes: spike traps can't hurt you.`, icon: "star" });
    } else if (this.people.has(personId)) {
      this.npcBuffs.set(personId, Math.max(this.npcBuffs.get(personId) ?? 0, until));
      e = this.areas.get(this.where.get(personId) ?? "")?.entities.get(personId);
    } else return;
    if (e && (e.kind === "player" || e.kind === "npc")) {
      e.buff = "loot";
      e.buffUntil = p ? p.buffUntil : this.npcBuffs.get(personId);
      if (!opts.quiet) this.areaFx(this.where.get(personId) ?? "", "sparkle", e.x, e.y, "Loot Buff!");
    }
  }

  /** Host command (or the demo directly): a Loot_Chest in a Crypt Room for `seconds`. */
  addLootChest(repo: string, chestId: string, room: string, seconds: number, opts: { by?: string } = {}): void {
    if (seconds <= 0) return;
    const list = (this.lootChests.get(repo) ?? []).filter((c) => c.id !== chestId);
    list.push({ id: chestId, room, until: this.time + seconds });
    while (list.length > 8) {
      const old = list.shift()!;
      this.lootOpened.delete(old.id);
    }
    this.lootChests.set(repo, list);
    this.placeLootChests(repo);
    if (opts.by === undefined) return;
    const where = room || "the Lobby";
    for (const q of this.readers(repo)) this.notify(q.id, { kind: "toast", text: `${opts.by} landed a green commit on ${repo}. A Loot Chest appeared in ${where}.`, icon: "star" });
    const c = this.areas.get(`crypt:${repo}`)?.entities.get(chestId);
    if (c) this.areaFx(`crypt:${repo}`, "sparkle", c.x, c.y, "Loot!");
    for (const g of this.guildsOfRepo(repo)) this.notice(g.id, `${opts.by} landed a green commit on ${repo}: a Loot Chest waits in ${where}`);
  }

  /** Put a Crypt's Loot_Chest entities in step with the list. */
  private placeLootChests(repo: string): void {
    const a = this.areas.get(`crypt:${repo}`);
    if (!a) return;
    const list = this.lootChests.get(repo) ?? [];
    const ids = new Set(list.map((c) => c.id));
    for (const [eid, e] of a.entities) if (e.kind === "chest" && e.loot && !ids.has(eid)) a.entities.delete(eid);
    const taken = new Set<string>();
    for (const e of a.entities.values()) taken.add(`${Math.floor(e.x)},${Math.floor(e.y)}`);
    for (const c of list) {
      if (a.entities.has(c.id)) continue;
      const room = a.layout.rooms.some((r) => r.id === c.room) ? c.room : "";
      const pos = roomSlot(a.layout, room, c.id, taken);
      const e: ChestEntity = { id: c.id, kind: "chest", x: pos.x, y: pos.y, opened: false, loot: true };
      a.entities.set(e.id, e);
    }
  }

  private openLootChest(p: SimPlayer, a: AreaState, c: ChestEntity): void {
    const opened = this.lootOpened.get(c.id) ?? new Set<string>();
    if (opened.has(p.id)) {
      this.notify(p.id, { kind: "toast", text: "You've already opened this Loot Chest.", icon: "xp" });
      return;
    }
    opened.add(p.id);
    this.lootOpened.set(c.id, opened);
    this.areaFx(a.id, "sparkle", c.x, c.y, `+${CONFIG.XP_CHEST} XP`);
    if (this.persistent) this.outbox.push({ to: "host", event: { kind: "chest", playerId: p.id, repo: a.id.slice(6), chestId: c.id } });
    else {
      p.xp += CONFIG.XP_CHEST;
      this.notify(p.id, { kind: "self", xp: p.xp });
      this.notify(p.id, { kind: "toast", text: `Loot Chest: +${CONFIG.XP_CHEST} XP`, icon: "xp" });
    }
  }

  /** The Demo_Director: a cast member lands a green commit on hollowmere-web. */
  private demoGreenPush(): void {
    const repo = "hollowmere-web";
    const r = this.world.repos[repo];
    const cast = ["ada", "theo", "mira"];
    const who = this.people.get(cast[this.lootIdx % cast.length]!);
    if (!r || !who) return;
    const n = ++this.lootIdx;
    const sha = (hashString(`hollowmere-green-${n}`) >>> 0).toString(16).padStart(8, "0").repeat(5);
    const src = r.files.map((f) => f.path).filter((f) => !/\.(test|spec)\./.test(f));
    const changedFiles = src.length ? [0, 1, 2].map((k) => src[(n * 7 + k) % src.length]!) : [];
    const rooms = this.layout(`crypt:${repo}`).rooms.map((x) => x.id);
    const res = applyGreenPush(this.demoLoot, { repo, sha, authorId: who.id, changedFiles, rooms, at: Math.round(this.time * 1000) });
    this.demoLoot = res.state;
    const g = res.changes.granted;
    if (!g) return;
    this.grantBuff(who.id, CONFIG.lootBuffMs / 1000);
    this.addLootChest(repo, g.chestId, g.room, CONFIG.lootChestMs / 1000, { by: who.name });
  }

  private buffCard(until: number | undefined): Pick<Card, "buff"> {
    return until && until > this.time ? { buff: { kind: "loot", minutesLeft: Math.max(1, Math.ceil((until - this.time) / 60)) } } : {};
  }

  private busyCard(until: number): Pick<Card, "busyUntil"> {
    return this.busyHolds(until) ? { busyUntil: until } : {};
  }

  /** The Area of a Demo_Realm cast member: where they stand, or will once someone visits it. */
  private castArea(id: string): string | undefined {
    if (!this.world.isDemo) return undefined;
    const at = this.where.get(id);
    if (at) return at;
    return TAVERN_CAST.some(([pid]) => pid === id) ? this.tavernId : this.people.has(id) ? `hall:${this.people.get(id)!.guild}` : undefined;
  }

  /** The spot of a Demo_Realm cast member, if they are in the world. */
  castSpot(id: string): { areaId: string; x: number; y: number } | null {
    const areaId = this.castArea(id);
    if (!areaId || !this.hasArea(areaId)) return null;
    const e = this.area(areaId).entities.get(id);
    return e ? { areaId, x: e.x, y: e.y } : null;
  }

  private placeName(areaId: string | undefined): string {
    if (!areaId) return "away";
    if (areaId.startsWith("tavern")) return "in the Tavern";
    if (areaId.startsWith("hall:")) return `in the ${this.guildOf(areaId.slice(5))?.name ?? ""} Hall`;
    if (areaId.startsWith("crypt:")) return "in a Crypt";
    if (areaId.startsWith("forest:")) return "in the Haunted Forest";
    // Not which one: the Alliance is its two Guilds' business.
    if (areaId.startsWith("warroom:")) return "in a War Room";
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
        liches: this.allLiches().filter((l) => g.repos.includes(l.repo) && canEnter(facts, { kind: "crypt", id: l.repo })).length,
        trophies: g.trophies.length,
        mine: viewer.guilds.includes(g.id),
        // An Alliance: another Guild sharing one of my Guilds' repositories (Requirement 13.5), or a manual one (31).
        ally: !viewer.guilds.includes(g.id) && (g.repos.some((r) => viewer.guilds.some((mg) => this.guildOf(mg)?.repos.includes(r))) || this.alliances.some((a) => a.guilds.includes(g.id) && a.guilds.some((x) => viewer.guilds.includes(x)))),
        canPropose: !viewer.guilds.includes(g.id) && checkProposal({ guildmasterOf: viewer.guildmasterOf, primary: viewer.guild, target: g.id, targetVisible: true, taken: this.takenPairs() }).ok,
      }));
    const warRooms: DirectoryWarRoom[] = this.warRoomsFor(viewer)
      .filter((a) => !query || a.name.toLowerCase().includes(query))
      .map((a) => ({
        ...this.warRoomInfo(viewer, a, facts),
        online: players.filter((x) => x.areaId === `warroom:${a.id}`).length,
        canDissolve: a.guilds.some((g) => viewer.guildmasterOf.includes(g)),
      }));
    return { guilds, people: this.peopleFor(viewer, facts, query), warRooms };
  }

  /** Everyone, as one viewer may see them. A Guild the viewer can't see (a secret team) is redacted, and so is its Hall. */
  private peopleFor(viewer: SimPlayer, facts: AccessFacts, query = ""): DirectoryPerson[] {
    const as = (guildId: string) => {
      const g = this.guildFor(viewer, guildId, facts);
      return { guild: g.guild, guildName: g.guildName };
    };
    const people = this.world.people;
    const players = [...this.players.values()];
    return [
      ...people.map((x) => ({ id: x.id, name: x.name, cls: x.cls, ...as(x.guild), place: this.placeFor(viewer, this.castArea(x.id), facts), appearance: this.appearanceOf(x), isPlayer: false, canJoin: this.world.isDemo })),
      ...players
        .filter((x) => x.id !== viewer.id)
        .map((x) => ({ id: x.id, name: x.name, cls: x.cls, ...as(x.guild), place: x.hideLocation ? "location hidden" : x.sealed ? "in a Sealed Chamber" : this.placeFor(viewer, x.areaId, facts), appearance: x.appearance, isPlayer: true, canJoin: this.cards.canJoin(viewer, x.id) })),
    ].filter((x) => !query || x.name.toLowerCase().includes(query));
  }

  /* ================= Realm_Map (Requirements 37, 38) ================= */

  /**
   * Every place on one viewer's Realm_Map, with `canEnter`'s answer for each. A Guild the
   * viewer can't see isn't there at all, and a Portal of their Guild's whose repository they
   * can't read shows only that it is private: no name, no counts.
   */
  mapView(viewer: SimPlayer): MapView {
    const facts = this.facts(viewer);
    const tally = this.repoCounts();
    const here = this.headcounts();
    const places: MapPlace[] = [];
    const none: MapCounts = { ghosts: 0, gremlins: 0, liches: 0, spikes: 0, forest: 0, horsemen: 0, mummies: 0, banshee: 0, here: 0 };
    /** Counts over repositories the viewer can read. */
    const sum = (repos: Iterable<string>): Partial<MapCounts> => {
      const c = { ghosts: 0, gremlins: 0, liches: 0, spikes: 0, horsemen: 0, mummies: 0, banshee: 0 };
      for (const r of repos) {
        if (!canEnter(facts, { kind: "crypt", id: r })) continue;
        const t = tally.get(r);
        c.ghosts += t?.ghosts ?? 0;
        c.gremlins += t?.gremlins ?? 0;
        c.liches += t?.liches ?? 0;
        c.spikes += t?.spikes ?? 0;
        const k = this.creaturesOf(r);
        c.horsemen += k.horsemen.length;
        c.mummies += k.mummies.length;
        c.banshee += k.banshee ? 1 : 0;
      }
      return c;
    };
    const at = (ref: AreaRef) => ({ here: here.get(`${ref.kind}:${ref.id}`) ?? 0 });
    const enter = (target: AccessTarget, reason: string, knock = false): MapPlace["enter"] => (canEnter(facts, target) ? { ok: true } : { ok: false, reason, ...(knock ? { knock: true as const } : {}) });
    const add = (group: MapPlace["group"], ref: AreaRef, label: string, counts: Partial<MapCounts>, ok: MapPlace["enter"], color?: string, keeper?: KeeperInfo | null) =>
      places.push({ ref, label, group, order: places.filter((p) => p.group === group).length, ...(color ? { color } : {}), counts: { ...none, ...counts }, enter: ok, ...(keeper ? { keeper } : {}) });

    const tavern: AreaRef = { kind: "tavern", id: this.world.realmId };
    add("tavern", tavern, "The Haunted Tavern", at(tavern), enter(tavern, "You aren't a member of this Realm."));

    // The primary Guild first, as at home; then the Player's other Guilds.
    const mine = [...new Set([viewer.guild, ...viewer.guilds])].map((id) => (viewer.guilds.includes(id) ? this.guildOf(id) : undefined)).filter((g): g is WorldGuild => !!g);
    const shown = new Set<string>();
    for (const g of mine) {
      const hall: AreaRef = { kind: "hall", id: g.id };
      add("hall", hall, `${g.name} Guild Hall`, { ...sum(g.repos), ...at(hall) }, enter(hall, "Only Guild members can enter this Hall."), g.color);
      const forest: AreaRef = { kind: "forest", id: g.id };
      add("forest", forest, mine.length > 1 ? `${g.name} Haunted Forest` : "The Haunted Forest", { ...at(forest), forest: this.openPool(g.id, viewer.readable).length }, enter(forest, "Only Guild members can enter this Guild's Haunted Forest."));
      this.portalRepos(g).forEach((repo, k) => {
        if (shown.has(repo)) return;
        shown.add(repo);
        const ref: AreaRef = { kind: "crypt", id: repo };
        if (canEnter(facts, ref)) add("crypt", ref, repo, { ...sum([repo]), ...at(ref) }, { ok: true }, this.world.repos[repo]!.color, this.keeperOf(repo));
        // Its ref names no repository; "/" can't be in a repository's name, so it is never a real one.
        else add("crypt", { kind: "crypt", id: privateCryptId(g.id, k) }, PRIVATE_REPO, {}, enter({ kind: "crypt", id: privateCryptId(g.id, k) }, "You don't have access."), undefined, this.keeperOf(repo));
      });
    }
    // Repositories GitHub lets the Player read outside their Guilds (no Portal, but the Crypt is open to them).
    for (const { repo } of portalOrder([...viewer.readable].filter((r) => !shown.has(r) && Object.hasOwn(this.world.repos, r)).map((r) => ({ repo: r })))) {
      const ref: AreaRef = { kind: "crypt", id: repo };
      add("crypt", ref, repo, { ...sum([repo]), ...at(ref) }, enter(ref, "You don't have access."), this.world.repos[repo]!.color, this.keeperOf(repo));
    }
    for (const a of warDoorOrder(this.warRoomsFor(viewer))) {
      const ref: AreaRef = { kind: "warroom", id: a.id };
      add("warroom", ref, `War Room: ${a.name}`, at(ref), enter(ref, "Only members of the two allied Guilds can enter this War Room."));
    }
    for (const g of this.world.guilds) {
      if (viewer.guilds.includes(g.id) || !canSeeGuild(facts, g.id)) continue;
      const ref: AreaRef = { kind: "hall", id: g.id };
      const knock = facts.foyer[g.id] === "knock";
      add("guild", ref, `${g.name} Foyer`, { ...sum(g.repos), ...at(ref) }, enter({ ...ref, foyer: true }, knock ? "Knock to enter" : "That Guild's Foyer is closed to visitors.", knock), g.color);
    }

    const [kind, id] = viewer.areaId.split(/:(.*)/s) as [AreaRef["kind"], string];
    return { places, current: { kind, id }, people: this.peopleFor(viewer, facts), ...(kind === "crypt" ? { rooms: this.mapRooms(viewer.areaId) } : {}) };
  }

  /** The Rooms of a Crypt and what stands in each (the Merge_Lich guards the Lobby's Vault). */
  private mapRooms(areaId: string): MapRoom[] {
    const a = this.area(areaId);
    const rooms = new Map<string, MapRoom>(a.layout.rooms.map((r) => [r.id, { id: r.id, label: r.label, i: r.i, j: r.j, w: r.w, d: r.d, counts: { ghosts: 0, gremlins: 0, liches: 0, spikes: 0 } }]));
    for (const e of a.entities.values()) {
      if (e.kind !== "ghost" && e.kind !== "gremlin" && e.kind !== "spike" && e.kind !== "lich") continue;
      const c = rooms.get(e.kind === "lich" ? "" : e.room)?.counts;
      if (!c) continue;
      if (e.kind === "ghost") c.ghosts++;
      else if (e.kind === "gremlin") c.gremlins++;
      else if (e.kind === "lich") c.liches++;
      else c.spikes++;
    }
    return [...rooms.values()];
  }

  /** People standing in each Area: Players who share their location, and the Demo_Realm's cast. */
  private headcounts(): Map<string, number> {
    const n = new Map<string, number>();
    const add = (areaId: string | undefined) => areaId && n.set(areaId, (n.get(areaId) ?? 0) + 1);
    for (const p of this.players.values()) if (!p.hideLocation) add(p.areaId);
    for (const x of this.world.people) add(this.castArea(x.id));
    return n;
  }

  /** Enemy counts of every repository, in one pass (Spike_Traps as drawn: at most three per file). */
  private repoCounts(): Map<string, Counts> {
    const n = new Map<string, Counts>();
    const of = (repo: string): Counts => {
      let c = n.get(repo);
      if (!c) n.set(repo, (c = { ghosts: 0, gremlins: 0, liches: 0, spikes: 0 }));
      return c;
    };
    for (const g of this.ghosts.values()) of(g.repo).ghosts++;
    for (const i of this.issues.values()) of(i.repo).gremlins++;
    for (const l of this.allLiches()) of(l.repo).liches++;
    for (const [repo, files] of this.spikes) for (const errors of files.values()) of(repo).spikes += Math.min(3, errors);
    return n;
  }

  private card(viewer: SimPlayer, id: string): Card | null {
    const readable = this.facts(viewer).readableRepos;
    const person = this.people.get(id);
    if (person) {
      const g = this.guildFor(viewer, person.guild);
      return {
        id,
        name: person.name,
        cls: person.cls,
        guild: g.guild,
        guildName: g.guildName,
        guildmaster: g.visible && !!person.guildmaster,
        timeZone: person.tz,
        status: person.status,
        quest: readable.has(person.questRepo) ? person.quest : "On a quest",
        trophies: person.trophies,
        appearance: this.appearanceOf(person),
        isSelf: false,
        canJoin: this.cards.canJoin(viewer, id),
        ...this.buffCard(this.npcBuffs.get(id)),
        ...this.busyCard(this.world.isDemo && this.clock ? (demoBusyUntil(id, this.clock()) ?? 0) : 0),
      };
    }
    const other = this.players.get(id);
    if (!other) return null;
    const self = other.id === viewer.id;
    const questRepo = [...other.claimed].map((c) => c.split(":")[1]?.split("#")[0] ?? "").find(Boolean);
    const quest = other.claimed.size === 0 ? "Looking for a quest" : questRepo && readable.has(questRepo) ? `On a quest in ${questRepo}` : "On a quest";
    // A Guild the viewer can't see (a secret team) is redacted, with its trophies.
    const g = self ? { guild: other.guild, guildName: this.guildOf(other.guild)?.name ?? other.guild, visible: true } : this.guildFor(viewer, other.guild);
    return {
      id,
      name: other.name,
      cls: other.cls,
      guild: g.guild,
      guildName: g.guildName,
      guildmaster: g.visible && other.guildmasterOf.includes(other.guild),
      ...(other.timeZone ? { timeZone: other.timeZone } : {}),
      status: other.sealed ? "In a Sealed Chamber" : other.status || (other.isGuest ? "Here for the Kiroween demo" : "Adventuring"),
      quest,
      trophies: this.world.isDemo ? ["First steps in Hollowmere"] : g.visible ? this.trophiesFor(this.facts(viewer), (this.guildOf(other.guild)?.trophies ?? []).slice(-3)) : [],
      appearance: other.appearance,
      isSelf: self,
      canJoin: !self && this.cards.canJoin(viewer, id),
      xp: self ? other.xp : undefined,
      ...this.buffCard(other.buffUntil),
      // The Player chose to share it, so every viewer (and they themselves) sees "In a meeting until …".
      ...this.busyCard(other.busyUntil),
    };
  }

  /* ================= Snapshots and messages ================= */

  /** Enemies in a Guild's Crypts, counting only repositories the viewer can read. */
  guildCounts(guildId: string, viewer: SimPlayer): Counts {
    const facts = this.facts(viewer);
    const repos = new Set((this.guildOf(guildId)?.repos ?? []).filter((r) => canEnter(facts, { kind: "crypt", id: r })));
    let ghosts = 0;
    let gremlins = 0;
    let spikes = 0;
    for (const g of this.ghosts.values()) if (repos.has(g.repo)) ghosts++;
    for (const i of this.issues.values()) if (repos.has(i.repo)) gremlins++;
    for (const [repo, files] of this.spikes) if (repos.has(repo)) for (const n of files.values()) spikes += Math.min(3, n);
    return { ghosts, gremlins, liches: this.allLiches().filter((l) => repos.has(l.repo)).length, spikes };
  }

  private broadcastCounts(): void {
    this.sendPortals();
    for (const p of this.players.values()) this.notify(p.id, { kind: "counts", counts: this.guildCounts(p.visitor ? p.areaId.slice(5) : p.guild, p) });
  }

  snapshot(id: string, seq: number, wire: (e: Entity) => Entity): AreaSnapshot | null {
    const p = this.players.get(id);
    if (!p) return null;
    const a = this.area(p.areaId);
    const facts = this.facts(p);
    const [kind, gid] = a.id.split(":") as [string, string];
    const guildName = this.guildOf(gid)?.name ?? "";
    const portals = kind === "hall" ? this.portalsIn(p, a.id) : null;
    p.portals = portals ? JSON.stringify(portals) : "";
    return {
      areaId: a.id,
      layoutKey: this.layoutKey(facts, a.id),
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
        guildmasterOf: [...p.guildmasterOf],
        sealed: p.sealed,
        leaderboard: p.onLeaderboard,
        ...(p.guildmasterOf.includes(p.guild) && this.guildOf(p.guild)
          ? { guildSettings: { foyer: this.guildOf(p.guild)!.foyer, openLabels: [...(this.guildOf(p.guild)!.openLabels ?? CONFIG.openLabels)], slack: this.guildOf(p.guild)!.slack, leaderboard: this.guildOf(p.guild)!.leaderboard !== false } }
          : {}),
      },
      entities: [...a.entities.values()].filter((e) => this.shows(p, e.id)).map(wire),
      vaultOpen: this.vaultOpenIn(a.id),
      visitor: p.visitor,
      counts: this.guildCounts(p.visitor ? gid : p.guild, p),
      topics: Object.fromEntries(a.topics),
      ...(kind === "hall" || kind === "crypt" ? { keepers: this.keepersIn(p, a.id), creatures: this.creaturesIn(p, a.id) } : {}),
      ...(portals ? { portals } : {}),
      ...(kind === "hall" && this.guildOf(gid)?.slack ? { slack: this.guildOf(gid)!.slack } : {}),
      hunt: kind === "forest" ? this.huntInfo(gid) : null,
      ...(kind === "hall" ? { trophies: this.trophiesFor(facts, this.guildOf(gid)?.trophies ?? []) } : {}),
      ...(kind === "warroom" && this.allianceOf(gid) ? { warRoom: this.warRoomInfo(p, this.allianceOf(gid)!) } : {}),
      realmId: this.world.realmId,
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
