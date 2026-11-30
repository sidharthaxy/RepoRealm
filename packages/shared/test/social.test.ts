import { describe, expect, it } from "vitest";
import { CONFIG } from "../src/config.ts";
import type { Notify } from "../src/protocol.ts";
import { RealmSim, type Outbound } from "../src/sim/realm.ts";
import type { WorldDef } from "../src/sim/world.ts";

/**
 * Task 24.3: Tavern Encounters (pairs, cooldown, entry delay, Sealed_Chamber and opted-out
 * Players skipped), Adventurer_Card redaction, and the joint high-five window
 * (Requirements 12.2, 12.3, 12.5, 12.7, 19.6).
 */

const NOW = 1_800_000_000_000;
const TAVERN = "tavern:gh-1";

function world(): WorldDef {
  const files = (paths: string[]) => paths.map((path) => ({ path, bytes: 4000, lastModified: NOW - 86_400_000 }));
  return {
    realmId: "gh-1",
    name: "Crypt Keepers",
    isDemo: false,
    guilds: [
      { id: "web", name: "Web", color: "#4aa0ff", emblem: 1, foyer: "open", repos: ["spellbook"], motto: "", trophies: [], slack: "" },
      { id: "data", name: "Data", color: "#52a852", emblem: 2, foyer: "open", repos: ["ledger"], motto: "", trophies: [], slack: "" },
    ],
    repos: {
      spellbook: { name: "spellbook", fullName: "crypt-keepers/spellbook", color: "#4aa0ff", files: files(["src/fire.ts", "src/fire.test.ts"]), at: NOW },
      ledger: { name: "ledger", fullName: "crypt-keepers/ledger", color: "#52a852", files: files(["src/ledger.ts", "src/ledger.test.ts"]), at: NOW },
    },
    people: [],
  };
}

function newSim(): RealmSim {
  return new RealmSim({ world: world(), allowDebug: true, rng: () => 0.5 });
}

type JoinInput = Parameters<RealmSim["join"]>[0];

/** Join and walk into the Tavern, then stand on tile centre (x, y). Free tiles: row 10, columns 1–21. */
function enterTavern(sim: RealmSim, id: string, x: number, y = 10.5, extra: Partial<JoinInput> = {}): void {
  sim.join({ id, name: id.toUpperCase(), guild: "web", isGuest: false, xp: 0, ...extra });
  sim.act(id, { type: "debug:travel", areaId: TAVERN });
  moveTo(sim, id, x, y);
}

function moveTo(sim: RealmSim, id: string, x: number, y = 10.5): void {
  sim.act(id, { type: "debug:teleport", x, y });
  const e = sim.entitiesOf(TAVERN).get(id)!;
  expect([e.x, e.y]).toEqual([x, y]);
}

/** Advance time in 0.1 s steps, returning everything the sim sent. */
function run(sim: RealmSim, seconds: number): Outbound[] {
  const out: Outbound[] = [];
  for (let k = 0; k < Math.round(seconds * 10); k++) {
    sim.tick(0.1);
    out.push(...sim.drain());
  }
  return out;
}

/** Encounter offers (non-null encounter notifications) as `to->with`. */
function offers(out: Outbound[]): string[] {
  const list: string[] = [];
  for (const o of out) if (o.to === "player" && o.notify.kind === "encounter" && o.notify.encounter) list.push(`${o.id}->${o.notify.encounter.personId}`);
  return list;
}

describe("Tavern Encounters", () => {
  it("offers two Players one Encounter each, about each other, within 3 tiles", () => {
    const sim = newSim();
    enterTavern(sim, "a", 10.5);
    enterTavern(sim, "b", 12.5);
    sim.drain();
    const out = offers(run(sim, 10));
    expect(out.sort()).toEqual(["a->b", "b->a"]);
  });

  it("carries the other Player's name, Guild and Class in the prompt", () => {
    const sim = newSim();
    enterTavern(sim, "a", 10.5);
    enterTavern(sim, "b", 11.5, 10.5, { guild: "data", cls: "bard" });
    sim.drain();
    const n = run(sim, 5).find((o): o is Extract<Outbound, { to: "player" }> => o.to === "player" && o.id === "a" && o.notify.kind === "encounter");
    expect(n).toBeDefined();
    expect((n!.notify as Extract<Notify, { kind: "encounter" }>).encounter).toMatchObject({ personId: "b", name: "B", guild: "Data", cls: "bard" });
  });

  it("does not offer Players more than 3 tiles apart", () => {
    const sim = newSim();
    enterTavern(sim, "a", 10.5);
    enterTavern(sim, "b", 10.5 + Math.ceil(CONFIG.encounterRange) + 1);
    sim.drain();
    expect(offers(run(sim, 10))).toEqual([]);
  });

  it("waits 3.6 seconds after entering the Tavern", () => {
    const sim = newSim();
    enterTavern(sim, "a", 10.5);
    enterTavern(sim, "b", 11.5);
    sim.drain();
    expect(offers(run(sim, CONFIG.encounterEntryDelayMs / 1000 - 0.2))).toEqual([]);
    expect(offers(run(sim, 0.4)).sort()).toEqual(["a->b", "b->a"]);
  });

  it("restarts the entry delay when a Player leaves and comes back", () => {
    const sim = newSim();
    enterTavern(sim, "a", 10.5);
    sim.join({ id: "b", name: "B", guild: "web", isGuest: false, xp: 0 });
    run(sim, 10);
    sim.act("b", { type: "debug:travel", areaId: TAVERN });
    moveTo(sim, "b", 11.5);
    sim.drain();
    const early = offers(run(sim, 3.2));
    expect(early).not.toContain("b->a");
    expect(offers(run(sim, 1))).toContain("b->a");
  });

  it("keeps one Encounter per Player at a time: a third Player nearby doesn't replace it", () => {
    const sim = newSim();
    enterTavern(sim, "a", 10.5);
    enterTavern(sim, "b", 11.5);
    enterTavern(sim, "c", 12.5);
    sim.drain();
    const out = offers(run(sim, 20));
    // The first two Players in range are paired with each other, both ways, once.
    for (const id of ["a", "b"]) expect(out.filter((o) => o.startsWith(`${id}->`))).toHaveLength(1);
    expect(out).toContain("a->b");
    expect(out).toContain("b->a");
    // C has nobody free to meet while A and B are in their Encounter.
    expect(out.filter((o) => o.startsWith("c->"))).toEqual([]);
  });

  it("offers the same pair at most once every 10 minutes, even after walking away and back", () => {
    const sim = newSim();
    enterTavern(sim, "a", 10.5);
    enterTavern(sim, "b", 11.5);
    sim.drain();
    expect(offers(run(sim, 5)).sort()).toEqual(["a->b", "b->a"]);
    // Dismiss the prompt and stay put: no repeat.
    sim.act("a", { type: "encounter:done" });
    sim.act("b", { type: "encounter:done" });
    expect(offers(run(sim, 30))).toEqual([]);
    // Walk out of range (the prompt clears) and back in: still on cooldown.
    moveTo(sim, "b", 17.5);
    run(sim, 1);
    moveTo(sim, "b", 11.5);
    expect(offers(run(sim, 60))).toEqual([]);
    // Once 10 minutes have passed since the first offer, the pair meets again.
    run(sim, CONFIG.encounterCooldownMs / 1000 - 100);
    moveTo(sim, "b", 17.5);
    run(sim, 1);
    moveTo(sim, "b", 11.5);
    expect(offers(run(sim, 10)).sort()).toEqual(["a->b", "b->a"]);
  });

  it("clears the prompt when the other Player walks out of range", () => {
    const sim = newSim();
    enterTavern(sim, "a", 10.5);
    enterTavern(sim, "b", 11.5);
    sim.drain();
    run(sim, 5);
    moveTo(sim, "b", 10.5 + Math.ceil(CONFIG.encounterClearRange) + 1);
    const cleared = run(sim, 1).filter((o) => o.to === "player" && o.id === "a" && o.notify.kind === "encounter" && o.notify.encounter === null);
    expect(cleared).toHaveLength(1);
  });

  it("skips a Player in a Sealed_Chamber, both ways, until they leave it", () => {
    const sim = newSim();
    enterTavern(sim, "a", 10.5);
    enterTavern(sim, "b", 11.5);
    sim.act("a", { type: "settings", sealed: true });
    sim.drain();
    expect(offers(run(sim, 10))).toEqual([]);
    sim.act("a", { type: "settings", sealed: false });
    expect(offers(run(sim, 1)).sort()).toEqual(["a->b", "b->a"]);
  });

  it("entering a Sealed_Chamber clears an open Encounter prompt", () => {
    const sim = newSim();
    enterTavern(sim, "a", 10.5);
    enterTavern(sim, "b", 11.5);
    sim.drain();
    run(sim, 5);
    sim.act("a", { type: "settings", sealed: true });
    const out = sim.drain();
    expect(out.some((o) => o.to === "player" && o.id === "a" && o.notify.kind === "encounter" && o.notify.encounter === null)).toBe(true);
  });

  it("skips a Player who turned Encounters off, both ways", () => {
    const sim = newSim();
    enterTavern(sim, "a", 10.5);
    enterTavern(sim, "b", 11.5);
    sim.act("b", { type: "settings", encounters: false });
    sim.drain();
    expect(offers(run(sim, 10))).toEqual([]);
    sim.act("b", { type: "settings", encounters: true });
    expect(offers(run(sim, 1)).sort()).toEqual(["a->b", "b->a"]);
  });

  it("never offers an Encounter with a Resident", () => {
    const sim = newSim();
    // Hazel the witch stands at (9.4, 1.6).
    enterTavern(sim, "a", 9.5, 2.5);
    sim.drain();
    expect(offers(run(sim, 10))).toEqual([]);
  });

  it("happens only in the Tavern", () => {
    const sim = newSim();
    sim.join({ id: "a", name: "A", guild: "web", isGuest: false, xp: 0 });
    sim.join({ id: "b", name: "B", guild: "web", isGuest: false, xp: 0 });
    const hall = sim.entitiesOf("hall:web");
    const [a, b] = [hall.get("a")!, hall.get("b")!];
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThanOrEqual(CONFIG.encounterRange);
    sim.drain();
    expect(offers(run(sim, 10))).toEqual([]);
  });

  // Requirement 12.2: both people get the prompt, and neither within 3.6 s of entering.
  it("does not offer a third Player an Encounter with someone already in one (one-sided prompt)", () => {
    const sim = newSim();
    enterTavern(sim, "a", 10.5);
    enterTavern(sim, "b", 11.5);
    enterTavern(sim, "c", 12.5);
    sim.drain();
    const out = offers(run(sim, 10));
    // Today C is offered A while A stays in its Encounter with B, so A is never offered C.
    for (const o of out) {
      const [from, to] = o.split("->");
      expect(out).toContain(`${to}->${from}`);
    }
  });

  it("does not offer a settled Player an Encounter with someone who entered less than 3.6 s ago", () => {
    const sim = newSim();
    enterTavern(sim, "b", 11.5);
    run(sim, 10);
    enterTavern(sim, "a", 10.5);
    sim.drain();
    // Today B is offered A on the next tick; A gets the prompt 3.6 s later.
    expect(offers(run(sim, 3))).toEqual([]);
  });
});

describe("Adventurer_Card redaction", () => {
  /** web reads spellbook, data reads ledger; "both" belongs to both Guilds. */
  function realm(): RealmSim {
    const sim = newSim();
    sim.join({ id: "w", name: "Wren", guild: "web", isGuest: false, xp: 120 });
    sim.join({ id: "d", name: "Dax", guild: "data", isGuest: false, xp: 340, cls: "oracle" });
    sim.join({ id: "both", name: "Bea", guild: "web", guilds: ["web", "data"], isGuest: false, xp: 50 });
    sim.drain();
    return sim;
  }
  const card = (sim: RealmSim, viewer: string, id: string) => sim.request(viewer, { kind: "card", id })!;

  it("shows 'Looking for a quest' to everyone when nothing is claimed", () => {
    const sim = realm();
    for (const v of ["w", "d", "both"]) expect(card(sim, v, "d").quest).toBe("Looking for a quest");
  });

  it("hides a claimed Ghost's repository from a viewer who can't read it", () => {
    const sim = realm();
    sim.setRepoGhosts("ledger", [{ testId: "ledger > balances", testFile: "src/ledger.test.ts", message: "expected 1 to be 2", claimantId: "d" }]);
    expect(sim.players.get("d")!.claimed.size).toBe(1);
    expect(card(sim, "w", "d").quest).toBe("On a quest");
    expect(card(sim, "both", "d").quest).toBe("On a quest in ledger");
    expect(card(sim, "d", "d").quest).toBe("On a quest in ledger");
  });

  it("hides a claimed Gremlin's repository from a viewer who can't read it", () => {
    const sim = realm();
    sim.setRepoIssues("spellbook", [{ number: 7, title: "Fire spreads", state: "open", labels: ["bug"], roomHint: "", url: "", updatedAt: NOW, version: "v", claimantId: "w" }]);
    expect([...sim.players.get("w")!.claimed]).toEqual(["gremlin:spellbook#7"]);
    expect(card(sim, "d", "w").quest).toBe("On a quest");
    expect(card(sim, "both", "w").quest).toBe("On a quest in spellbook");
  });

  it("never mentions the repository name in a redacted card", () => {
    const sim = realm();
    sim.setRepoGhosts("ledger", [{ testId: "ledger > balances", testFile: "src/ledger.test.ts", message: "boom", claimantId: "d" }]);
    expect(JSON.stringify(card(sim, "w", "d"))).not.toContain("ledger");
  });

  it("shows XP only on the viewer's own card", () => {
    const sim = realm();
    expect(card(sim, "d", "d")).toMatchObject({ isSelf: true, xp: 340 });
    expect(card(sim, "w", "d").isSelf).toBe(false);
    expect(card(sim, "w", "d").xp).toBeUndefined();
    expect(card(sim, "both", "d").xp).toBeUndefined();
  });

  it("shows a sealed Player as 'In a Sealed Chamber' instead of their status", () => {
    const sim = realm();
    sim.act("d", { type: "settings", status: "Migrating tables" });
    expect(card(sim, "w", "d").status).toBe("Migrating tables");
    sim.act("d", { type: "settings", sealed: true });
    expect(card(sim, "w", "d").status).toBe("In a Sealed Chamber");
  });

  it("returns null for someone who isn't in the Realm", () => {
    expect(card(realm(), "w", "nobody")).toBeNull();
  });

  it("hides the location in the Waystone_Directory when hideLocation is on", () => {
    const sim = realm();
    const place = (viewer: string, id: string) => sim.request(viewer, { kind: "directory" })!.people.find((x) => x.id === id)?.place;
    expect(place("w", "d")).toBe("in the Data Hall");
    sim.act("d", { type: "settings", hideLocation: true });
    expect(place("w", "d")).toBe("location hidden");
    // Hiding wins over the Sealed_Chamber label.
    sim.act("d", { type: "settings", sealed: true });
    expect(place("w", "d")).toBe("location hidden");
    sim.act("d", { type: "settings", hideLocation: false });
    expect(place("w", "d")).toBe("in a Sealed Chamber");
    expect(JSON.stringify(sim.request("w", { kind: "directory" }))).not.toContain("hall:data");
  });

  it("redacts a demo person's quest for a Guest who can't read its repository", () => {
    const sim = new RealmSim({ rng: () => 0.5 });
    sim.join({ id: "guest", name: "Guest", guild: "backend", isGuest: true });
    // Backend reads hollowmere-api only. Mira's quest is in hollowmere-web, Rowan's in hollowmere-api.
    expect(sim.request("guest", { kind: "card", id: "mira" })!.quest).toBe("On a quest");
    expect(sim.request("guest", { kind: "card", id: "rowan" })!.quest).toBe("Raid #58 · Idempotent webhooks");
    expect(sim.request("guest", { kind: "card", id: "rowan" })!.xp).toBeUndefined();
  });
});

describe("Joint high-five window", () => {
  /** Two Players standing `gap` tiles apart in the Tavern. */
  function pair(gap: number): RealmSim {
    const sim = newSim();
    enterTavern(sim, "a", 10.5);
    enterTavern(sim, "b", 10.5 + gap);
    sim.drain();
    return sim;
  }
  const fxTexts = (out: Outbound[]) => out.flatMap((o) => (o.to === "area" && o.notify.kind === "fx" && o.notify.fx.kind === "highfive" ? [o.notify.fx.text] : []));
  const toasts = (out: Outbound[], id: string) => out.flatMap((o) => (o.to === "player" && o.id === id && o.notify.kind === "toast" ? [o.notify.text] : []));
  const DOUBLE = "DOUBLE HIGH FIVE!";

  it("plays a joint high-five when both act within 3 seconds, standing close", () => {
    const sim = pair(1);
    sim.act("b", { type: "highfive", id: "a" });
    expect(fxTexts(sim.drain())).toEqual(["High five!"]);
    run(sim, 2);
    sim.act("a", { type: "highfive", id: "b" });
    const out = sim.drain();
    expect(fxTexts(out)).toEqual([DOUBLE]);
    expect(toasts(out, "a")).toContain("Double high-five with B!");
    expect(toasts(out, "b")).toContain("Double high-five with A!");
  });

  it("still counts at exactly the end of the window", () => {
    const sim = pair(1);
    sim.act("b", { type: "highfive", id: "a" });
    sim.tick(CONFIG.jointHighFiveMs / 1000);
    sim.drain();
    sim.act("a", { type: "highfive", id: "b" });
    expect(fxTexts(sim.drain())).toEqual([DOUBLE]);
  });

  it("is two single high-fives when the second comes after the window", () => {
    const sim = pair(1);
    sim.act("b", { type: "highfive", id: "a" });
    run(sim, CONFIG.jointHighFiveMs / 1000 + 0.5);
    sim.act("a", { type: "highfive", id: "b" });
    const out = sim.drain();
    expect(fxTexts(out)).toEqual(["High five!"]);
    expect(toasts(out, "a")).toContain("You high-fived B!");
  });

  it("is not joint when the Players stand too far apart, even inside the window", () => {
    const sim = pair(2);
    sim.act("b", { type: "highfive", id: "a" });
    sim.act("a", { type: "highfive", id: "b" });
    expect(fxTexts(sim.drain())).toEqual(["High five!", "High five!"]);
  });

  it("asks a Player out of reach to get closer, and plays nothing", () => {
    const sim = pair(Math.ceil(CONFIG.highFiveRange) + 2);
    sim.act("a", { type: "highfive", id: "b" });
    const out = sim.drain();
    expect(fxTexts(out)).toEqual([]);
    expect(toasts(out, "a")).toEqual(["Get closer to B to high-five."]);
  });

  it("needs both Players: one Player pressing twice is not joint", () => {
    const sim = pair(1);
    sim.act("a", { type: "highfive", id: "b" });
    run(sim, 1);
    sim.act("a", { type: "highfive", id: "b" });
    expect(fxTexts(sim.drain())).toEqual(["High five!"]);
  });

  it("needs the other Player to have high-fived me, not someone else", () => {
    const sim = newSim();
    enterTavern(sim, "a", 10.5);
    enterTavern(sim, "b", 11.5);
    enterTavern(sim, "c", 12.5);
    sim.drain();
    sim.act("b", { type: "highfive", id: "c" });
    sim.act("a", { type: "highfive", id: "b" });
    expect(fxTexts(sim.drain())).toEqual(["High five!", "High five!"]);
  });

  it("uses up the window: a third press right after a joint high-five is single", () => {
    const sim = pair(1);
    sim.act("b", { type: "highfive", id: "a" });
    sim.act("a", { type: "highfive", id: "b" });
    expect(fxTexts(sim.drain())).toEqual(["High five!", DOUBLE]);
    sim.act("b", { type: "highfive", id: "a" });
    expect(fxTexts(sim.drain())).toEqual(["High five!"]);
  });

  it("works through the high-five emote too", () => {
    const sim = pair(1);
    sim.act("b", { type: "emote", kind: "highfive" });
    run(sim, 1);
    sim.act("a", { type: "emote", kind: "highfive" });
    expect(fxTexts(sim.drain())).toEqual([DOUBLE]);
  });

  it("never high-fives a Resident", () => {
    const sim = newSim();
    enterTavern(sim, "a", 9.5, 2.5);
    sim.drain();
    sim.act("a", { type: "highfive", id: "hazel" });
    expect(fxTexts(sim.drain())).toEqual([]);
  });
});
