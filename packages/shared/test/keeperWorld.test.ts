import { describe, expect, it } from "vitest";
import { canEnter, canSetKeeper, type AccessFacts } from "../src/access.ts";
import { generateCryptLayout } from "../src/layout/crypt.ts";
import type { KeeperInfo, MapView } from "../src/protocol.ts";
import { ClientActionSchema, RequestSchema } from "../src/schemas.ts";
import { RealmSim, type Outbound } from "../src/sim/realm.ts";
import type { WorldDef, WorldGuild } from "../src/sim/world.ts";

/** Task 2.2b: the Keeper in the world, "Ask the Keeper", and who may change them (Requirements 50.2–50.5). */

const NOW = 1_800_000_000_000;
const guild = (id: string, over: Partial<WorldGuild> = {}): WorldGuild => ({ id, name: id.toUpperCase(), color: "#4aa0ff", emblem: 1, foyer: "open", repos: [], motto: "", trophies: [], slack: "", ...over });
const who = (id: string, name: string): KeeperInfo => ({ id, name, cls: "ghost-hunter", appearance: { cls: "ghost-hunter", seed: id } });
const repo = (name: string, keeper?: KeeperInfo) => ({ name, fullName: `org/${name}`, color: "#4aa0ff", files: [{ path: "src/a.ts", bytes: 4000, lastModified: NOW }], at: NOW, ...(keeper ? { keeper } : {}) });
const world = (): WorldDef => ({
  realmId: "gh-1",
  name: "Crypt Keepers",
  isDemo: false,
  guilds: [guild("web", { repos: ["altar", "hush", "spellbook"] }), guild("ops", { repos: ["altar"], foyer: "knock" }), guild("shade", { repos: ["umbra"], foyer: "hidden" })],
  repos: { altar: repo("altar", who("k", "Kay")), hush: repo("hush", who("k", "Kay")), spellbook: repo("spellbook"), umbra: repo("umbra", who("k", "Kay")) },
  people: [],
});
type Join = Parameters<RealmSim["join"]>[0];
function sim(): RealmSim {
  const s = new RealmSim({ world: world(), allowDebug: true });
  const join = (id: string, name: string, over: Partial<Join> = {}) => s.join({ id, name, guild: "web", isGuest: false, readable: ["altar", "spellbook"], ...over });
  join("a", "Ada");
  join("k", "Kay", { readable: ["altar", "hush", "spellbook", "umbra"] });
  join("g", "Gil", { guildmasterOf: ["web"] });
  s.drain();
  return s;
}
const notes = (out: Outbound[], id: string) => out.flatMap((m) => (m.to === "player" && m.id === id ? [m.notify] : []));
const hostEvents = (out: Outbound[]) => out.flatMap((m) => (m.to === "host" ? [m.event] : []));
const toasts = (out: Outbound[], id: string) => notes(out, id).flatMap((n) => (n.kind === "toast" ? [n.text] : []));

describe("a Keeper is shown", () => {
  it("on a Hall's signposts, also of a Portal the viewer can't read, which names nothing else", () => {
    const s = sim();
    const snap = s.snapshot("a", 1, (e) => e)!;
    expect(Object.keys(snap.keepers!)).toEqual(["altar", "private/web/1"]);
    expect(snap.keepers!["private/web/1"]!.name).toBe("Kay");
    expect(JSON.stringify(snap)).not.toContain("hush");
  });

  it("on the Lobby's plaque, which every Crypt has beside its Vault", () => {
    const s = sim();
    s.act("a", { type: "travel", to: { kind: "crypt", id: "altar" } });
    expect(s.snapshot("a", 1, (e) => e)!.keepers).toEqual({ altar: who("k", "Kay") });
    for (const n of [1, 6, 30]) {
      const l = generateCryptLayout({ repo: "x", files: Array.from({ length: n }, (_, k) => ({ path: `d${k % 5}/f${k}.ts`, bytes: 900, lastModified: NOW })), at: NOW });
      const plaque = l.props.filter((p) => p.plaque);
      const zone = l.zones.filter((z) => z.kind === "keeper");
      expect([plaque.length, zone.length], `${n} files`).toEqual([1, 1]);
      expect(l.solid[zone[0]!.j * l.w + zone[0]!.i]).toBe(0);
      expect(l.props.filter((p) => p !== plaque[0] && p.i <= plaque[0]!.i && plaque[0]!.i < p.i + (p.w ?? 1) && p.j === plaque[0]!.j)).toEqual([]);
    }
  });

  it("on the Realm_Map's Crypts", () => {
    const v = sim().request("a", { kind: "map" }) as MapView;
    expect(v.places.filter((p) => p.group === "crypt").map((p) => [p.label, p.keeper?.name ?? null])).toEqual([
      ["altar", "Kay"],
      ["Private repository", "Kay"],
      ["spellbook", null],
    ]);
  });

  it("only while they can read the repository", () => {
    const s = sim();
    s.drain();
    s.setAccess("k", { guilds: ["web"], readable: ["spellbook"] });
    expect(s.keeperOf("altar")).toBeNull();
    const told = notes(s.drain(), "a").filter((n) => n.kind === "keepers");
    expect(told.at(-1)).toEqual({ kind: "keepers", keepers: {} });
  });

  it("anew when the host changes it, without moving anyone", () => {
    const s = sim();
    const w = world();
    w.repos.spellbook = repo("spellbook", who("g", "Gil"));
    s.setWorld(w);
    const out = s.drain();
    expect(notes(out, "a").find((n) => n.kind === "keepers")).toMatchObject({ keepers: { spellbook: { name: "Gil" } } });
    expect(out.some((m) => m.to === "transfer")).toBe(false);
  });
});

describe("the keeper request", () => {
  it("says who, whether they can be asked, and whether the viewer may change them", () => {
    const s = sim();
    expect(s.request("a", { kind: "keeper", place: "altar" })).toEqual({ place: "altar", label: "altar", locked: false, keeper: who("k", "Kay"), mine: false, canAsk: true, canSet: false });
    expect(s.request("a", { kind: "keeper", place: "private/web/1" })).toEqual({ place: "private/web/1", label: "Private repository", locked: true, keeper: who("k", "Kay"), mine: false, canAsk: true, canSet: false });
    expect(s.request("k", { kind: "keeper", place: "altar" })).toMatchObject({ mine: true, canAsk: false });
    expect(s.request("g", { kind: "keeper", place: "spellbook" })).toMatchObject({ keeper: null, canAsk: false, canSet: true });
  });

  it("answers nothing for a repository the viewer can't read by name, or a Hall they can't enter", () => {
    const s = sim();
    for (const place of ["hush", "umbra", "nope", "__proto__", "private/shade/0", "private/ops/0", "private/web/9", "private/nope/0", "private/web/-1"]) expect(s.request("a", { kind: "keeper", place }), place).toBeNull();
  });

  it("has valid messages", () => {
    expect(RequestSchema.safeParse({ kind: "keeper", place: "private/web/1" }).success).toBe(true);
    for (const a of [{ type: "keeper:ask", place: "altar" }, { type: "keeper:list", repo: "altar" }, { type: "keeper:set", repo: "altar", playerId: null }]) expect(ClientActionSchema.safeParse(a).success).toBe(true);
    expect(ClientActionSchema.safeParse({ type: "keeper:set", repo: "altar" }).success).toBe(false);
  });
});

describe("Ask the Keeper", () => {
  it("sends one Join_Card, and the Keeper learns which repository and that access is asked for", () => {
    const s = sim();
    s.act("a", { type: "keeper:ask", place: "private/web/1" });
    const out = s.drain();
    const card = notes(out, "k").find((n) => n.kind === "card")!;
    expect(card).toMatchObject({ card: { kind: "join", fromId: "a", about: { repo: "hush", access: true } } });
    // The asker still hears no name.
    expect(JSON.stringify(notes(out, "a"))).not.toContain("hush");
    s.act("a", { type: "keeper:ask", place: "altar" });
    expect(notes(s.drain(), "k").some((n) => n.kind === "card")).toBe(false);
  });

  it("opens nothing: an accepted ask from inside a Crypt the asker can't read moves no one", () => {
    const s = sim();
    s.act("k", { type: "travel", to: { kind: "crypt", id: "hush" } });
    s.act("a", { type: "keeper:ask", place: "private/web/1" });
    const card = s.cards.open("k")[0]!;
    s.drain();
    s.act("k", { type: "card:answer", cardId: card.id, accept: true });
    expect(s.players.get("a")!.areaId).toBe("hall:web");
    expect(JSON.stringify(notes(s.drain(), "a"))).not.toContain("hush");
  });

  it("doesn't reach a Keeper who is away, sealed, or hiding, and says so", () => {
    const s = sim();
    s.act("k", { type: "settings", sealed: true });
    s.act("a", { type: "keeper:ask", place: "altar" });
    expect(s.cards.open("k")).toEqual([]);
    s.leave("k");
    s.drain();
    s.act("a", { type: "keeper:ask", place: "altar" });
    expect(toasts(s.drain(), "a")).toEqual(["Kay, its Keeper, isn't online right now."]);
    s.act("a", { type: "keeper:ask", place: "spellbook" });
    expect(toasts(s.drain(), "a")).toEqual(["That Crypt has no Keeper to ask."]);
  });
});

describe("changing a Keeper", () => {
  const facts = (over: Partial<AccessFacts> = {}): AccessFacts => ({ isGuest: false, realmIsDemo: false, realmMember: true, guildsOf: new Set(["web"]), readableRepos: new Set(["altar"]), foyer: {}, admittedByKnock: new Set(), ...over });

  it("is for Guildmasters of a Guild with the repository and Realm admins, on Crypts they can enter", () => {
    const no = { guildmasterOf: [], realmAdmin: false };
    expect(canSetKeeper(facts(), no, "altar", ["web"])).toBe(false);
    expect(canSetKeeper(facts(), { ...no, guildmasterOf: ["web"] }, "altar", ["web", "ops"])).toBe(true);
    expect(canSetKeeper(facts(), { ...no, guildmasterOf: ["web"] }, "altar", ["ops"])).toBe(false);
    expect(canSetKeeper(facts({ guildsOf: new Set(["ops"]) }), { ...no, guildmasterOf: ["web"] }, "altar", ["web"])).toBe(false);
    expect(canSetKeeper(facts(), { ...no, realmAdmin: true }, "altar", [])).toBe(true);
    expect(canSetKeeper(facts(), { guildmasterOf: ["web"], realmAdmin: true }, "hush", ["web"])).toBe(false);
    expect(canSetKeeper(facts({ isGuest: true }), { guildmasterOf: ["web"], realmAdmin: true }, "altar", ["web"])).toBe(false);
  });

  it("goes through the host, only when allowed", () => {
    const s = sim();
    s.act("a", { type: "keeper:set", repo: "altar", playerId: "a" });
    s.act("a", { type: "keeper:list", repo: "altar" });
    expect(hostEvents(s.drain())).toEqual([]);
    s.act("g", { type: "keeper:set", repo: "hush", playerId: "g" });
    expect(hostEvents(s.drain())).toEqual([]);
    s.act("g", { type: "keeper:set", repo: "altar", playerId: null });
    s.act("g", { type: "keeper:list", repo: "altar" });
    expect(hostEvents(s.drain())).toEqual([
      { kind: "keeper-set", playerId: "g", repo: "altar", keeperId: null },
      { kind: "keeper-list", playerId: "g", repo: "altar" },
    ]);
    s.setAccess("a", { guilds: ["web"], readable: ["altar"], admin: true });
    s.drain();
    s.act("a", { type: "keeper:set", repo: "altar", playerId: "a" });
    expect(hostEvents(s.drain())).toHaveLength(1);
  });

  it("changes nobody's access", () => {
    const s = sim();
    const before = JSON.stringify([...s.players.values()].map((p) => Object.keys(world().repos).map((id) => canEnter(s.facts(p), { kind: "crypt", id }))));
    const w = world();
    for (const r of Object.values(w.repos)) r.keeper = who("a", "Ada");
    s.setWorld(w);
    expect(JSON.stringify([...s.players.values()].map((p) => Object.keys(w.repos).map((id) => canEnter(s.facts(p), { kind: "crypt", id }))))).toBe(before);
    // Nor is she shown as Keeper of what she can't read.
    expect(s.keeperOf("hush")).toBeNull();
  });
});

describe("the Demo_Realm", () => {
  const demo = () => {
    const s = new RealmSim({ allowDebug: true });
    s.join({ id: "me", name: "Me", guild: "frontend", isGuest: true });
    s.drain();
    return s;
  };

  it("shows the Keeper of a Crypt a visitor can't read, and they can be asked", () => {
    const s = demo();
    s.act("me", { type: "travel", to: { kind: "hall", id: "platform" }, visitor: true });
    for (let k = 0; k < 60; k++) s.tick(0.05);
    expect(s.players.get("me")!.areaId).toBe("hall:platform");
    const snap = s.snapshot("me", 1, (e) => e)!;
    expect(Object.entries(snap.keepers!).map(([k, v]) => [k, v.name])).toEqual([["private/platform/0", "Sable Okafor"]]);
    expect(s.request("me", { kind: "keeper", place: "private/platform/0" })).toMatchObject({ label: "Private repository", canAsk: true, canSet: false });
    s.drain();
    s.act("me", { type: "keeper:ask", place: "private/platform/0" });
    for (let k = 0; k < 60; k++) s.tick(0.05);
    expect(toasts(s.drain(), "me").join()).toContain("Sable Okafor: \"Come over, let's talk about your GitHub access.\"");
  });

  it("lets a Guest change a Keeper of their Guild's Crypts until the demo resets or they leave", () => {
    const s = demo();
    s.act("me", { type: "keeper:list", repo: "hollowmere-api" });
    const list = notes(s.drain(), "me").find((n) => n.kind === "keeper:list")!;
    expect(list.kind === "keeper:list" && list.people.map((p) => p.id).sort()).toEqual(["ada", "bram", "juno", "me", "mira", "rowan", "theo"]);
    s.act("me", { type: "keeper:set", repo: "hollowmere-api", playerId: "sable" });
    expect(s.keeperOf("hollowmere-api")!.id).toBe("rowan");
    s.act("me", { type: "keeper:set", repo: "hollowmere-api", playerId: "juno" });
    expect(s.keeperOf("hollowmere-api")!.id).toBe("juno");
    s.act("me", { type: "keeper:set", repo: "hollowmere-api", playerId: null });
    expect(s.keeperOf("hollowmere-api")!.id).toBe("rowan");
    s.act("me", { type: "keeper:set", repo: "hollowmere-infra", playerId: "kip" });
    expect(s.keeperOf("hollowmere-infra")!.id).toBe("sable");
    s.act("me", { type: "keeper:set", repo: "hollowmere-web", playerId: "me" });
    expect(s.keeperOf("hollowmere-web")!.id).toBe("me");
    s.leave("me");
    expect(s.keeperOf("hollowmere-web")!.id).toBe("mira");
  });
});
