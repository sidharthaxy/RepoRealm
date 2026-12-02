import { describe, expect, it } from "vitest";
import { CONFIG } from "../src/config.ts";
import type { JoinCard, Notify } from "../src/protocol.ts";
import { ClientActionSchema } from "../src/schemas.ts";
import { RealmSim, type Outbound } from "../src/sim/realm.ts";
import type { WorldDef, WorldGuild } from "../src/sim/world.ts";

/** Task 1.7: one Join_Card for invites, flares, and knocks, with each kind's rules kept (Requirement 42). */

const guild = (id: string, over: Partial<WorldGuild> = {}): WorldGuild => ({ id, name: id.toUpperCase(), color: "#4aa0ff", emblem: 1, foyer: "open", repos: [], motto: "", trophies: [], slack: "", ...over });
const repo = (name: string) => ({ name, fullName: `org/${name}`, color: "#4aa0ff", files: ["src/a.ts", "lib/b.ts"].map((path) => ({ path, bytes: 4000, lastModified: 1_800_000_000_000 })), at: 1_800_000_000_000 });

function cardWorld(): WorldDef {
  return {
    realmId: "gh-1",
    name: "Crypt Keepers",
    isDemo: false,
    guilds: [guild("web", { repos: ["spellbook"] }), guild("data", { repos: ["ledger"] }), guild("ops", { foyer: "knock" }), guild("shade", { foyer: "hidden" })],
    repos: { spellbook: repo("spellbook"), ledger: repo("ledger") },
    people: [],
  };
}

/** a and b in web, d in data, o in ops, s in shade. */
function sim(): RealmSim {
  const s = new RealmSim({ world: cardWorld(), allowDebug: true });
  for (const [id, g] of [["a", "web"], ["b", "web"], ["d", "data"], ["o", "ops"], ["s", "shade"]] as const) s.join({ id, name: id.toUpperCase(), guild: g, isGuest: false, xp: 0 });
  s.drain();
  return s;
}
const notes = (out: Outbound[], id: string): Notify[] => out.flatMap((o) => (o.to === "player" && o.id === id ? [o.notify] : []));
const cardsIn = (out: Outbound[], id: string): JoinCard[] => notes(out, id).flatMap((n) => (n.kind === "card" && n.card ? [n.card] : []));
const gone = (out: Outbound[], id: string): string[] => notes(out, id).flatMap((n) => (n.kind === "card" && !n.card ? [n.id] : []));
const toasts = (out: Outbound[], id: string): string => notes(out, id).flatMap((n) => (n.kind === "toast" ? [n.text] : [])).join("|");
function later(s: RealmSim, seconds: number): Outbound[] {
  s.tick(seconds);
  return s.drain();
}

describe("invites", () => {
  it("bring the other Player beside the inviter only when they accept", () => {
    const s = sim();
    s.act("a", { type: "travel", to: { kind: "crypt", id: "spellbook" } });
    s.act("a", { type: "invite", id: "b" });
    const [card] = cardsIn(s.drain(), "b");
    expect(card).toMatchObject({ kind: "invite", fromId: "a", fromName: "A", place: "in a Crypt" });
    expect(s.players.get("b")!.areaId).toBe("hall:web");
    s.act("b", { type: "card:answer", cardId: card!.id, accept: true });
    expect(s.players.get("b")!.areaId).toBe("crypt:spellbook");
    const out = s.drain();
    expect(gone(out, "b")).toEqual([card!.id]);
    expect(toasts(out, "a")).toContain("B joined you.");
  });

  it("never move someone into a Crypt GitHub keeps them out of", () => {
    const s = sim();
    s.act("a", { type: "travel", to: { kind: "crypt", id: "spellbook" } });
    s.act("a", { type: "invite", id: "d" });
    const [card] = cardsIn(s.drain(), "d");
    s.act("d", { type: "card:answer", cardId: card!.id, accept: true });
    expect(s.players.get("d")!.areaId).toBe("hall:data");
    expect(toasts(s.drain(), "d")).toContain("GitHub doesn't give you access");
  });

  it("put a visitor in the Foyer, not past the velvet rope", () => {
    const s = sim();
    s.act("a", { type: "invite", id: "d" });
    s.act("d", { type: "card:answer", cardId: cardsIn(s.drain(), "d")[0]!.id, accept: true });
    const me = s.entitiesOf("hall:web").get("d")!;
    const foyer = s.layout("hall:web").zones.find((z) => z.kind === "foyer")!;
    expect(me.x >= foyer.i && me.x < foyer.i + foyer.w && me.y >= foyer.j && me.y < foyer.j + foyer.d).toBe(true);
    expect(s.players.get("d")!.visitor).toBe(true);
  });

  it("decline, lapse, and refuse a Sealed_Chamber", () => {
    const s = sim();
    s.act("a", { type: "invite", id: "b" });
    s.act("b", { type: "card:answer", cardId: cardsIn(s.drain(), "b")[0]!.id, accept: false });
    expect(toasts(s.drain(), "a")).toContain("B can't come right now.");

    s.act("a", { type: "invite", id: "b" });
    const [card] = cardsIn(s.drain(), "b");
    expect(gone(later(s, CONFIG.inviteTtlMs / 1000 + 1), "b")).toEqual([card!.id]);
    s.act("a", { type: "travel", to: { kind: "tavern", id: "home" } });
    s.act("b", { type: "card:answer", cardId: card!.id, accept: true });
    expect(s.players.get("b")!.areaId).toBe("hall:web");

    s.act("b", { type: "settings", sealed: true });
    s.drain();
    s.act("a", { type: "invite", id: "b" });
    const out = s.drain();
    expect(cardsIn(out, "b")).toEqual([]);
    expect(toasts(out, "a")).toContain("Sealed Chamber");
  });

  it("only their receiver can answer them, and a repeat replaces the one before", () => {
    const s = sim();
    s.act("a", { type: "invite", id: "b" });
    const [first] = cardsIn(s.drain(), "b");
    s.act("a", { type: "invite", id: "b" });
    const out = s.drain();
    expect(gone(out, "b")).toEqual([first!.id]);
    const [second] = cardsIn(out, "b");
    expect(s.cards.open("b").map((c) => c.id)).toEqual([second!.id]);
    s.act("a", { type: "travel", to: { kind: "tavern", id: "home" } });
    s.act("d", { type: "card:answer", cardId: second!.id, accept: true });
    expect(s.players.get("d")!.areaId).toBe("hall:data");
    expect(s.cards.open("b")).toHaveLength(1);
  });
});

describe("Signal Flares", () => {
  it("reach the Guild, not the sealed; each member answers their own card", () => {
    const s = sim();
    s.join({ id: "c", name: "C", guild: "web", isGuest: false });
    s.act("c", { type: "settings", sealed: true });
    s.act("a", { type: "travel", to: { kind: "tavern", id: "home" } });
    s.drain();
    s.act("a", { type: "flare" });
    const out = s.drain();
    expect(["b", "c", "d"].map((id) => cardsIn(out, id).length)).toEqual([1, 0, 0]);
    expect(toasts(out, "a")).toContain("sent to 1 Guild member.");
    // Moving on doesn't move the flare.
    s.act("a", { type: "travel", to: { kind: "hall", id: "home" } });
    s.act("b", { type: "card:answer", cardId: cardsIn(out, "b")[0]!.id, accept: true });
    expect(s.players.get("b")!.areaId).toBe("tavern:gh-1");
    expect(toasts(s.drain(), "a")).toContain("B answered your Signal Flare.");
  });

  it("say nothing to whoever fired when dismissed", () => {
    const s = sim();
    s.act("a", { type: "flare" });
    s.act("b", { type: "card:answer", cardId: cardsIn(s.drain(), "b")[0]!.id, accept: false });
    expect(toasts(s.drain(), "a")).toBe("");
  });
});

describe("knocks", () => {
  it("go to the Guild's members; the first answer settles it and admits the visitor to the Foyer", () => {
    const s = sim();
    s.join({ id: "o2", name: "O2", guild: "ops", isGuest: false });
    s.drain();
    s.act("a", { type: "travel", to: { kind: "hall", id: "ops" }, visitor: true });
    const out = s.drain();
    const [c1] = cardsIn(out, "o");
    const [c2] = cardsIn(out, "o2");
    expect(c1).toMatchObject({ kind: "knock", place: "at the OPS Foyer" });
    s.act("o", { type: "card:answer", cardId: c1!.id, accept: true });
    expect(s.players.get("a")!.areaId).toBe("hall:ops");
    expect(s.players.get("a")!.visitor).toBe(true);
    expect(gone(s.drain(), "o2")).toEqual([c2!.id]);
    expect(s.cards.open()).toEqual([]);
  });

  it("say once when nobody answers, and when nobody is home", () => {
    const s = sim();
    s.join({ id: "o2", name: "O2", guild: "ops", isGuest: false });
    s.act("a", { type: "travel", to: { kind: "hall", id: "ops" }, visitor: true });
    s.drain();
    const out = later(s, CONFIG.knockTimeoutMs / 1000 + 1);
    expect(notes(out, "a").filter((n) => n.kind === "toast" && /Nobody answered/.test(n.text))).toHaveLength(1);
    s.leave("o");
    s.leave("o2");
    s.act("a", { type: "travel", to: { kind: "hall", id: "ops" }, visitor: true });
    expect(toasts(s.drain(), "a")).toContain("nobody from OPS is online");
  });

  it("can't be answered by someone who left the Guild", () => {
    const s = sim();
    s.act("a", { type: "travel", to: { kind: "hall", id: "ops" }, visitor: true });
    const [c] = cardsIn(s.drain(), "o");
    s.setAccess("o", { guilds: [], readable: [], guild: "" });
    s.act("o", { type: "card:answer", cardId: c!.id, accept: true });
    expect(s.players.get("a")!.areaId).toBe("hall:web");
  });
});

describe("asking to join (Requirement 40)", () => {
  const ask = (s: RealmSim, from: string, to: string): JoinCard | undefined => {
    s.act(from, { type: "join:ask", id: to });
    return cardsIn(s.drain(), to)[0];
  };

  it("moves nobody until the other Player accepts, then puts the asker next to them", () => {
    const s = sim();
    s.act("b", { type: "travel", to: { kind: "crypt", id: "spellbook" } });
    const card = ask(s, "a", "b")!;
    expect(card).toMatchObject({ kind: "join", fromId: "a", place: "in a Crypt" });
    expect(s.players.get("a")!.areaId).toBe("hall:web");
    s.act("b", { type: "card:answer", cardId: card.id, accept: true });
    expect(s.players.get("a")!.areaId).toBe("crypt:spellbook");
    const [a, b] = ["a", "b"].map((id) => s.entitiesOf("crypt:spellbook").get(id)!);
    expect(Math.hypot(a!.x - b!.x, a!.y - b!.y)).toBeLessThan(3);
    expect(toasts(s.drain(), "b")).toContain("A joined you.");
  });

  it("tells the asker why when they can't enter, naming no repository", () => {
    const s = sim();
    s.act("d", { type: "travel", to: { kind: "crypt", id: "ledger" } });
    const card = ask(s, "a", "d")!;
    s.act("d", { type: "card:answer", cardId: card.id, accept: true });
    expect(s.players.get("a")!.areaId).toBe("hall:web");
    const out = s.drain();
    expect(toasts(out, "a")).toContain("GitHub doesn't give you access.");
    expect(toasts(out, "a")).not.toContain("ledger");
    expect(toasts(out, "d")).toContain("A can't enter the place you're in.");
  });

  it("uses the access the asker has when it is accepted, not when they asked", () => {
    const s = sim();
    s.act("b", { type: "travel", to: { kind: "crypt", id: "spellbook" } });
    const card = ask(s, "a", "b")!;
    s.setAccess("a", { guilds: [], readable: [], guild: "" });
    s.drain();
    s.act("b", { type: "card:answer", cardId: card.id, accept: true });
    expect(s.players.get("a")!.areaId).not.toBe("crypt:spellbook");
  });

  it("allows one open request; it can be declined or lapse, and then another is allowed", () => {
    const s = sim();
    const first = ask(s, "a", "b")!;
    s.act("a", { type: "join:ask", id: "d" });
    const out = s.drain();
    expect(cardsIn(out, "d")).toEqual([]);
    expect(toasts(out, "a")).toContain("already asked B");
    s.act("b", { type: "card:answer", cardId: first.id, accept: false });
    expect(toasts(s.drain(), "a")).toContain("B can't have company right now.");
    expect(ask(s, "a", "d")).toBeDefined();
    expect(toasts(later(s, CONFIG.inviteTtlMs / 1000 + 1), "a")).toContain("D didn't answer.");
    expect(ask(s, "a", "b")).toBeDefined();
  });

  it("never reaches the sealed, the hidden, oneself, or nobody", () => {
    const s = sim();
    s.act("b", { type: "settings", sealed: true });
    s.act("d", { type: "settings", hideLocation: true });
    s.drain();
    for (const id of ["b", "d", "a", "ghost"]) {
      s.act("a", { type: "join:ask", id });
      const out = s.drain();
      expect(cardsIn(out, id)).toEqual([]);
      expect(toasts(out, "a")).not.toBe("");
    }
    expect(s.cards.open()).toEqual([]);
    const can = Object.fromEntries(s.request("a", { kind: "directory" })!.people.map((p) => [p.id, p.canJoin]));
    expect(can).toMatchObject({ b: false, d: false, o: true });
    expect(s.request("a", { kind: "card", id: "o" })!.canJoin).toBe(true);
    expect(s.request("a", { kind: "card", id: "a" })!.canJoin).toBe(false);
  });

  it("works offline: the Demo_Realm's cast say yes after a moment", () => {
    const s = new RealmSim({});
    s.join({ id: "you", name: "Soul", guild: "frontend", isGuest: true });
    const people = s.request("you", { kind: "map" })!.people;
    expect(people.every((p) => p.canJoin && p.place !== "away")).toBe(true);
    s.act("you", { type: "join:ask", id: "juno" });
    s.act("you", { type: "join:ask", id: "kip" });
    expect(toasts(s.drain(), "you")).toContain("already asked");
    expect(s.players.get("you")!.areaId).toBe("hall:frontend");
    for (let k = 0; k < 25; k++) s.tick(0.1);
    expect(s.players.get("you")!.areaId).toBe("tavern:demo");
    const [me, juno] = ["you", "juno"].map((id) => s.entitiesOf("tavern:demo").get(id)!);
    expect(Math.hypot(me!.x - juno!.x, me!.y - juno!.y)).toBeLessThan(3);
  });
});

describe("leaving, sealing, reconnecting", () => {
  it("withdraws cards from and to someone who leaves or seals themselves", () => {
    const s = sim();
    s.act("a", { type: "invite", id: "b" });
    const [card] = cardsIn(s.drain(), "b");
    s.leave("a");
    expect(gone(s.drain(), "b")).toEqual([card!.id]);
    s.act("d", { type: "invite", id: "b" });
    s.act("b", { type: "settings", sealed: true });
    expect(s.cards.open()).toEqual([]);
  });

  it("shows waiting cards again after a reconnect", () => {
    const s = sim();
    s.act("a", { type: "invite", id: "b" });
    s.drain();
    s.join({ id: "b", name: "B", guild: "web", isGuest: false });
    expect(cardsIn(s.drain(), "b")).toHaveLength(1);
  });
});

it("the old answers are gone; card:answer is validated", () => {
  expect(ClientActionSchema.safeParse({ type: "card:answer", cardId: "card1", accept: true }).success).toBe(true);
  expect(ClientActionSchema.safeParse({ type: "join:ask", id: "b" }).success).toBe(true);
  for (const bad of [{ type: "join:ask", id: "" }, { type: "card:answer", cardId: "" , accept: true }, { type: "card:answer", cardId: "x" }, { type: "invite:answer", inviteId: "x", accept: true }, { type: "flare:go", flareId: "x" }, { type: "knock:answer", knockId: "x", accept: true }]) expect(ClientActionSchema.safeParse(bad).success).toBe(false);
});
