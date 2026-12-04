import { describe, expect, it } from "vitest";
import { canEnter, canSeeGuild } from "../src/access.ts";
import { mapKey, mapLayout, roomWalkTarget } from "../src/layout/map.ts";
import { RequestSchema } from "../src/schemas.ts";
import type { MapPlace, MapView } from "../src/protocol.ts";
import { findPath } from "../src/physics/path.ts";
import { RealmSim } from "../src/sim/realm.ts";
import type { WorldDef, WorldGuild } from "../src/sim/world.ts";

/** Task 1.1: the Realm_Map's data and layout (Requirements 37.2–37.7, 38.2). */

const NOW = 1_800_000_000_000;
const files = (paths: string[]) => paths.map((path) => ({ path, bytes: 4000, lastModified: NOW }));
const guild = (id: string, over: Partial<WorldGuild> = {}): WorldGuild => ({ id, name: id.toUpperCase(), color: "#4aa0ff", emblem: 1, foyer: "open", repos: [], motto: "", trophies: [], slack: "", ...over });
const repo = (name: string) => ({ name, fullName: `org/${name}`, color: "#4aa0ff", files: files(["src/a.ts", "src/a.test.ts", "lib/b.ts"]), at: NOW });

function world(): WorldDef {
  return {
    realmId: "gh-1",
    name: "Crypt Keepers",
    isDemo: false,
    guilds: [
      guild("web", { repos: ["spellbook", "altar", "secrets"] }),
      guild("data", { foyer: "knock", repos: ["ledger"] }),
      guild("ops", { foyer: "open", repos: ["altar"] }),
      guild("shade", { foyer: "hidden" }),
      guild("cabal", { secret: true }),
    ],
    repos: Object.fromEntries(["spellbook", "altar", "secrets", "ledger", "extra"].map((r) => [r, repo(r)])),
    people: [],
    alliances: [{ id: "al1", name: "Night Watch", guilds: ["web", "data"] }],
  };
}

type JoinInput = Parameters<RealmSim["join"]>[0];
function sim(over: Partial<JoinInput> = {}): RealmSim {
  const s = new RealmSim({ world: world(), allowDebug: true });
  s.join({ id: "a", name: "Ada", guild: "web", isGuest: false, xp: 0, readable: ["spellbook", "altar", "extra"], ...over });
  s.drain();
  return s;
}
const view = (s: RealmSim, id = "a"): MapView => s.request(id, { kind: "map" })!;
const keys = (v: MapView, group?: MapPlace["group"]) => v.places.filter((p) => !group || p.group === group).map((p) => mapKey(p.ref));
const find = (v: MapView, key: string) => v.places.find((p) => mapKey(p.ref) === key)!;

describe("MapView", () => {
  it("is a valid request", () => {
    expect(RequestSchema.safeParse({ kind: "map" }).success).toBe(true);
  });

  it("lists the Tavern, the Player's Hall, Forest, War_Room and Crypts, and other visible Guilds", () => {
    const v = view(sim());
    expect(keys(v, "tavern")).toEqual(["tavern:gh-1"]);
    expect(keys(v, "hall")).toEqual(["hall:web"]);
    expect(keys(v, "forest")).toEqual(["forest:web"]);
    expect(keys(v, "warroom")).toEqual(["warroom:al1"]);
    expect(keys(v, "guild").sort()).toEqual(["hall:data", "hall:ops"]);
    expect(keys(v, "crypt")).toContain("crypt:altar");
  });

  it("never shows a hidden or secret Guild", () => {
    const text = JSON.stringify(view(sim()));
    expect(text).not.toContain("shade");
    expect(text).not.toContain("SHADE");
    expect(text).not.toContain("cabal");
    expect(text).not.toContain("CABAL");
  });

  it("orders Crypts like the Portals on the Hall's back wall, then readable ones outside the Guild", () => {
    const s = sim();
    const portals = s.layout("hall:web").zones.filter((z) => z.kind === "portal").map((z) => z.label);
    const crypts = view(s).places.filter((p) => p.group === "crypt");
    expect(portals).toEqual(["altar", "secrets", "spellbook"]);
    expect(crypts.map((p) => p.label)).toEqual(["altar", "Private repository", "spellbook", "extra"]);
    expect(crypts.map((p) => p.order)).toEqual([0, 1, 2, 3]);
  });

  it("greys a Guild's unreadable repository without naming or counting it", () => {
    const s = sim();
    s.setRepoSpikes("secrets", [{ filePath: "src/a.ts", errorCount: 3 }]);
    const v = view(s);
    const locked = v.places.find((p) => p.label === "Private repository")!;
    expect(locked.enter).toEqual({ ok: false, reason: "You don't have access." });
    expect(Object.values(locked.counts).every((n) => n === 0)).toBe(true);
    expect(JSON.stringify(v)).not.toContain("secrets");
    expect(find(v, "hall:web").counts.spikes).toBe(0);
  });

  it("agrees with canEnter and canSeeGuild on every place", () => {
    const s = sim();
    const facts = s.facts(s.players.get("a")!);
    for (const p of view(s).places) {
      expect(canEnter(facts, { ...p.ref, foyer: p.group === "guild" }), mapKey(p.ref)).toBe(p.enter.ok);
      if (p.ref.kind === "hall") expect(canSeeGuild(facts, p.ref.id)).toBe(true);
    }
  });

  it("offers a knock at a `knock` Foyer until the Player is admitted", () => {
    const s = sim();
    expect(find(view(s), "hall:data").enter).toEqual({ ok: false, reason: "Knock to enter", knock: true });
    expect(find(view(s), "hall:ops").enter).toEqual({ ok: true });
    s.players.get("a")!.admitted.add("data");
    expect(find(view(s), "hall:data").enter).toEqual({ ok: true });
  });

  it("travels with the existing action to every place it says can be entered", () => {
    const s = sim();
    for (const p of view(s).places.filter((x) => x.enter.ok)) {
      s.act("a", { type: "travel", to: p.ref, ...(p.group === "guild" ? { visitor: true } : {}) });
      expect(s.players.get("a")!.areaId).toBe(mapKey(p.ref));
      expect(view(s).current).toEqual(p.ref);
    }
  });

  it("counts enemies per Crypt and people per place, leaving out who hides their location", () => {
    const s = sim();
    s.setRepoIssues("altar", [{ number: 1, title: "Bug", state: "open", labels: ["help wanted"], roomHint: "src", url: "", updatedAt: 1 } as never]);
    s.setRepoSpikes("altar", [{ filePath: "src/a.ts", errorCount: 9 }]);
    s.join({ id: "b", name: "Bo", guild: "web", isGuest: false });
    s.join({ id: "c", name: "Cy", guild: "web", isGuest: false });
    s.act("c", { type: "settings", hideLocation: true });
    const v = view(s);
    expect(find(v, "crypt:altar").counts).toMatchObject({ gremlins: 1, spikes: 3, ghosts: 0, liches: 0 });
    expect(find(v, "hall:web").counts).toMatchObject({ gremlins: 1, here: 2 });
    expect(find(v, "forest:web").counts.forest).toBe(1);
    // Cy is listed, with no place.
    expect(v.people.find((p) => p.id === "c")!.place).toBe("location hidden");
    expect(v.people.some((p) => p.id === "a")).toBe(false);
  });

  it("gives the Rooms of the Crypt the Player is in, with what stands in each", () => {
    const s = sim();
    expect(view(s).rooms).toBeUndefined();
    s.setRepoSpikes("altar", [{ filePath: "src/a.ts", errorCount: 2 }]);
    s.act("a", { type: "travel", to: { kind: "crypt", id: "altar" } });
    const rooms = view(s).rooms!;
    expect(rooms.map((r) => r.id).sort()).toEqual(s.layout("crypt:altar").rooms.map((r) => r.id).sort());
    expect(rooms.find((r) => r.id === "src")!.counts).toEqual({ ghosts: 0, gremlins: 0, liches: 0, spikes: 2 });
    expect(rooms.find((r) => r.id === "lib")!.counts.spikes).toBe(0);
  });

  it("lists the same people as the Directory behind its Guilds & People tab (37.8)", () => {
    const s = sim();
    s.join({ id: "b", name: "Bo", guild: "data", isGuest: false });
    const d = s.request("a", { kind: "directory" })!;
    expect(view(s).people).toEqual(d.people);
    expect(s.request("a", { kind: "directory", q: "BO" })!.people.map((p) => p.id)).toEqual(["b"]);
    expect(d.guilds.map((g) => g.id).sort()).toEqual(["data", "ops", "web"]);
    expect(d.warRooms.map((w) => w.id)).toEqual(["al1"]);
  });

  it("works for a Guest in the Demo_Realm", () => {
    const s = new RealmSim({});
    s.join({ id: "you", name: "Soul", guild: "frontend", isGuest: true });
    const v = view(s, "you");
    expect(keys(v, "crypt")).toEqual(["crypt:hollowmere-api", "crypt:hollowmere-web"]);
    expect(find(v, "crypt:hollowmere-web").counts).toMatchObject({ liches: 1 });
    expect(find(v, "crypt:hollowmere-web").counts.ghosts).toBeGreaterThan(0);
    expect(keys(v, "guild")).toEqual(["hall:backend", "hall:platform"]);
  });

  it("shows someone in no Guild the Tavern and the open Foyers only", () => {
    const s = sim({ guild: "", guilds: [], readable: [] });
    const v = view(s);
    expect(keys(v).sort()).toEqual(["hall:data", "hall:ops", "hall:web", "tavern:gh-1"]);
  });
});

describe("mapLayout", () => {
  it("puts Crypts along the back wall, doors down the left wall in wall order, and Guilds on the right", () => {
    const v = view(sim());
    const g = mapLayout(v);
    const at = (key: string) => {
      const c = g.cells.find((x) => x.key === key)!;
      return [c.col, c.row];
    };
    expect(at("crypt:altar")).toEqual([1, 0]);
    expect(at("crypt:spellbook")).toEqual([3, 0]);
    expect(at("tavern:gh-1")).toEqual([0, 1]);
    expect(at("forest:web")).toEqual([0, 2]);
    expect(at("warroom:al1")).toEqual([0, 3]);
    expect(at("hall:web")).toEqual([1, 1]);
    for (const c of g.cells.filter((x) => x.place.group === "guild")) expect(c.col).toBe(g.cols - 1);
  });

  it("never depends on the order of places, never overlaps, and stays inside its grid", () => {
    const v = view(sim());
    const a = mapLayout(v);
    const b = mapLayout({ places: [...v.places].reverse() });
    expect(b).toEqual(a);
    expect(a.cells).toHaveLength(v.places.length);
    expect(new Set(a.cells.map((c) => `${c.col},${c.row}`)).size).toBe(a.cells.length);
    for (const c of a.cells) {
      expect(c.col).toBeLessThan(a.cols);
      expect(c.row).toBeLessThan(a.rows);
    }
  });

  it("lays out a map with only the Tavern", () => {
    const v = view(sim({ guild: "", guilds: [], readable: [] }));
    const g = mapLayout({ places: v.places.filter((p) => p.group === "tavern") });
    expect(g.cells.map((c) => [c.col, c.row])).toEqual([[0, 1]]);
    expect(g.rows).toBe(2);
  });
});

describe("roomWalkTarget", () => {
  it("picks a free tile in the Room that the shared path finder can reach from the entrance", () => {
    const layout = new RealmSim({}).layout("crypt:hollowmere-web");
    for (const r of layout.rooms) {
      const t = roomWalkTarget(layout, r)!;
      expect(t.x).toBeGreaterThan(r.i);
      expect(t.x).toBeLessThan(r.i + r.w);
      expect(t.y).toBeGreaterThan(r.j);
      expect(t.y).toBeLessThan(r.j + r.d);
      expect(layout.solid[Math.floor(t.y) * layout.w + Math.floor(t.x)]).toBe(0);
      expect(findPath(layout, layout.spawn.x, layout.spawn.y, t.x, t.y, layout.w * layout.h).length, r.id).toBeGreaterThan(0);
    }
  });

  it("avoids solid tiles and gives up on a solid Room", () => {
    const room = { i: 0, j: 0, w: 3, d: 3 };
    const solid = [0, 0, 0, 0, 1, 0, 0, 0, 0];
    expect(roomWalkTarget({ w: 3, h: 3, solid }, room)).toEqual({ x: 1.5, y: 0.5 });
    expect(roomWalkTarget({ w: 3, h: 3, solid: solid.map(() => 1) }, room)).toBeNull();
  });
});

describe("a click on a door's name board (Requirement 59.4)", () => {
  it("goes through that door by the same rules as walking into it", () => {
    const s = sim();
    expect(s.players.get("a")!.areaId).toBe("hall:web");
    const layout = (s as unknown as { area: (id: string) => { layout: { zones: { id: string; target?: { kind: string; id: string } }[] } } }).area("hall:web").layout;
    const tavern = layout.zones.find((z) => z.target?.kind === "tavern")!;
    s.act("a", { type: "door", zoneId: tavern.id });
    expect(s.players.get("a")!.areaId.startsWith("tavern")).toBe(true);
  });

  it("keeps a locked Portal locked, and ignores a door that isn't here", () => {
    const s = sim({ readable: ["spellbook"] });
    const layout = (s as unknown as { area: (id: string) => { layout: { zones: { id: string; target?: { kind: string; id: string } }[] } } }).area("hall:web").layout;
    const locked = layout.zones.find((z) => z.target?.kind === "crypt" && z.target.id !== "spellbook")!;
    s.act("a", { type: "door", zoneId: locked.id });
    expect(s.players.get("a")!.areaId).toBe("hall:web");
    s.act("a", { type: "door", zoneId: "no-such-door" });
    expect(s.players.get("a")!.areaId).toBe("hall:web");
    const open = layout.zones.find((z) => z.target?.kind === "crypt" && z.target.id === "spellbook")!;
    s.act("a", { type: "door", zoneId: open.id });
    expect(s.players.get("a")!.areaId).toBe("crypt:spellbook");
  });
});
