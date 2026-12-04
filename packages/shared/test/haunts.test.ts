import { describe, expect, it } from "vitest";
import { CONFIG } from "../src/config.ts";
import { generateHallLayout } from "../src/layout/hall.ts";
import { drawnCreatures, horsemanAt } from "../src/layout/haunts.ts";
import type { AreaCreatures } from "../src/protocol.ts";
import { RealmSim, type Outbound } from "../src/sim/realm.ts";
import type { WorldDef } from "../src/sim/world.ts";

/** Task 3.3: creatures in the world, per viewer and capped (Requirements 43.5, 43.6, 50.4). */

const NOW = 1_800_000_000_000;
const repo = (name: string) => ({ name, fullName: `org/${name}`, color: "#4aa0ff", files: [{ path: "src/a.ts", bytes: 4000, lastModified: NOW }], at: NOW, keeper: { id: "k", name: "Kay", cls: "bard" as const, appearance: { cls: "bard" as const, seed: "k" } } });
const world = (): WorldDef => ({
  realmId: "gh-1",
  name: "R",
  isDemo: false,
  guilds: [{ id: "web", name: "WEB", color: "#4aa0ff", emblem: 1, foyer: "open", repos: ["altar", "hush"], motto: "", trophies: [], slack: "" }],
  repos: { altar: repo("altar"), hush: repo("hush") },
  people: [],
});
const ref = (pr: number) => ({ pr, title: `PR ${pr}`, url: `https://github.com/o/r/pull/${pr}` });
const c = (over: Partial<{ horsemen: number[]; mummies: number[]; banshee: boolean }>) => ({ horsemen: (over.horsemen ?? []).map(ref), mummies: (over.mummies ?? []).map(ref), banshee: over.banshee ?? false });
function sim(): RealmSim {
  const s = new RealmSim({ world: world() });
  s.join({ id: "a", name: "Ada", guild: "web", isGuest: false, readable: ["altar"] });
  s.join({ id: "k", name: "Kay", guild: "web", isGuest: false, readable: ["altar", "hush"] });
  s.drain();
  return s;
}
const to = (out: Outbound[], id: string) => out.flatMap((m) => (m.to === "player" && m.id === id ? [m.notify] : []));

describe("creatures per viewer", () => {
  it("never mention a repository the viewer can't read", () => {
    const s = sim();
    s.setRepoCreatures("hush", c({ horsemen: [7], mummies: [8], banshee: true }));
    s.setRepoCreatures("altar", c({ horsemen: [3] }));
    const out = s.drain();
    expect(to(out, "a").filter((n) => n.kind === "creatures").at(-1)).toEqual({ kind: "creatures", creatures: { horsemen: [{ repo: "altar", ...ref(3) }], mummies: [], banshee: false, bansheeIn: [] } });
    expect(JSON.stringify(to(out, "a"))).not.toContain("hush");
    expect(s.snapshot("a", 1, (e) => e)!.creatures!.horsemen.map((h) => h.pr)).toEqual([3]);
    expect(s.snapshot("k", 1, (e) => e)!.creatures!.horsemen.map((h) => h.pr)).toEqual([3, 7]);
  });

  it("are no entities of the shared world, and change no enemy", () => {
    const s = sim();
    const before = JSON.stringify([s.cryptEnemies("altar"), [...s.entitiesOf("hall:web").keys()]]);
    s.setRepoCreatures("altar", c({ horsemen: [1, 2], mummies: [3], banshee: true }));
    expect(JSON.stringify([s.cryptEnemies("altar"), [...s.entitiesOf("hall:web").keys()]])).toBe(before);
  });

  it("stand only inside their Crypt; a Hall is told which Crypts have them (Requirement 55)", () => {
    const s = sim();
    s.setRepoCreatures("altar", c({ horsemen: [1], mummies: [2], banshee: true }));
    const hall = s.snapshot("a", 1, (e) => e)!.creatures!;
    expect(hall).toMatchObject({ horsemen: [{ pr: 1 }], mummies: [{ pr: 2 }], banshee: false, bansheeIn: ["altar"] });
    expect(drawnCreatures(s.layout("hall:web"), hall, 0)).toEqual([]);
    s.act("a", { type: "travel", to: { kind: "crypt", id: "altar" } });
    expect(s.snapshot("a", 1, (e) => e)!.creatures).toMatchObject({ mummies: [{ pr: 2 }], banshee: true });
  });
});

describe("a Portal's glow", () => {
  it("follows the health of Crypts the viewer can read, told when it changes", () => {
    const s = sim();
    expect(s.snapshot("a", 1, (e) => e)!.portals).toEqual({ altar: "clean" });
    s.drain();
    s.setRepoSpikes("altar", [{ filePath: "src/a.ts", errorCount: 1 }]);
    s.setRepoIssues("altar", []);
    const told = () => to(s.drain(), "a").filter((n) => n.kind === "portals");
    expect(told()).toEqual([{ kind: "portals", portals: { altar: "haunted" } }]);
    s.setRepoIssues("altar", []);
    s.setRepoSpikes("hush", [{ filePath: "src/a.ts", errorCount: 1 }]);
    expect(told()).toEqual([]);
    s.setRepoSpikes("altar", []);
    expect(told()).toEqual([{ kind: "portals", portals: { altar: "clean" } }]);
    s.setRepoCreatures("altar", c({ horsemen: [1], mummies: [2] }));
    expect(told()).toEqual([]);
    s.setRepoCreatures("altar", c({ banshee: true }));
    expect(told()).toEqual([{ kind: "portals", portals: { altar: "haunted" } }]);
    expect(s.snapshot("a", 1, (e) => e)!.portals).toEqual({ altar: "haunted" });
  });
});

describe("the Keeper", () => {
  it("hears once about a new Horseman, only when online, and not when the Realm loads", () => {
    const s = sim();
    s.setRepoCreatures("altar", c({ horsemen: [3] }), { quiet: true });
    expect(to(s.drain(), "k").some((n) => n.kind === "toast")).toBe(false);
    s.setRepoCreatures("altar", c({ horsemen: [3, 4] }));
    const out = s.drain();
    expect(to(out, "k").filter((n) => n.kind === "toast")).toEqual([{ kind: "toast", text: "A Headless Horseman rides for altar: PR #4 waits for a review.", icon: "flag" }]);
    expect(to(out, "a").some((n) => n.kind === "toast")).toBe(false);
    s.setRepoCreatures("altar", c({ horsemen: [3, 4] }));
    s.setRepoCreatures("altar", c({ horsemen: [4] }));
    expect(to(s.drain(), "k").some((n) => n.kind === "toast")).toBe(false);
    s.setRepoCreatures("altar", c({ horsemen: [4], banshee: true }));
    s.setRepoCreatures("altar", c({ horsemen: [4], banshee: true }));
    expect(to(s.drain(), "k").filter((n) => n.kind === "toast")).toEqual([{ kind: "toast", text: "A Banshee wails in altar: the latest checks on main failed.", icon: "lich" }]);
    s.leave("k");
    s.setRepoCreatures("altar", c({ horsemen: [4, 5] }));
    expect(to(s.drain(), "k")).toEqual([]);
  });
});

describe("drawing", () => {
  const all: AreaCreatures = { horsemen: [1, 2, 3].map((n) => ({ repo: "altar", ...ref(n) })), mummies: [4, 5, 6, 7, 8].map((n) => ({ repo: "altar", ...ref(n) })), banshee: true };
  const s = sim();

  it("stands only in its own Crypt, three per Room at most, whatever the counts (Requirement 55.1)", () => {
    expect(drawnCreatures(s.layout("hall:web"), all, 3)).toEqual([]);
    const crypt = drawnCreatures(s.layout("crypt:altar"), all, 3);
    expect(crypt.map((x) => x.kind)).toEqual(["banshee", "horseman", "mummy"]);
    expect(crypt[1]!.pulls).toHaveLength(3);
    // Another repository's creatures never stand here.
    const elsewhere = { horsemen: all.horsemen.map((h) => ({ ...h, repo: "hush" })), mummies: all.mummies.map((m) => ({ ...m, repo: "hush" })), banshee: false };
    expect(drawnCreatures(s.layout("crypt:altar"), elsewhere, 0)).toEqual([]);
    expect(drawnCreatures(s.layout("crypt:altar"), { ...all, banshee: false }, 0)).toHaveLength(CONFIG.creaturesPerRoomMax);
    for (const id of ["tavern:gh-1", "forest:web"]) expect(drawnCreatures(s.layout(id), all, 0)).toEqual([]);
    expect(drawnCreatures(s.layout("hall:web"), { horsemen: [], mummies: [], banshee: true }, 0)).toEqual([]);
  });

  it("puts each creature on its own free floor, the same every time", () => {
    const l = s.layout("crypt:altar");
    const list = drawnCreatures(l, all, 9);
    expect(drawnCreatures(l, all, 1)).toEqual(list);
    expect(new Set(list.map((x) => `${Math.floor(x.x)},${Math.floor(x.y)}`)).size).toBe(list.length);
    for (const x of list) expect(l.floor[Math.floor(x.y) * l.w + Math.floor(x.x)]).not.toBe("none");
  });

  it("the Horseman rides a closed loop inside the Hall", () => {
    const l = generateHallLayout({ guildId: "w", guildName: "W", color: "#fff", crypts: ["a", "b", "c"].map((r) => ({ repo: r, color: "#fff" })) });
    let last = horsemanAt(l, 0);
    for (let t = 0; t < 60; t += 0.1) {
      const p = horsemanAt(l, t);
      expect(p.x >= 1 && p.x <= l.w - 1 && p.y >= 1 && p.y < 6).toBe(true);
      expect(Math.hypot(p.x - last.x, p.y - last.y)).toBeLessThan(0.5);
      last = p;
    }
  });
});

/** Task 3.11 (Requirement 43.8). */
describe("the Demo_Realm", () => {
  const demo = () => {
    const s = new RealmSim({});
    s.join({ id: "me", name: "Me", guild: "frontend", isGuest: true });
    return s;
  };

  it("has one of each creature, where a Guest finds them", () => {
    const s = demo();
    const inHall = s.snapshot("me", 1, (e) => e)!.creatures!;
    expect(drawnCreatures(s.layout("hall:frontend"), inHall, 0)).toEqual([]);
    expect(inHall.horsemen.length + inHall.mummies.length + (inHall.bansheeIn?.length ?? 0)).toBe(3);
    const inside = (repo: string) => {
      s.act("me", { type: "travel", to: { kind: "crypt", id: repo } });
      return drawnCreatures(s.layout(`crypt:${repo}`), s.snapshot("me", 1, (e) => e)!.creatures!, 0).map((x) => x.kind);
    };
    expect([...inside("hollowmere-web"), ...inside("hollowmere-api")].sort()).toEqual(["banshee", "horseman", "mummy"]);
    const hall = s.request("me", { kind: "map" })!.places.find((p) => p.label === "Frontend Guild Hall")!.counts;
    expect(hall).toMatchObject({ horsemen: 1, mummies: 1, banshee: 1 });
  });

  it("puts them back when it resets", () => {
    const s = demo();
    s.setRepoCreatures("hollowmere-web", c({}), { quiet: true });
    for (let k = 0; k < CONFIG.demoResetMs / 1000 + 5; k++) s.tick(1);
    expect(s.creaturesOf("hollowmere-web").horsemen).toHaveLength(1);
  });

  it("gives no XP for creatures", () => {
    const s = demo();
    const xp = s.players.get("me")!.xp;
    s.setRepoCreatures("hollowmere-web", c({}));
    s.tick(0.1);
    expect(s.players.get("me")!.xp).toBe(xp);
  });
});
