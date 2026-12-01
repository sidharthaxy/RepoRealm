import { describe, expect, it } from "vitest";
import { CONFIG } from "../src/config.ts";
import { demoBusyUntil } from "../src/demo/data.ts";
import type { CharacterEntity } from "../src/entities.ts";
import { generateHallLayout } from "../src/layout/hall.ts";
import { BUSY_UNTIL_MAX, BUSY_UNTIL_MIN, ClientActionSchema } from "../src/schemas.ts";
import { RealmSim, type Outbound } from "../src/sim/realm.ts";
import type { WorldDef } from "../src/sim/world.ts";

/**
 * Task 53.3: opt-in busy sharing (Requirement 36.5). A Player's "busy until" lives only in the
 * simulation: it shows on their character and Adventurer_Card for everyone, clears when they
 * say so, when it passes on the host's clock, and when they leave, and never reaches the host
 * to be stored. Also the Demo_Realm cast's meetings and the Guild_Hall's wall calendar.
 */

const NOW = Date.UTC(2026, 11, 1, 10, 0);
const MIN = 60_000;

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

/** A GitHub Realm with a hand-moved wall clock; Mira (web) and Dax (data) are in it. */
function realm(clock: { now: number } | null = { now: NOW }): RealmSim {
  const sim = new RealmSim({ world: world(), allowDebug: true, rng: () => 0.5, ...(clock ? { clock: () => clock.now } : {}) });
  sim.join({ id: "mira", name: "Mira", guild: "web", isGuest: false, xp: 0 });
  sim.join({ id: "dax", name: "Dax", guild: "data", isGuest: false, xp: 0 });
  sim.drain();
  return sim;
}

const entity = (sim: RealmSim, id: string) => sim.entitiesOf(sim.players.get(id)!.areaId).get(id) as CharacterEntity;
const card = (sim: RealmSim, viewer: string, id: string) => sim.request(viewer, { kind: "card", id })!;
const busy = (sim: RealmSim, id: string, until: number | null) => sim.act(id, { type: "settings", busy: until === null ? null : { until } });
const hostEvents = (out: Outbound[]) => out.filter((o) => o.to === "host");

describe("settings { busy } validation", () => {
  const parse = (b: unknown) => ClientActionSchema.safeParse({ type: "settings", busy: b }).success;

  it("takes a whole epoch-ms time in a sane range, or null", () => {
    expect(parse({ until: NOW + 30 * MIN })).toBe(true);
    expect(parse(null)).toBe(true);
    expect(parse({ until: BUSY_UNTIL_MIN })).toBe(true);
    expect(parse({ until: BUSY_UNTIL_MAX })).toBe(true);
    expect(ClientActionSchema.safeParse({ type: "settings" }).success).toBe(true);
  });

  it("refuses junk, and anything about the event besides the time", () => {
    for (const junk of [true, 0, "soon", [], {}, { until: "10:30" }, { until: NOW + 0.5 }, { until: -1 }, { until: Number.NaN }, { until: Number.POSITIVE_INFINITY }, { until: BUSY_UNTIL_MIN - 1 }, { until: BUSY_UNTIL_MAX + 1 }, { until: null }, { until: NOW, title: "1:1 with Rowan" }, { until: NOW, attendees: ["rowan"] }])
      expect(parse(junk), JSON.stringify(junk)).toBe(false);
  });
});

describe("a Player's shared busy time", () => {
  it("shows on their character and on their card, for others and for themselves", () => {
    const sim = realm();
    const until = NOW + 30 * MIN;
    busy(sim, "mira", until);
    expect(sim.players.get("mira")!.busyUntil).toBe(until);
    expect(entity(sim, "mira").busy).toBe(until);
    expect(card(sim, "dax", "mira").busyUntil).toBe(until);
    expect(card(sim, "mira", "mira").busyUntil).toBe(until);
    // Only the time: the card says nothing else about the meeting.
    expect(card(sim, "dax", "mira")).toMatchObject({ status: "Adventuring" });
    expect(card(sim, "dax", "dax").busyUntil).toBeUndefined();
  });

  it("is never sent to the host to be stored", () => {
    const sim = realm();
    busy(sim, "mira", NOW + 30 * MIN);
    busy(sim, "mira", NOW + 45 * MIN);
    busy(sim, "mira", null);
    expect(hostEvents(sim.drain())).toEqual([]);
    // Not even alongside a setting that is stored.
    sim.act("mira", { type: "settings", leaderboard: true, busy: { until: NOW + 30 * MIN } });
    expect(hostEvents(sim.drain())).toEqual([{ to: "host", event: { kind: "player-settings", playerId: "mira", leaderboard: true } }]);
    expect(sim.players.get("mira")!.busyUntil).toBe(NOW + 30 * MIN);
  });

  it("clears when the Player sends null", () => {
    const sim = realm();
    busy(sim, "mira", NOW + 30 * MIN);
    busy(sim, "mira", null);
    expect(sim.players.get("mira")!.busyUntil).toBe(0);
    expect(entity(sim, "mira").busy).toBeUndefined();
    expect(card(sim, "dax", "mira").busyUntil).toBeUndefined();
  });

  it("clears by itself when the meeting ends on the host's clock", () => {
    const clock = { now: NOW };
    const sim = realm(clock);
    busy(sim, "mira", NOW + 30 * MIN);
    clock.now = NOW + 29 * MIN;
    sim.tick(0.1);
    expect(entity(sim, "mira").busy).toBe(NOW + 30 * MIN);
    clock.now = NOW + 30 * MIN;
    expect(card(sim, "dax", "mira").busyUntil).toBeUndefined();
    sim.tick(0.1);
    expect(sim.players.get("mira")!.busyUntil).toBe(0);
    expect(entity(sim, "mira").busy).toBeUndefined();
  });

  it("treats a time already past as free, and refuses one more than a day ahead", () => {
    const sim = realm();
    busy(sim, "mira", NOW + 30 * MIN);
    busy(sim, "mira", NOW - MIN);
    expect(entity(sim, "mira").busy).toBeUndefined();
    busy(sim, "mira", NOW + 30 * MIN);
    busy(sim, "mira", NOW + CONFIG.busyMaxMs + MIN);
    expect(entity(sim, "mira").busy).toBe(NOW + 30 * MIN);
    busy(sim, "mira", NOW + CONFIG.busyMaxMs);
    expect(entity(sim, "mira").busy).toBe(NOW + CONFIG.busyMaxMs);
  });

  it("goes along to another Area", () => {
    const sim = realm();
    busy(sim, "mira", NOW + 30 * MIN);
    sim.act("mira", { type: "travel", to: { kind: "tavern", id: "home" } });
    expect(sim.players.get("mira")!.areaId).toBe("tavern:gh-1");
    expect(entity(sim, "mira").busy).toBe(NOW + 30 * MIN);
  });

  it("is gone when the Player leaves and comes back", () => {
    const sim = realm();
    busy(sim, "mira", NOW + 30 * MIN);
    sim.leave("mira");
    expect(card(sim, "dax", "mira")).toBeNull();
    sim.join({ id: "mira", name: "Mira", guild: "web", isGuest: false, xp: 0 });
    expect(sim.players.get("mira")!.busyUntil).toBe(0);
    expect(entity(sim, "mira").busy).toBeUndefined();
    expect(card(sim, "dax", "mira").busyUntil).toBeUndefined();
  });

  it("stays as sent on a host without a clock, until cleared", () => {
    const sim = realm(null);
    busy(sim, "mira", BUSY_UNTIL_MIN);
    for (let k = 0; k < 20; k++) sim.tick(0.1);
    expect(card(sim, "dax", "mira").busyUntil).toBe(BUSY_UNTIL_MIN);
    busy(sim, "mira", null);
    expect(card(sim, "dax", "mira").busyUntil).toBeUndefined();
  });
});

describe("busy sharing in the Demo_Realm", () => {
  /** 10:05 UTC: Theo's meeting runs from 10:00 to 10:15. */
  const IN_MEETING = Date.UTC(2026, 11, 1, 10, 5);

  it("gives Theo a meeting for the first 15 minutes of every half hour", () => {
    expect(demoBusyUntil("theo", IN_MEETING)).toBe(Date.UTC(2026, 11, 1, 10, 15));
    expect(demoBusyUntil("theo", Date.UTC(2026, 11, 1, 10, 0))).toBe(Date.UTC(2026, 11, 1, 10, 15));
    expect(demoBusyUntil("theo", Date.UTC(2026, 11, 1, 10, 15))).toBeNull();
    expect(demoBusyUntil("theo", Date.UTC(2026, 11, 1, 10, 44))).toBe(Date.UTC(2026, 11, 1, 10, 45));
    expect(demoBusyUntil("mira", IN_MEETING)).toBeNull();
    expect(demoBusyUntil("theo", Number.NaN)).toBeNull();
  });

  it("shows Guests Theo's marker and card while his meeting runs, and lets a Guest share too", () => {
    const clock = { now: IN_MEETING };
    const sim = new RealmSim({ rng: () => 0.5, clock: () => clock.now });
    sim.join({ id: "g1", name: "Guest One", guild: "frontend", isGuest: true });
    sim.join({ id: "g2", name: "Guest Two", guild: "frontend", isGuest: true });
    sim.tick(0.1);
    const theo = () => sim.entitiesOf("hall:frontend").get("theo") as CharacterEntity;
    expect(theo().busy).toBe(Date.UTC(2026, 11, 1, 10, 15));
    expect(card(sim, "g1", "theo").busyUntil).toBe(Date.UTC(2026, 11, 1, 10, 15));
    expect(card(sim, "g1", "mira").busyUntil).toBeUndefined();
    busy(sim, "g1", IN_MEETING + 20 * MIN);
    expect(card(sim, "g2", "g1").busyUntil).toBe(IN_MEETING + 20 * MIN);
    clock.now = Date.UTC(2026, 11, 1, 10, 16);
    sim.tick(1.1);
    expect(theo().busy).toBeUndefined();
    expect(card(sim, "g1", "theo").busyUntil).toBeUndefined();
  });

  it("has no cast meetings without the host's clock", () => {
    const sim = new RealmSim({ rng: () => 0.5 });
    sim.join({ id: "g1", name: "Guest One", guild: "frontend", isGuest: true });
    sim.tick(1.1);
    expect((sim.entitiesOf("hall:frontend").get("theo") as CharacterEntity).busy).toBeUndefined();
    expect(card(sim, "g1", "theo").busyUntil).toBeUndefined();
  });
});

describe("the Guild_Hall's wall calendar", () => {
  it("hangs on the back wall between the trophy wall and the window, overlapping no other decoration", () => {
    for (const n of [0, 1, 2, 3, 6]) {
      const hall = generateHallLayout({ guildId: "web", guildName: "Web", color: "#4aa0ff", crypts: Array.from({ length: n }, (_, k) => ({ repo: `repo-${k}`, color: "#4aa0ff" })) });
      const decor = hall.backWalls.find((w) => w.side === "j0")!.decor;
      const cal = decor.filter((d) => d.kind === "calendar");
      expect(cal, `${n} Crypts`).toHaveLength(1);
      const c = cal[0]!;
      const trophies = decor.find((d) => d.kind === "trophies")!;
      const pane = decor.find((d) => d.kind === "window")!;
      expect(c.at).toBeGreaterThanOrEqual(trophies.at + trophies.width);
      expect(c.at + c.width).toBeLessThanOrEqual(pane.at);
      for (const d of decor) {
        if (d === c || d.kind === "garland") continue;
        const apart = c.at + c.width <= d.at || d.at + d.width <= c.at || c.z1 <= d.z0 || d.z1 <= c.z0;
        expect(apart, `${n} Crypts: calendar overlaps ${d.kind}`).toBe(true);
      }
      // Below the garland's pennants.
      expect(c.z1).toBeLessThanOrEqual(decor.find((d) => d.kind === "garland")!.z0);
    }
  });
});
