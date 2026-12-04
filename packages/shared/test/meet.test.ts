import { describe, expect, it } from "vitest";
import { CONFIG } from "../src/config.ts";
import type { JoinCard, Notify, SpotRef } from "../src/protocol.ts";
import { ClientActionSchema, RequestSchema } from "../src/schemas.ts";
import { RealmSim, type Outbound } from "../src/sim/realm.ts";
import type { WorldDef, WorldGuild } from "../src/sim/world.ts";

/** Task 1.9: Meets (Requirement 41). */

const guild = (id: string, over: Partial<WorldGuild> = {}): WorldGuild => ({ id, name: id.toUpperCase(), color: "#4aa0ff", emblem: 1, foyer: "open", repos: [], motto: "", trophies: [], slack: "", ...over });
const repo = (name: string) => ({ name, fullName: `org/${name}`, color: "#4aa0ff", files: ["src/a.ts", "lib/b.ts"].map((path) => ({ path, bytes: 4000, lastModified: 1_800_000_000_000 })), at: 1_800_000_000_000 });
const world = (): WorldDef => ({
  realmId: "gh-1",
  name: "Crypt Keepers",
  isDemo: false,
  guilds: [guild("web", { repos: ["spellbook"] }), guild("data", { repos: ["ledger"] }), guild("ops")],
  repos: { spellbook: repo("spellbook"), ledger: repo("ledger") },
  people: [],
  alliances: [{ id: "al1", name: "Night Watch", guilds: ["web", "data"] }],
});

/** a, b in web; d in data; o in ops. */
function sim(): RealmSim {
  const s = new RealmSim({ world: world(), allowDebug: true });
  for (const [id, g] of [["a", "web"], ["b", "web"], ["d", "data"], ["o", "ops"]] as const) s.join({ id, name: id.toUpperCase(), guild: g, isGuest: false, xp: 0 });
  s.drain();
  return s;
}
const notes = (out: Outbound[], id: string): Notify[] => out.flatMap((o) => (o.to === "player" && o.id === id ? [o.notify] : []));
const cardsIn = (out: Outbound[], id: string): JoinCard[] => notes(out, id).flatMap((n) => (n.kind === "card" && n.card ? [n.card] : []));
const toasts = (out: Outbound[], id: string): string => notes(out, id).flatMap((n) => (n.kind === "toast" ? [n.text] : [])).join("|");
const seat = (s: RealmSim, id: string) => (s.entitiesOf(s.players.get(id)!.areaId).get(id) as { seat?: { zone: string } }).seat?.zone;

const FEAST: SpotRef = { kind: "table", zoneId: "table-1" };
const ROOM: SpotRef = { kind: "room", repo: "spellbook", room: "src" };
const WAR: SpotRef = { kind: "warroom", id: "al1" };

describe("calling a Meet", () => {
  it("sends everyone one card naming the Spot and the organiser, and seats the organiser at the Table", () => {
    const s = sim();
    s.act("a", { type: "meet", spot: FEAST, people: ["b", "d", "b", "a"] });
    const out = s.drain();
    for (const id of ["b", "d"]) expect(cardsIn(out, id)).toMatchObject([{ kind: "meet", fromId: "a", fromName: "A", place: "at the Feast table in the Tavern" }]);
    expect(cardsIn(out, "a")).toEqual([]);
    expect(s.players.get("a")!.areaId).toBe("tavern:gh-1");
    expect(seat(s, "a")).toBe("table-1");
    expect(s.players.get("a")!.channel).toBe("#table-1");
    expect(s.players.get("b")!.areaId).toBe("hall:web");
  });

  it("seats people as they accept, on different chairs; a full Table leaves them standing beside it", () => {
    const s = sim();
    const small: SpotRef = { kind: "table", zoneId: "table-2" }; // two chairs
    s.act("a", { type: "meet", spot: small, people: ["b", "d"] });
    const out = s.drain();
    for (const id of ["b", "d"]) s.act(id, { type: "card:answer", cardId: cardsIn(out, id)[0]!.id, accept: true });
    const es = ["a", "b", "d"].map((id) => s.entitiesOf("tavern:gh-1").get(id)!);
    expect(new Set(es.map((e) => `${Math.floor(e.x)},${Math.floor(e.y)}`)).size, "a tile each").toBe(3);
    expect(cardsIn(out, "b")[0]!.place).toBe("at Table 2 in the Tavern");
    expect([seat(s, "a"), seat(s, "b"), seat(s, "d")]).toEqual(["table-2", "table-2", undefined]);
    expect(s.players.get("d")!.areaId).toBe("tavern:gh-1");
    expect(toasts(s.drain(), "a")).toContain("B came to your Meet.");
  });

  it("gathers in a Room of a Crypt and in a War_Room", () => {
    const s = sim();
    s.act("a", { type: "meet", spot: ROOM, people: ["b"] });
    const [c] = cardsIn(s.drain(), "b");
    expect(c!.place).toBe("in src of spellbook");
    s.act("b", { type: "card:answer", cardId: c!.id, accept: true });
    const room = s.layout("crypt:spellbook").rooms.find((r) => r.id === "src")!;
    for (const id of ["a", "b"]) {
      const e = s.entitiesOf("crypt:spellbook").get(id)!;
      expect(e.x > room.i && e.x < room.i + room.w && e.y > room.j && e.y < room.j + room.d).toBe(true);
    }
    s.act("a", { type: "meet", spot: WAR, people: ["d"] });
    const [w] = cardsIn(s.drain(), "d");
    expect(w!.place).toBe("in the Night Watch War Room");
    s.act("d", { type: "card:answer", cardId: w!.id, accept: true });
    expect(s.players.get("d")!.areaId).toBe("warroom:al1");
  });
});

describe("access (Requirements 41.3, 41.5)", () => {
  it("tells the organiser when someone can't enter; nobody moves, and the repository isn't named to them", () => {
    const s = sim();
    s.act("a", { type: "meet", spot: ROOM, people: ["d"] });
    const out = s.drain();
    const [c] = cardsIn(out, "d");
    expect(c!.place).toBe("in a Crypt");
    s.act("d", { type: "card:answer", cardId: c!.id, accept: true });
    expect(s.players.get("d")!.areaId).toBe("hall:data");
    const after = s.drain();
    expect(toasts(after, "a")).toContain("D can't enter there.");
    expect(JSON.stringify(notes([...out, ...after], "d"))).not.toContain("spellbook");
  });

  it("checks access when the card is accepted", () => {
    const s = sim();
    s.act("a", { type: "meet", spot: ROOM, people: ["b"] });
    const [c] = cardsIn(s.drain(), "b");
    s.setAccess("b", { guilds: [], readable: [], guild: "" });
    s.act("b", { type: "card:answer", cardId: c!.id, accept: true });
    expect(s.players.get("b")!.areaId).not.toBe("crypt:spellbook");
  });

  it("won't be held where the organiser can't go, or nowhere", () => {
    const s = sim();
    const bad: SpotRef[] = [{ kind: "room", repo: "ledger", room: "src" }, { kind: "room", repo: "nope", room: "" }, { kind: "room", repo: "spellbook", room: "nope" }, { kind: "table", zoneId: "hall-board" }, { kind: "warroom", id: "nope" }];
    for (const spot of bad) {
      s.act("a", { type: "meet", spot, people: ["b"] });
      const out = s.drain();
      expect(cardsIn(out, "b")).toEqual([]);
      expect(toasts(out, "a")).toContain("You can't hold a Meet there.");
      expect(s.players.get("a")!.areaId).toBe("hall:web");
    }
    s.act("o", { type: "meet", spot: WAR, people: ["b"] });
    expect(s.players.get("o")!.areaId).toBe("hall:ops");
  });

  it("survives a War_Room dissolved before someone accepts", () => {
    const s = sim();
    s.act("a", { type: "meet", spot: WAR, people: ["d"] });
    const [c] = cardsIn(s.drain(), "d");
    s.setWorld({ ...world(), alliances: [] });
    s.act("d", { type: "card:answer", cardId: c!.id, accept: true });
    expect(s.players.get("d")!.areaId).toBe("hall:data");
  });
});

describe("who can be called", () => {
  it("skips the sealed and the absent, and says so; with nobody left the organiser stays put", () => {
    const s = sim();
    s.act("b", { type: "settings", sealed: true });
    s.drain();
    s.act("a", { type: "meet", spot: FEAST, people: ["b", "ghost"] });
    const out = s.drain();
    expect(cardsIn(out, "b")).toEqual([]);
    expect(toasts(out, "a")).toContain("Couldn't reach B");
    expect(s.players.get("a")!.areaId).toBe("hall:web");
  });

  it("a new Meet withdraws the last one's cards", () => {
    const s = sim();
    s.act("a", { type: "meet", spot: FEAST, people: ["b", "d"] });
    s.act("a", { type: "meet", spot: { kind: "table", zoneId: "table-3" }, people: ["d"] });
    expect(s.cards.open().map((c) => c.toId)).toEqual(["d"]);
  });

  it("is validated: 1 to 8 people and a real kind of Spot", () => {
    const ok = (a: unknown) => ClientActionSchema.safeParse(a).success;
    const people = (n: number) => Array.from({ length: n }, (_, k) => `p${k}`);
    expect(ok({ type: "meet", spot: FEAST, people: people(CONFIG.meetMaxPeople) })).toBe(true);
    expect(ok({ type: "meet", spot: { kind: "room", repo: "web", room: "" }, people: people(1) })).toBe(true);
    for (const bad of [{ spot: FEAST, people: [] }, { spot: FEAST, people: people(CONFIG.meetMaxPeople + 1) }, { spot: { kind: "hall", id: "web" }, people: ["b"] }, { spot: FEAST, people: [""] }]) expect(ok({ type: "meet", ...bad })).toBe(false);
  });
});

describe("the Spots to pick from", () => {
  it("are the Tavern's Tables, readable Crypts, the Player's War_Rooms, and one Crypt's Rooms", () => {
    const s = sim();
    expect(RequestSchema.safeParse({ kind: "spots", repo: "spellbook" }).success).toBe(true);
    const v = s.request("a", { kind: "spots" })!;
    expect(v.tables.find((t) => t.zoneId === "table-1")).toMatchObject({ label: "Feast table", free: 8 });
    expect(v.crypts).toEqual(["spellbook"]);
    expect(v.warRooms).toEqual([{ id: "al1", name: "Night Watch" }]);
    expect(v.rooms).toBeUndefined();
    expect(s.request("a", { kind: "spots", repo: "spellbook" })!.rooms!.map((r) => r.id).sort()).toEqual(["", "lib", "src"]);
    expect(s.request("a", { kind: "spots", repo: "ledger" })!.rooms).toBeUndefined();
    expect(s.request("o", { kind: "spots" })!.warRooms).toEqual([]);
  });
});

describe("offline, in the Demo_Realm", () => {
  it("the cast come when GitHub would let them in, sit down, and go home later", () => {
    const s = new RealmSim({});
    s.join({ id: "you", name: "Soul", guild: "frontend", isGuest: true });
    s.drain();
    // Platform can't read hollowmere-web; Frontend can.
    s.act("you", { type: "meet", spot: { kind: "room", repo: "hollowmere-web", room: "src/lib" }, people: ["ada", "kip"] });
    let out: Outbound[] = s.drain();
    for (let k = 0; k < 40; k++) s.tick(0.1);
    out = [...out, ...s.drain()];
    expect(s.players.get("you")!.areaId).toBe("crypt:hollowmere-web");
    expect(s.entitiesOf("crypt:hollowmere-web").has("ada")).toBe(true);
    expect(s.entitiesOf("tavern:demo").has("ada")).toBe(false);
    expect(s.entitiesOf("tavern:demo").has("kip")).toBe(true);
    expect(toasts(out, "you")).toContain("Ada Quill came to your Meet.");
    expect(toasts(out, "you")).toContain("Kip Moreau can't enter there.");
    s.act("you", { type: "meet", spot: { kind: "table", zoneId: "table-5" }, people: ["ada"] });
    for (let k = 0; k < 40; k++) s.tick(0.1);
    expect((s.entitiesOf("tavern:demo").get("ada") as { seat?: { zone: string } }).seat?.zone).toBe("table-5");
    for (let k = 0; k < 250; k++) s.tick(1);
    expect((s.entitiesOf("tavern:demo").get("ada") as { seat?: { zone: string } }).seat?.zone).toBe("table-4");
    expect([...s.areas.values()].filter((a) => a.entities.get("ada")?.kind === "npc")).toHaveLength(1);
  });
});
