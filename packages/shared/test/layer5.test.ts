import { describe, expect, it } from "vitest";
import { canSeeLeaderboard, type AccessFacts } from "../src/access.ts";
import { CONFIG } from "../src/config.ts";
import { awardFor } from "../src/domain/progress.ts";
import type { ChestEntity } from "../src/entities.ts";
import { RealmSim } from "../src/sim/realm.ts";
import type { WorldDef } from "../src/sim/world.ts";

/**
 * Task 44: Guild leaderboards (opt-in, Guild switch, who may read them) and Loot_Buffs
 * (spike immunity, no XP, chests once per Player) in the simulation (Requirements 29, 30).
 */

const NOW = 1_800_000_000_000;

function world(over: { foyer?: "open" | "knock" | "hidden"; leaderboard?: boolean } = {}): WorldDef {
  const files = (paths: string[]) => paths.map((path) => ({ path, bytes: 4000, lastModified: NOW - 86_400_000 }));
  return {
    realmId: "gh-1",
    name: "Crypt Keepers",
    isDemo: false,
    guilds: [
      { id: "web", name: "Web", color: "#4aa0ff", emblem: 1, foyer: over.foyer ?? "open", repos: ["spellbook"], motto: "", trophies: [], slack: "", ...(over.leaderboard !== undefined ? { leaderboard: over.leaderboard } : {}) },
      { id: "data", name: "Data", color: "#52a852", emblem: 2, foyer: "open", repos: ["ledger"], motto: "", trophies: [], slack: "" },
    ],
    repos: {
      spellbook: { name: "spellbook", fullName: "crypt-keepers/spellbook", color: "#4aa0ff", files: files(["src/fire.ts", "src/fire.test.ts", "src/ui/wand.tsx"]), at: NOW },
      ledger: { name: "ledger", fullName: "crypt-keepers/ledger", color: "#52a852", files: files(["src/ledger.ts", "src/ledger.test.ts"]), at: NOW },
    },
    people: [],
  };
}

const ENTRIES = [
  { id: "mira", name: "Mira", xp: 120, rank: 1 },
  { id: "theo", name: "Theo", xp: 40, rank: 2 },
];

describe("Guild leaderboard (Requirement 29)", () => {
  it("members read it; others only from inside an open Foyer", () => {
    const sim = new RealmSim({ world: world(), allowDebug: true, rng: () => 0.5 });
    sim.setLeaderboard("web", ENTRIES);
    sim.join({ id: "mira", name: "Mira", guild: "web", isGuest: false });
    sim.join({ id: "dana", name: "Dana", guild: "data", isGuest: false });
    expect(sim.request("mira", { kind: "leaderboard", guildId: "web" })).toMatchObject({ guildId: "web", guildName: "Web", enabled: true, entries: ENTRIES });
    // Dana in her own Hall: not Web's member, not in its Foyer.
    expect(sim.request("dana", { kind: "leaderboard", guildId: "web" })).toBeNull();
    sim.act("dana", { type: "travel", to: { kind: "hall", id: "web" }, visitor: true });
    expect(sim.players.get("dana")!.areaId).toBe("hall:web");
    expect(sim.request("dana", { kind: "leaderboard", guildId: "web" })?.entries).toEqual(ENTRIES);
    // Once the Foyer is `knock`, a visitor sees nothing.
    sim.setWorld(world({ foyer: "knock" }));
    expect(sim.request("dana", { kind: "leaderboard", guildId: "web" })).toBeNull();
    // Unknown Guilds answer nothing.
    expect(sim.request("mira", { kind: "leaderboard", guildId: "nope" })).toBeNull();
  });

  it("only an open Foyer lets visitors read it, and never a Guest outside the Demo_Realm", () => {
    const facts = (foyer: "open" | "knock" | "hidden", over: Partial<AccessFacts> = {}): AccessFacts => ({ isGuest: false, realmIsDemo: false, realmMember: true, guildsOf: new Set(["data"]), readableRepos: new Set(), foyer: { web: foyer }, admittedByKnock: new Set(), ...over });
    expect(canSeeLeaderboard(facts("open"), "web", true)).toBe(true);
    expect(canSeeLeaderboard(facts("open"), "web", false)).toBe(false);
    expect(canSeeLeaderboard(facts("knock", { admittedByKnock: new Set(["web"]) }), "web", true)).toBe(false);
    expect(canSeeLeaderboard(facts("hidden"), "web", true)).toBe(false);
    expect(canSeeLeaderboard(facts("open"), "data", false)).toBe(true);
    expect(canSeeLeaderboard(facts("open", { isGuest: true }), "data", false)).toBe(false);
    expect(canSeeLeaderboard(facts("open", { realmMember: false }), "data", false)).toBe(false);
  });

  it("a Guild switched off shows no ranking", () => {
    const sim = new RealmSim({ world: world({ leaderboard: false }), allowDebug: true });
    sim.setLeaderboard("web", ENTRIES);
    sim.join({ id: "mira", name: "Mira", guild: "web", isGuest: false });
    expect(sim.request("mira", { kind: "leaderboard", guildId: "web" })).toMatchObject({ enabled: false, entries: [] });
  });

  it("the opt-in is off by default, and turning it on tells the host to persist it", () => {
    const sim = new RealmSim({ world: world(), allowDebug: true });
    sim.join({ id: "mira", name: "Mira", guild: "web", isGuest: false });
    expect(sim.players.get("mira")!.onLeaderboard).toBe(false);
    sim.drain();
    sim.act("mira", { type: "settings", leaderboard: true });
    const out = sim.drain();
    expect(out).toContainEqual({ to: "host", event: { kind: "player-settings", playerId: "mira", leaderboard: true } });
    expect(out.some((o) => o.to === "player" && o.id === "mira" && o.notify.kind === "self" && o.notify.leaderboard === true)).toBe(true);
    // The same value again changes nothing.
    sim.act("mira", { type: "settings", leaderboard: true });
    expect(sim.drain().some((o) => o.to === "host")).toBe(false);
    // A rejoin carries the stored setting.
    sim.leave("mira");
    sim.join({ id: "mira", name: "Mira", guild: "web", isGuest: false, leaderboard: true });
    expect(sim.players.get("mira")!.onLeaderboard).toBe(true);
  });

  it("the Demo_Realm ranks its cast, and a Guest appears once they opt in", () => {
    const sim = new RealmSim({ allowDebug: true });
    sim.join({ id: "guest-1", name: "Wandering Soul", guild: "frontend", isGuest: true, xp: 2000 });
    const before = sim.request("guest-1", { kind: "leaderboard", guildId: "frontend" })!;
    expect(before.enabled).toBe(true);
    expect(before.entries.map((e) => e.id)).toEqual(["mira", "ada", "theo"]);
    expect(before.entries.map((e) => e.rank)).toEqual([1, 2, 3]);
    sim.act("guest-1", { type: "settings", leaderboard: true });
    const after = sim.request("guest-1", { kind: "leaderboard", guildId: "frontend" })!;
    expect(after.entries[0]).toMatchObject({ id: "guest-1", xp: 2000, rank: 1 });
    // Nothing about presence: only id, name, XP, and rank.
    for (const e of after.entries) expect(Object.keys(e).sort()).toEqual(["id", "name", "rank", "xp"]);
  });
});

describe("Loot_Buffs and Loot_Chests (Requirement 30)", () => {
  function inCrypt(): { sim: RealmSim; spike: { x: number; y: number } } {
    const sim = new RealmSim({ world: world(), allowDebug: true, rng: () => 0.5 });
    sim.join({ id: "mira", name: "Mira", guild: "web", readable: ["spellbook"], isGuest: false, xp: 0 });
    sim.act("mira", { type: "debug:travel", areaId: "crypt:spellbook" });
    sim.setRepoSpikes("spellbook", [{ filePath: "src/fire.ts", errorCount: 1 }]);
    const spike = [...sim.entitiesOf("crypt:spellbook").values()].find((e) => e.kind === "spike")!;
    expect(spike).toBeDefined();
    return { sim, spike };
  }
  const stand = (sim: RealmSim, at: { x: number; y: number }, seconds: number) => {
    for (let k = 0; k < seconds * 10; k++) {
      sim.act("mira", { type: "debug:teleport", x: at.x, y: at.y });
      sim.tick(0.1);
    }
  };

  it("Spike_Traps take HP without a buff", () => {
    const { sim, spike } = inCrypt();
    stand(sim, spike, 3);
    expect(sim.players.get("mira")!.hp).toBeLessThan(CONFIG.playerMaxHp);
  });

  it("a buffed Player stands on spikes unharmed, shows the aura and card badge, and gets no XP for it", () => {
    const { sim, spike } = inCrypt();
    sim.grantBuff("mira", 60);
    const me = sim.entitiesOf("crypt:spellbook").get("mira")!;
    expect(me).toMatchObject({ buff: "loot" });
    expect(sim.request("mira", { kind: "card", id: "mira" })?.buff).toEqual({ kind: "loot", minutesLeft: 1 });
    stand(sim, spike, 5);
    expect(sim.players.get("mira")!.hp).toBe(CONFIG.playerMaxHp);
    expect(sim.players.get("mira")!.xp).toBe(0);
    // After it wears off, the spikes bite again.
    stand(sim, spike, 60);
    expect((sim.entitiesOf("crypt:spellbook").get("mira") as { buff?: string }).buff).toBeUndefined();
    expect(sim.request("mira", { kind: "card", id: "mira" })?.buff).toBeUndefined();
    expect(sim.players.get("mira")!.hp).toBeLessThan(CONFIG.playerMaxHp);
  });

  it("a Loot_Chest appears in its Room, each Player opens it once, and it leaves after its time", () => {
    const { sim } = inCrypt();
    sim.addLootChest("spellbook", "chest:spellbook:abcdef1", "src/ui", 120, { by: "Mira" });
    const chest = sim.entitiesOf("crypt:spellbook").get("chest:spellbook:abcdef1") as ChestEntity | undefined;
    expect(chest).toMatchObject({ kind: "chest", loot: true, opened: false });
    sim.drain();
    sim.act("mira", { type: "debug:teleport", x: chest!.x, y: chest!.y });
    sim.act("mira", { type: "chest", id: chest!.id });
    sim.act("mira", { type: "chest", id: chest!.id });
    const hostEvents = sim.drain().filter((o) => o.to === "host");
    expect(hostEvents).toEqual([{ to: "host", event: { kind: "chest", playerId: "mira", repo: "spellbook", chestId: "chest:spellbook:abcdef1" } }]);
    for (let k = 0; k < 1300; k++) sim.tick(0.1);
    expect(sim.entitiesOf("crypt:spellbook").has("chest:spellbook:abcdef1")).toBe(false);
  });

  it("chest XP keys: the Crypt's own chest keeps its old key; Loot_Chests are keyed by chest", () => {
    expect(awardFor({ kind: "chest", repo: "spellbook", playerId: "p1" })?.eventKey).toBe("chest:spellbook:p1");
    expect(awardFor({ kind: "chest", repo: "spellbook", playerId: "p1", chestId: "chest:spellbook" })?.eventKey).toBe("chest:spellbook:p1");
    expect(awardFor({ kind: "chest", repo: "spellbook", playerId: "p1", chestId: "chest:spellbook:abcdef1" })?.eventKey).toBe("chest:spellbook:abcdef1:p1");
  });
});
