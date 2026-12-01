import { describe, expect, it } from "vitest";
import { checkProposal, proposalOpen, ALLIANCE_PROPOSAL_MS } from "../src/domain/alliance.ts";
import type { CharacterEntity } from "../src/entities.ts";
import type { AllianceProposal, Directory, Notify, PoolItem } from "../src/protocol.ts";
import { ClientActionSchema } from "../src/schemas.ts";
import { RealmSim, type Outbound } from "../src/sim/realm.ts";
import type { WorldDef } from "../src/sim/world.ts";

/** Task 45: manual Alliances and War_Rooms in the simulation (Requirement 31). */

const notes = (out: Outbound[], id: string) => out.flatMap((m) => (m.to === "player" && m.id === id ? [m.notify] : [])) as Notify[];
const toasts = (out: Outbound[], id: string) => notes(out, id).flatMap((n) => (n.kind === "toast" ? [n.text] : []));
const hostEvents = (out: Outbound[]) => out.flatMap((m) => (m.to === "host" ? [m.event] : []));

function demo(): RealmSim {
  const s = new RealmSim({ rng: () => 0 });
  s.join({ id: "g1", name: "Guest One", guild: "frontend", isGuest: true });
  s.join({ id: "g2", name: "Guest Two", guild: "backend", isGuest: true });
  s.join({ id: "g3", name: "Guest Three", guild: "platform", isGuest: true });
  s.drain();
  return s;
}

/** Step the simulation (and its timers) forward. */
function run(s: RealmSim, seconds: number): void {
  for (let t = 0; t < seconds; t += 0.25) s.tick(0.25);
}

describe("the Demo_Realm's War_Room (Requirement 31.6)", () => {
  it("Frontend and Backend share the Pumpkin Spice Checkout War_Room; Platform can't enter it", () => {
    const s = demo();
    expect(s.alliances.map((a) => [a.id, a.name, a.guilds, a.label])).toEqual([["pumpkin-spice", "Pumpkin Spice Checkout", ["frontend", "backend"], "war-room"]]);
    for (const id of ["g1", "g2"]) {
      s.act(id, { type: "travel", to: { kind: "warroom", id: "pumpkin-spice" } });
      expect(s.players.get(id)!.areaId).toBe("warroom:pumpkin-spice");
      // Its own chat channel (Requirement 31.2).
      expect(s.players.get(id)!.channel).toBe("#war-pumpkin-spice");
    }
    s.drain();
    s.act("g3", { type: "travel", to: { kind: "warroom", id: "pumpkin-spice" } });
    const out = s.drain();
    expect(s.players.get("g3")!.areaId).toBe("hall:platform");
    expect(toasts(out, "g3")).toContain("Only members of the two allied Guilds can enter this War Room.");
  });

  it("a door in each Guild_Hall leads in, and the War_Room's doors lead back", () => {
    const s = demo();
    const hall = s.layout("hall:frontend");
    const door = hall.zones.find((z) => z.target?.kind === "warroom")!;
    expect(door.target).toEqual({ kind: "warroom", id: "pumpkin-spice" });
    expect(s.layout("hall:platform").zones.some((z) => z.target?.kind === "warroom")).toBe(false);
    // Walk into the door: arrive by the Frontend door of the War_Room.
    const me = s.entitiesOf("hall:frontend").get("g1") as CharacterEntity;
    me.x = door.i + 0.2;
    me.y = door.j + 1;
    run(s, 0.75);
    expect(s.players.get("g1")!.areaId).toBe("warroom:pumpkin-spice");
    const wr = s.layout("warroom:pumpkin-spice");
    const at = s.entitiesOf("warroom:pumpkin-spice").get("g1")!;
    expect([at.x, at.y]).toEqual([wr.arrivals["from:hall:frontend"]!.x, wr.arrivals["from:hall:frontend"]!.y]);
    // The Backend door takes a Frontend member home to their own Hall.
    const back = wr.zones.find((z) => z.kind === "exit" && z.target?.id === "backend")!;
    at.x = back.i + 0.2;
    at.y = back.j + 1;
    run(s, 0.75);
    expect(s.players.get("g1")!.areaId).toBe("hall:frontend");
    const home = s.entitiesOf("hall:frontend").get("g1")!;
    expect(home.y).toBe(hall.arrivals["from:warroom:pumpkin-spice"]!.y);
  });

  it("the board lists only open issues labelled war-room that the viewer can read, and the dice pick from it", () => {
    const s = demo();
    for (const id of ["g1", "g2"]) s.act(id, { type: "travel", to: { kind: "warroom", id: "pumpkin-spice" } });
    const front = s.request("g1", { kind: "board" }) as PoolItem[];
    const back = s.request("g2", { kind: "board" }) as PoolItem[];
    // Frontend reads hollowmere-web and -api; Backend only -api (Requirement 31.3).
    expect(front.map((x) => x.itemKey)).toEqual(["issue:hollowmere-api#64", "issue:hollowmere-web#47"]);
    expect(back.map((x) => x.itemKey)).toEqual(["issue:hollowmere-api#64"]);
    for (const x of front) expect(x.labels).toContain("war-room");
    expect((s.request("g2", { kind: "dice" }) as PoolItem).itemKey).toBe("issue:hollowmere-api#64");
    expect(s.request("g2", { kind: "dice", size: "S" })).toBeNull();
    // A Guild Hall's board is still the Guild's own Open_Pool.
    s.act("g1", { type: "travel", to: { kind: "hall", id: "home" } });
    expect((s.request("g1", { kind: "board" }) as PoolItem[]).some((x) => x.labels.includes("war-room"))).toBe(false);
  });

  it("a War_Room board item can be claimed from there, by someone who can read it", () => {
    const s = demo();
    s.act("g2", { type: "travel", to: { kind: "warroom", id: "pumpkin-spice" } });
    expect(s.claimPoolItem(s.players.get("g2")!, "issue:hollowmere-web#47")).toBe(false);
    expect(s.claimPoolItem(s.players.get("g2")!, "issue:hollowmere-api#64")).toBe(true);
    expect(s.players.get("g2")!.claimed.has("gremlin:hollowmere-api#64")).toBe(true);
  });

  it("chat in the War_Room reaches only the people in it, at the war table too", () => {
    const s = demo();
    for (const id of ["g1", "g2"]) s.act(id, { type: "travel", to: { kind: "warroom", id: "pumpkin-spice" } });
    const me = s.entitiesOf("warroom:pumpkin-spice").get("g1") as CharacterEntity;
    const table = s.layout("warroom:pumpkin-spice").zones.find((z) => z.kind === "table")!;
    me.x = table.i + table.w / 2;
    me.y = table.j - 0.5;
    s.act("g1", { type: "sit", zoneId: table.id });
    expect(s.players.get("g1")!.channel).toBe("#war-pumpkin-spice");
    s.drain();
    s.act("g1", { type: "chat", body: "Spice discount ships tonight" });
    const out = s.drain();
    expect(notes(out, "g2").some((n) => n.kind === "chat" && n.channel === "#war-pumpkin-spice" && n.body === "Spice discount ships tonight")).toBe(true);
    expect(notes(out, "g3").some((n) => n.kind === "chat")).toBe(false);
  });

  it("the Directory lists the Player's War_Rooms and who may propose or dissolve", () => {
    const s = demo();
    const d1 = s.request("g1", { kind: "directory" }) as Directory;
    expect(d1.warRooms).toEqual([{ id: "pumpkin-spice", name: "Pumpkin Spice Checkout", label: "war-room", guilds: [{ id: "frontend", name: "Frontend" }, { id: "backend", name: "Backend" }], online: 0, canDissolve: true }]);
    expect(d1.guilds.find((g) => g.id === "backend")).toMatchObject({ ally: true, canPropose: false });
    expect(d1.guilds.find((g) => g.id === "platform")).toMatchObject({ canPropose: true });
    expect((s.request("g3", { kind: "directory" }) as Directory).warRooms).toEqual([]);
    // Others never learn which War_Room someone is in.
    s.act("g1", { type: "travel", to: { kind: "warroom", id: "pumpkin-spice" } });
    expect((s.request("g3", { kind: "directory" }) as Directory).people.find((x) => x.id === "g1")!.place).toBe("in a War Room");
  });
});

describe("proposing, accepting, and dissolving in the Demo_Realm (Requirements 31.1, 31.5)", () => {
  it("a Guildmaster's proposal is accepted by the cast after a moment and opens a War_Room with doors in both Halls", () => {
    const s = demo();
    s.act("g1", { type: "alliance:propose", guildId: "platform", name: "Night Shift", label: "ops-help" });
    let out = s.drain();
    expect(toasts(out, "g1")[0]).toMatch(/You proposed the Alliance "Night Shift" to the Platform Guild\. Sable Okafor is reading it/);
    // A Guest leading Platform sees the proposal too.
    const shown = notes(out, "g3").find((n) => n.kind === "alliance") as { proposal: AllianceProposal | null } | undefined;
    expect(shown?.proposal).toMatchObject({ name: "Night Shift", label: "ops-help", fromGuild: { id: "frontend" }, toGuild: { id: "platform" } });
    // A second proposal for the same pair is refused while the first is open.
    s.act("g1", { type: "alliance:propose", guildId: "platform", name: "Again" });
    expect(toasts(s.drain(), "g1")).toEqual(["Your Guild already has an Alliance, or an open proposal, with that Guild."]);
    run(s, 3);
    out = s.drain();
    const night = s.alliances.find((a) => a.name === "Night Shift")!;
    expect(night).toMatchObject({ guilds: ["frontend", "platform"], label: "ops-help" });
    for (const id of ["g1", "g3"]) expect(toasts(out, id).some((t) => t.includes('the War Room "Night Shift" is open'))).toBe(true);
    expect(notes(out, "g3").find((n) => n.kind === "alliance")).toEqual({ kind: "alliance", proposal: null });
    for (const g of ["frontend", "platform"]) expect(s.layout(`hall:${g}`).zones.some((z) => z.target?.kind === "warroom" && z.target.id === night.id)).toBe(true);
    s.act("g3", { type: "travel", to: { kind: "warroom", id: night.id } });
    expect(s.players.get("g3")!.areaId).toBe(`warroom:${night.id}`);
    // Players standing in the rebuilt Frontend Hall stay in it.
    expect(s.players.get("g1")!.areaId).toBe("hall:frontend");
  });

  it("a Guest leading the asked Guild may decline first", () => {
    const s = demo();
    s.act("g1", { type: "alliance:propose", guildId: "platform", name: "Night Shift" });
    const id = (notes(s.drain(), "g3").find((n) => n.kind === "alliance") as { proposal: AllianceProposal }).proposal.id;
    s.act("g2", { type: "alliance:answer", allianceId: id, accept: true });
    s.act("g3", { type: "alliance:answer", allianceId: id, accept: false });
    const out = s.drain();
    expect(toasts(out, "g1")).toContain('Guest Three declined the Alliance "Night Shift" for the Platform Guild.');
    run(s, 3);
    expect(s.alliances.map((a) => a.id)).toEqual(["pumpkin-spice"]);
  });

  it("only a Guildmaster proposes or dissolves, and never to a hidden Guild or their own", () => {
    const s = new RealmSim({ rng: () => 0 });
    s.join({ id: "m", name: "Member", guild: "frontend", isGuest: true, guildmasterOf: [] });
    s.join({ id: "gm", name: "Lead", guild: "frontend", isGuest: true });
    s.drain();
    s.act("m", { type: "alliance:propose", guildId: "platform", name: "Nope" });
    s.act("m", { type: "alliance:dissolve", allianceId: "pumpkin-spice" });
    s.act("gm", { type: "alliance:propose", guildId: "secret", name: "Hidden" });
    s.act("gm", { type: "alliance:propose", guildId: "frontend", name: "Self" });
    const out = s.drain();
    expect(toasts(out, "m")).toEqual(["Only a Guildmaster can propose an Alliance.", "Only a Guildmaster of one of its two Guilds can dissolve an Alliance."]);
    expect(toasts(out, "gm")).toEqual(["There's no such Guild to ally with.", "A Guild can't ally with itself."]);
    expect(s.alliances.map((a) => a.id)).toEqual(["pumpkin-spice"]);
  });

  it("dissolving moves everyone in the War_Room to their own Guild_Hall and removes the doors", () => {
    const s = demo();
    for (const id of ["g1", "g2"]) s.act(id, { type: "travel", to: { kind: "warroom", id: "pumpkin-spice" } });
    s.drain();
    s.act("g2", { type: "alliance:dissolve", allianceId: "pumpkin-spice" });
    const out = s.drain();
    expect(s.alliances).toEqual([]);
    expect(s.players.get("g1")!.areaId).toBe("hall:frontend");
    expect(s.players.get("g2")!.areaId).toBe("hall:backend");
    expect(toasts(out, "g1")).toContain("The Alliance was dissolved, so its War Room is closed. You're back in your Guild Hall.");
    expect(toasts(out, "g1")).toContain('Guest Two dissolved the Alliance "Pumpkin Spice Checkout". Its War Room is closed.');
    expect(s.layout("hall:frontend").zones.some((z) => z.target?.kind === "warroom")).toBe(false);
    s.act("g1", { type: "travel", to: { kind: "warroom", id: "pumpkin-spice" } });
    expect(s.players.get("g1")!.areaId).toBe("hall:frontend");
  });
});

describe("persistent Realms: Alliance actions go to the host's Event_Queue", () => {
  const world = (): WorldDef => ({
    realmId: "gh-1",
    name: "Crypt Keepers",
    isDemo: false,
    guilds: [
      { id: "web", name: "Web", color: "#4aa0ff", emblem: 1, foyer: "open", repos: ["spellbook"], motto: "", trophies: [], slack: "" },
      { id: "api", name: "API", color: "#ff8a3d", emblem: 2, foyer: "open", repos: ["grimoire"], motto: "", trophies: [], slack: "" },
    ],
    repos: {
      spellbook: { name: "spellbook", fullName: "crypt-keepers/spellbook", color: "#4aa0ff", files: [{ path: "src/a.ts", bytes: 10, lastModified: 1 }], at: 1 },
      grimoire: { name: "grimoire", fullName: "crypt-keepers/grimoire", color: "#ff8a3d", files: [{ path: "src/b.ts", bytes: 10, lastModified: 1 }], at: 1 },
    },
    people: [],
  });

  it("propose, answer, and dissolve become HostEvents; proposals from the host reach the asked Guild's Guildmasters", () => {
    const s = new RealmSim({ world: world() });
    s.join({ id: "w", name: "Wren", guild: "web", guilds: ["web"], isGuest: false, guildmasterOf: ["web"] });
    s.join({ id: "a", name: "Ada", guild: "api", guilds: ["api"], isGuest: false, guildmasterOf: ["api"] });
    s.join({ id: "t", name: "Tob", guild: "api", guilds: ["api"], isGuest: false });
    s.drain();
    s.act("w", { type: "alliance:propose", guildId: "api", name: "Runes" });
    s.act("a", { type: "alliance:answer", allianceId: "x", accept: true });
    s.act("a", { type: "alliance:dissolve", allianceId: "x" });
    expect(hostEvents(s.drain())).toEqual([
      { kind: "alliance-propose", playerId: "w", guildId: "api", name: "Runes" },
      { kind: "alliance-answer", playerId: "a", allianceId: "x", accept: true },
      { kind: "alliance-dissolve", playerId: "a", allianceId: "x" },
    ]);
    const proposal: AllianceProposal = { id: "x", fromGuild: { id: "web", name: "Web" }, toGuild: { id: "api", name: "API" }, fromId: "w", fromName: "Wren", name: "Runes", expiresAt: 5 };
    s.setProposals([proposal]);
    let out = s.drain();
    expect(notes(out, "a")).toEqual([{ kind: "alliance", proposal }]);
    expect(notes(out, "t")).toEqual([]);
    expect(notes(out, "w")).toEqual([]);
    // The same list again sends nothing; an empty one clears the prompt.
    s.setProposals([proposal]);
    expect(s.drain()).toEqual([]);
    s.setProposals([]);
    out = s.drain();
    expect(notes(out, "a")).toEqual([{ kind: "alliance", proposal: null }]);
  });

  it("a new world with the Alliance opens the War_Room; leaving both Guilds sends a Player home", () => {
    const s = new RealmSim({ world: world() });
    s.join({ id: "w", name: "Wren", guild: "web", guilds: ["web"], readable: ["spellbook"], isGuest: false });
    s.setWorld({ ...world(), alliances: [{ id: "c1", name: "Runes", guilds: ["web", "api"], label: "runes" }] });
    s.act("w", { type: "travel", to: { kind: "warroom", id: "c1" } });
    expect(s.players.get("w")!.areaId).toBe("warroom:c1");
    // A rename rebuilds the room around the people in it.
    s.setWorld({ ...world(), alliances: [{ id: "c1", name: "Runes II", guilds: ["web", "api"], label: "runes" }] });
    expect(s.players.get("w")!.areaId).toBe("warroom:c1");
    expect(s.layout("warroom:c1").name).toBe("Runes II War Room");
    s.drain();
    s.setAccess("w", { guilds: [], readable: [] });
    const out = s.drain();
    expect(s.players.get("w")!.areaId).toBe("tavern:gh-1");
    expect(toasts(out, "w")).toContain("You're no longer in either of this War Room's Guilds on GitHub, so you're back home.");
  });
});

describe("pure rules", () => {
  it("proposals stay open for 7 days", () => {
    expect(proposalOpen(0, ALLIANCE_PROPOSAL_MS - 1)).toBe(true);
    expect(proposalOpen(0, ALLIANCE_PROPOSAL_MS)).toBe(false);
  });

  it("checkProposal picks the proposing Guild and refuses taken pairs in either order", () => {
    expect(checkProposal({ guildmasterOf: ["web", "api"], primary: "api", target: "ops", targetVisible: true, taken: [] })).toEqual({ ok: true, from: "api" });
    expect(checkProposal({ guildmasterOf: ["web", "api"], primary: "api", target: "api", targetVisible: true, taken: [] })).toEqual({ ok: true, from: "web" });
    expect(checkProposal({ guildmasterOf: ["web"], primary: "web", target: "ops", targetVisible: true, taken: [["ops", "web"]] }).ok).toBe(false);
    expect(checkProposal({ guildmasterOf: ["web"], primary: "web", target: "ops", targetVisible: false, taken: [] }).ok).toBe(false);
  });

  it("the actions are validated: names and labels are bounded and printable", () => {
    expect(ClientActionSchema.safeParse({ type: "alliance:propose", guildId: "api", name: "Runes", label: "war-room" }).success).toBe(true);
    expect(ClientActionSchema.safeParse({ type: "alliance:propose", guildId: "api", name: "" }).success).toBe(false);
    expect(ClientActionSchema.safeParse({ type: "alliance:propose", guildId: "api", name: "x".repeat(41) }).success).toBe(false);
    expect(ClientActionSchema.safeParse({ type: "alliance:propose", guildId: "api", name: "Bad\u0007name" }).success).toBe(false);
    expect(ClientActionSchema.safeParse({ type: "alliance:propose", guildId: "api", name: "Ok", label: "l".repeat(51) }).success).toBe(false);
    expect(ClientActionSchema.safeParse({ type: "alliance:answer", allianceId: "x", accept: "yes" }).success).toBe(false);
    expect(ClientActionSchema.safeParse({ type: "travel", to: { kind: "warroom", id: "x" } }).success).toBe(true);
  });
});
