import {
  findRoomForFile,
  forestSpawnPoints,
  generateCryptLayout,
  generateForestLayout,
  generateHallLayout,
  generateTavernLayout,
  hashString,
  roomHaunt,
  roomSlot,
  TAVERN_TOPICS,
  type AreaLayout,
  type AreaRef,
  type Facing,
} from "@reporealm/shared";
import { classLook, HAIRS, LOOKS, SKINS, type Look } from "../forge/characters.ts";
import type { BubbleKind } from "../forge/fx.ts";
import type { CharacterEntity, ChestEntity, CreatureEntity, Entity, FamiliarEntity, GhostEntity, GremlinEntity, LichEntity, SpikeEntity } from "../world/model.ts";
import { DEMO_NOW, GHOSTS, GUILDS, ISSUES, LINT, OPEN_LABELS, PEOPLE, PRS, REPO_COLORS, REPOS, type DemoGhost, type DemoIssue, type DemoPerson } from "./realm.ts";

export const SELF_ID = "you";
export const SELF_GUILD = "frontend";
export const SELF_NAME = "Wandering Soul #7";
export const FAMILIAR_ID = "kiro";

export interface PoolItem {
  itemKey: string;
  title: string;
  repo: string;
  size: "S" | "M" | "L";
  source: "issue" | "ghost";
  ref: string;
  labels: string[];
}

/** A test run as the CLI would submit it. The only way Ghosts change. */
export interface TestRun {
  repo: string;
  runId: string;
  testFiles: string[];
  results: { testId: string; testFile: string; status: "pass" | "fail"; message?: string }[];
}

export type RealmEvent =
  | { kind: "ghostRose"; ghost: GhostEntity }
  | { kind: "ghostBanished"; ghost: GhostEntity; by?: string }
  | { kind: "lichHit"; lich: LichEntity; damage: number }
  | { kind: "lichDefeated"; lich: LichEntity }
  | { kind: "lichSummoned"; lich: LichEntity }
  | { kind: "xp"; amount: number; reason: string };

function personLook(p: DemoPerson): Look {
  const base = classLook(p.cls, p.name);
  return { ...base, hair: HAIRS[p.hair] ?? base.hair, hairStyle: p.hairStyle, skin: SKINS[p.skin] ?? base.skin };
}

export function readableRepos(guildId: string): Set<string> {
  const g = GUILDS.find((x) => x.id === guildId);
  return new Set(g?.repos ?? []);
}

export function sizeOf(labels: string[]): "S" | "M" | "L" {
  const s = labels.find((l) => l.startsWith("size:"));
  return s === "size:L" ? "L" : s === "size:M" ? "M" : "S";
}

/** The in-browser stand-in for the RepoRealm server: Areas, enemies, people, and the demo script. */
export class DemoRealm {
  readonly layouts = new Map<string, AreaLayout>();
  readonly areas = new Map<string, Map<string, Entity>>();
  readonly ghosts = new Map<string, GhostEntity>();
  readonly issues = new Map<string, DemoIssue & { claimant?: string }>();
  readonly people = new Map<string, DemoPerson>();
  readonly looks = new Map<string, Look>();
  readonly where = new Map<string, string>();
  lich: LichEntity | null = null;
  lichArea = "crypt:hollowmere-web";
  vaultOpen = false;
  private runCounter = 0;
  readonly events: RealmEvent[] = [];
  readonly heroLook = LOOKS.hero();

  constructor() {
    for (const p of PEOPLE) {
      this.people.set(p.id, p);
      this.looks.set(p.id, personLook(p));
    }
    for (const i of ISSUES) this.issues.set(`${i.repo}#${i.number}`, { ...i });
    for (const g of GHOSTS) this.addGhostState(g);
    const pr = PRS[0]!;
    this.lich = { id: `lich:${pr.repo}#${pr.number}`, kind: "lich", x: 0, y: 0, repo: pr.repo, pr: pr.number, title: pr.title, hp: pr.failing.length, maxHp: 6, failing: [...pr.failing] };
  }

  /* ---------------- Areas ---------------- */

  layout(areaId: string): AreaLayout {
    const hit = this.layouts.get(areaId);
    if (hit) return hit;
    const [kind, id] = areaId.split(":") as [string, string];
    let layout: AreaLayout;
    if (kind === "hall") {
      const g = GUILDS.find((x) => x.id === id)!;
      layout = generateHallLayout({ guildId: g.id, guildName: g.name, color: g.color, crypts: g.repos.map((r) => ({ repo: r, color: REPO_COLORS[r] ?? "#4aa0ff" })) });
    } else if (kind === "crypt") {
      layout = generateCryptLayout({ repo: id, files: REPOS[id] ?? [], at: DEMO_NOW });
    } else if (kind === "forest") {
      layout = generateForestLayout(id);
    } else {
      layout = generateTavernLayout("demo");
    }
    this.layouts.set(areaId, layout);
    return layout;
  }

  areaIdFor(ref: AreaRef): string {
    switch (ref.kind) {
      case "hall":
        return `hall:${ref.id === "home" ? SELF_GUILD : ref.id}`;
      case "crypt":
        return `crypt:${ref.id}`;
      case "forest":
        return `forest:${ref.id === "home" ? SELF_GUILD : ref.id}`;
      default:
        return "tavern:demo";
    }
  }

  entities(areaId: string): Map<string, Entity> {
    let m = this.areas.get(areaId);
    if (m) return m;
    m = new Map();
    this.areas.set(areaId, m);
    this.populate(areaId, m);
    return m;
  }

  private npc(p: DemoPerson, x: number, y: number, extra: Partial<CharacterEntity> = {}): CharacterEntity {
    this.where.set(p.id, "");
    return {
      id: p.id,
      kind: "npc",
      x,
      y,
      name: p.name,
      cls: p.cls,
      look: this.looks.get(p.id)!,
      guild: p.guild,
      view: "front",
      flip: false,
      pose: "idle",
      vx: 0,
      vy: 0,
      ...extra,
    };
  }

  private populate(areaId: string, m: Map<string, Entity>): void {
    const layout = this.layout(areaId);
    const [kind, id] = areaId.split(":") as [string, string];
    if (kind === "tavern") {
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
        const p = this.people.get(pid)!;
        const e = this.npc(p, s.x, s.y, { pose: "sit", seat: { zone, facing: s.facing } });
        applySeatFacing(e, s.facing);
        m.set(e.id, e);
        this.where.set(pid, areaId);
      }
      const keeper: CharacterEntity = {
        id: "moss",
        kind: "npc",
        x: 1.6,
        y: 4.5,
        name: "Old Moss",
        cls: "bard",
        look: LOOKS.barkeep(),
        guild: "resident",
        view: "front",
        flip: false,
        pose: "idle",
        vx: 0,
        vy: 0,
        home: { x: 1.5, y: 4.5, r: 2.6 },
      };
      m.set(keeper.id, keeper);
      m.set("hazel", resident("hazel", "Hazel the Hedge Witch", 9.4, 1.6, "warlock", LOOKS.witch("hazel"), "cast"));
      return;
    }
    if (kind === "hall") {
      const g = GUILDS.find((x) => x.id === id)!;
      const members = PEOPLE.filter((p) => p.guild === g.id && !this.where.get(p.id));
      const spots: [number, number][] = [
        [layout.w / 2 + 4, 5],
        [5, 9],
        [layout.w / 2 - 3, 4],
      ];
      members.slice(0, 2).forEach((p, k) => {
        const [x, y] = spots[k]!;
        const e = this.npc(p, x, y, { home: { x, y, r: 2.5 } });
        m.set(e.id, e);
        this.where.set(p.id, areaId);
      });
      if (g.id === SELF_GUILD) {
        const mira = this.people.get("mira")!;
        if (!m.has("mira")) {
          const e = this.npc(mira, layout.w / 2 + 3, 5.2, { home: { x: layout.w / 2 + 3, y: 5.2, r: 2 } });
          m.set(e.id, e);
          this.where.set("mira", areaId);
        }
      }
      return;
    }
    if (kind === "crypt") {
      this.syncCryptEnemies(id, m);
      const root = layout.rooms.find((r) => r.id === "")!;
      if (this.lich && this.lich.repo === id) {
        const vault = layout.zones.find((z) => z.kind === "vault")!;
        this.lich.x = vault.i + 1.5;
        this.lich.y = vault.j + 2.2;
        m.set(this.lich.id, this.lich);
      }
      void root;
      const chest = layout.props.find((p) => p.kind === "chest");
      if (chest) {
        const c: ChestEntity = { id: `chest:${id}`, kind: "chest", x: chest.i + 0.5, y: chest.j + 0.5, opened: false };
        m.set(c.id, c);
        layout.props.splice(layout.props.indexOf(chest), 1);
      }
      return;
    }
    if (kind === "forest") {
      m.set("morwen", resident("morwen", "Morwen of the Wood", 16.4, 14.5, "oracle", LOOKS.witch("morwen"), "idle"));
      this.syncForest(id, m);
    }
  }

  /** Recreate Ghost, Gremlin, and spike entities in a Crypt from realm state. */
  syncCryptEnemies(repo: string, m: Map<string, Entity>): void {
    const layout = this.layout(`crypt:${repo}`);
    const taken = new Set<string>();
    for (const [id, e] of m) if (e.kind === "ghost" || e.kind === "gremlin" || e.kind === "spike") m.delete(id);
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
    for (const l of LINT) {
      if (l.repo !== repo) continue;
      const room = layout.rooms.find((r) => r.id === l.room) ?? layout.rooms[0]!;
      for (let k = 0; k < Math.min(3, l.errors); k++) {
        const pos = roomSlot(layout, room.id, `spike:${l.file}:${k}`, taken);
        const e: SpikeEntity = { id: `spike:${repo}:${l.file}:${k}`, kind: "spike", x: pos.x, y: pos.y, repo, file: l.file, errors: l.errors, room: room.id };
        m.set(e.id, e);
      }
    }
  }

  /** Room health targets for a Crypt. */
  hauntTargets(repo: string): Map<string, number> {
    const layout = this.layout(`crypt:${repo}`);
    const m = this.entities(`crypt:${repo}`);
    const counts = new Map<string, { ghosts: number; gremlins: number; spikes: number }>();
    for (const r of layout.rooms) counts.set(r.id, { ghosts: 0, gremlins: 0, spikes: 0 });
    for (const e of m.values()) {
      if (e.kind !== "ghost" && e.kind !== "gremlin" && e.kind !== "spike") continue;
      const c = counts.get(e.room);
      if (!c) continue;
      if (e.kind === "ghost") c.ghosts++;
      else if (e.kind === "gremlin") c.gremlins++;
      else c.spikes++;
    }
    const out = new Map<string, number>();
    for (const [id, c] of counts) out.set(id, roomHaunt(c));
    return out;
  }

  /* ---------------- Ghosts (via Test_Runs only) ---------------- */

  private addGhostState(g: DemoGhost, claimant?: string): GhostEntity {
    const e: GhostEntity = { id: `ghost:${g.repo}:${g.testId}`, kind: "ghost", x: 0, y: 0, repo: g.repo, testId: g.testId, testFile: g.testFile, message: g.message, room: "", claimant };
    this.ghosts.set(e.id, e);
    return e;
  }

  /** Apply a test run: failing tests rise as Ghosts, passing ones are banished. */
  ingestTestRun(run: Omit<TestRun, "runId">, by?: string): void {
    const full: TestRun = { ...run, runId: `run-${++this.runCounter}` };
    const area = this.entities(`crypt:${full.repo}`);
    for (const r of full.results) {
      const id = `ghost:${full.repo}:${r.testId}`;
      const existing = this.ghosts.get(id);
      if (r.status === "fail" && !existing) {
        const g = this.addGhostState({ repo: full.repo, testId: r.testId, testFile: r.testFile, message: r.message ?? "Test failed" });
        this.syncCryptEnemies(full.repo, area);
        this.events.push({ kind: "ghostRose", ghost: g });
      } else if (r.status === "pass" && existing) {
        this.ghosts.delete(id);
        area.delete(id);
        this.events.push({ kind: "ghostBanished", ghost: existing, by });
        if (existing.claimant === SELF_ID) this.events.push({ kind: "xp", amount: 25, reason: "Ghost banished" });
      }
    }
  }

  /** Apply a pull request test run to the Merge Lich. HP is the failing count; never negative. */
  ingestPrRun(failing: string[]): void {
    const lich = this.lich;
    if (!lich) return;
    const passedNow = lich.failing.filter((t) => !failing.includes(t)).length;
    lich.failing = [...failing];
    lich.hp = Math.max(0, failing.length);
    lich.maxHp = Math.max(lich.maxHp, lich.hp);
    if (passedNow > 0) {
      this.events.push({ kind: "lichHit", lich, damage: passedNow });
      this.events.push({ kind: "xp", amount: 15 * passedNow, reason: `${passedNow} damage to the Merge Lich` });
    }
    if (lich.hp === 0) {
      this.entities(this.lichArea).delete(lich.id);
      this.vaultOpen = true;
      this.events.push({ kind: "lichDefeated", lich });
      this.lich = null;
    }
  }

  summonLich(): LichEntity {
    const pr = PRS[0]!;
    const number = this.lich ? this.lich.pr : pr.number + 3;
    const failing = [...pr.failing, "src/routes/checkout.test.tsx > checkout > keeps the cart after midnight", "tests/haunted-checkout.spec.ts > haunted checkout > pays in silver"];
    const area = this.entities(this.lichArea);
    if (this.lich) area.delete(this.lich.id);
    const layout = this.layout(this.lichArea);
    const vault = layout.zones.find((z) => z.kind === "vault")!;
    this.lich = { id: `lich:${pr.repo}#${number}`, kind: "lich", x: vault.i + 1.5, y: vault.j + 2.2, repo: pr.repo, pr: number, title: number === pr.number ? pr.title : "Midnight checkout v2", hp: failing.length, maxHp: failing.length, failing };
    area.set(this.lich.id, this.lich);
    this.vaultOpen = false;
    this.events.push({ kind: "lichSummoned", lich: this.lich });
    return this.lich;
  }

  /* ---------------- Claims ---------------- */

  claim(e: Entity, who: string): boolean {
    if (e.kind === "ghost") {
      if (e.claimant && e.claimant !== who) return false;
      e.claimant = who;
      return true;
    }
    if (e.kind === "gremlin") {
      const is = this.issues.get(`${e.repo}#${e.number}`);
      if (!is || (is.claimant && is.claimant !== who)) return false;
      is.claimant = who;
      e.claimant = who;
      return true;
    }
    return false;
  }

  release(e: Entity, who: string): void {
    if (e.kind === "ghost" && e.claimant === who) e.claimant = undefined;
    if (e.kind === "gremlin" && e.claimant === who) {
      e.claimant = undefined;
      const is = this.issues.get(`${e.repo}#${e.number}`);
      if (is) is.claimant = undefined;
    }
  }

  /* ---------------- Haunted Forest ---------------- */

  openPool(guildId: string, viewerGuild: string): PoolItem[] {
    const g = GUILDS.find((x) => x.id === guildId);
    const repos = new Set(g?.repos ?? []);
    const readable = readableRepos(viewerGuild);
    const out: PoolItem[] = [];
    for (const is of this.issues.values()) {
      if (!repos.has(is.repo) || !readable.has(is.repo) || is.claimant) continue;
      if (!is.labels.some((l) => OPEN_LABELS.includes(l))) continue;
      out.push({ itemKey: `issue:${is.repo}#${is.number}`, title: `#${is.number} ${is.title}`, repo: is.repo, size: sizeOf(is.labels), source: "issue", ref: `${is.number}`, labels: is.labels });
    }
    for (const gh of this.ghosts.values()) {
      if (!repos.has(gh.repo) || !readable.has(gh.repo) || gh.claimant) continue;
      const short = gh.testId.split(" > ").slice(1).join(" › ");
      out.push({ itemKey: `ghost:${gh.repo}:${gh.testId}`, title: `Ghost: ${short}`, repo: gh.repo, size: "S", source: "ghost", ref: gh.testId, labels: [] });
    }
    return out.sort((a, b) => a.itemKey.localeCompare(b.itemKey));
  }

  syncForest(guildId: string, m: Map<string, Entity>): void {
    const layout = this.layout(`forest:${guildId}`);
    for (const [id, e] of m) if (e.kind === "creature") m.delete(id);
    const pool = this.openPool(guildId, SELF_GUILD);
    const spots = forestSpawnPoints(layout, guildId, pool.length);
    pool.forEach((item, k) => {
      const s = spots[k];
      if (!s) return;
      const c: CreatureEntity = { id: `creature:${item.itemKey}`, kind: "creature", x: s.x, y: s.y, size: item.size, itemKey: item.itemKey, title: item.title, repo: item.repo, source: item.source, ref: item.ref, flip: k % 2 === 0, home: { ...s } };
      m.set(c.id, c);
    });
  }

  claimPoolItem(itemKey: string, who: string): boolean {
    if (itemKey.startsWith("issue:")) {
      const is = this.issues.get(itemKey.slice(6));
      if (!is || is.claimant) return false;
      is.claimant = who;
    } else {
      const gh = this.ghosts.get(itemKey);
      if (!gh || gh.claimant) return false;
      gh.claimant = who;
    }
    for (const [areaId, m] of this.areas) {
      if (areaId.startsWith("forest:")) m.delete(`creature:${itemKey}`);
      if (areaId.startsWith("crypt:")) {
        const repo = areaId.slice(6);
        const gid = itemKey.startsWith("issue:") ? `gremlin:${itemKey.slice(6)}` : itemKey;
        const e = m.get(gid);
        if (e && (e.kind === "ghost" || e.kind === "gremlin")) e.claimant = who;
        void repo;
      }
    }
    return true;
  }

  /* ---------------- People ---------------- */

  familiar(x: number, y: number): FamiliarEntity {
    return { id: FAMILIAR_ID, kind: "familiar", x, y, owner: SELF_ID, name: "Kiro", action: "follow", pose: "idle", flip: false };
  }

  selfEntity(x: number, y: number, look: Look): CharacterEntity {
    return { id: SELF_ID, kind: "player", x, y, name: SELF_NAME, cls: "ghost-hunter", look, guild: SELF_GUILD, view: "front", flip: false, pose: "idle", vx: 0, vy: 0 };
  }

  /** Per-guild counts for the HUD outside Crypts. */
  guildCounts(guildId: string): { ghosts: number; gremlins: number; liches: number; spikes: number } {
    const repos = readableRepos(guildId);
    let ghosts = 0;
    let gremlins = 0;
    let spikes = 0;
    for (const g of this.ghosts.values()) if (repos.has(g.repo)) ghosts++;
    for (const i of this.issues.values()) if (repos.has(i.repo)) gremlins++;
    for (const l of LINT) if (repos.has(l.repo)) spikes += Math.min(3, l.errors);
    return { ghosts, gremlins, liches: this.lich && repos.has(this.lich.repo) ? 1 : 0, spikes };
  }

  topicOf(zoneId: string): string {
    const k = Number(zoneId.split("-")[1] ?? "1");
    return k === 1 ? "Lich watch party" : TAVERN_TOPICS[k - 2] ?? "Open table";
  }

  hashSeed(id: string): number {
    return hashString(id) % 1000;
  }
}

/** Scripted residents of the demo world (not coworkers, so no encounters or cards). */
export const RESIDENTS: Record<string, string> = {
  moss: "Old Moss",
  hazel: "Hazel the Hedge Witch",
  morwen: "Morwen of the Wood",
};

function resident(id: string, name: string, x: number, y: number, cls: CharacterEntity["cls"], look: Look, idlePose: CharacterEntity["pose"]): CharacterEntity {
  // Both witches face down-right toward the camera, over their cauldrons.
  return { id, kind: "npc", x, y, name, cls, look, guild: "resident", view: "front", flip: false, pose: idlePose, idlePose, vx: 0, vy: 0 };
}

export function applySeatFacing(e: CharacterEntity, facing: Facing): void {
  // Screen direction of each grid facing: +j → down-left, -j → up-right, +i → down-right, -i → up-left.
  e.view = facing === "+j" || facing === "+i" ? "front" : "back";
  e.flip = facing === "+j" || facing === "-i";
}

export const TAVERN_CHATTER: { who: string; body: string; bubble: BubbleKind }[] = [
  { who: "rowan", body: "The lich in web is down to 4 HP. Who's pushing next?", bubble: "sword" },
  { who: "juno", body: "Anyone want to pair on the tokens ghost after lunch?", bubble: "question" },
  { who: "kip", body: "Rust vs Go table is open, bring snacks.", bubble: "note" },
  { who: "sable", body: "Blood Moon Hunt on Friday. Bring your dice.", bubble: "dots" },
  { who: "theo", body: "Release notes are up on the notice board.", bubble: "scroll" },
  { who: "iris", body: "Back from my Sealed Chamber, what did I miss?", bubble: "dots" },
  { who: "bram", body: "Coffee is the real Familiar.", bubble: "heart" },
  { who: "ada", body: "Fixed the candle flicker. Torches are lit in components!", bubble: "heart" },
];
