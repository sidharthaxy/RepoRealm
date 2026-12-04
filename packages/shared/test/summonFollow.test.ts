import { describe, expect, it } from "vitest";
import type { GhostRec } from "../src/domain/ghosts.ts";
import type { FamiliarEntity, GhostEntity } from "../src/entities.ts";
import { FAMILIAR_RESUME_TILES, FAMILIAR_WAIT_TILES } from "../src/sim/familiar.ts";
import { RealmSim } from "../src/sim/realm.ts";
import { roomAt, summonOrder } from "../src/sim/summonPick.ts";
import type { WorldDef } from "../src/sim/world.ts";

/** A summon aims at the Ghost nearest you, and the Familiar never walks off without you. */

const NOW = 1_800_000_000_000;
const REPO = "spellbook";
const FILES = ["src/spells/fire.ts", "src/spells/fire.test.ts", "src/lib/ward.ts", "src/lib/ward.test.ts", "docs/guide.md", "README.md"].map((path) => ({ path, bytes: 4000, lastModified: NOW - 86_400_000 }));

const world = (isDemo: boolean): WorldDef => ({
  realmId: isDemo ? "demo" : "gh-1",
  name: "Crypt Keepers",
  isDemo,
  guilds: [{ id: "web", name: "Web", color: "#4aa0ff", emblem: 1, foyer: "open", repos: [REPO], motto: "", trophies: [], slack: "" }],
  repos: { [REPO]: { name: REPO, fullName: `crypt-keepers/${REPO}`, color: "#4aa0ff", files: FILES, at: NOW } },
  people: [],
});

const FIRE: GhostRec = { testId: "src/spells/fire.test.ts > fire > burns", testFile: "src/spells/fire.test.ts", message: "boom" };
const WARD: GhostRec = { testId: "src/lib/ward.test.ts > ward > holds", testFile: "src/lib/ward.test.ts", message: "boom" };

function sim(isDemo: boolean): RealmSim {
  const s = new RealmSim({ world: world(isDemo), allowDebug: true, rng: () => 0.5 });
  s.join({ id: "p1", name: "Ada", guild: "web", isGuest: false, xp: 0 });
  s.act("p1", { type: "debug:travel", areaId: `crypt:${REPO}` });
  s.setRepoGhosts(REPO, [FIRE, WARD]);
  s.tick(0.1);
  s.drain();
  return s;
}

const ents = (s: RealmSim) => [...s.entitiesOf(`crypt:${REPO}`).values()];
const ghosts = (s: RealmSim) => ents(s).filter((e): e is GhostEntity => e.kind === "ghost");
const familiar = (s: RealmSim) => ents(s).find((e): e is FamiliarEntity => e.kind === "familiar");
const me = (s: RealmSim) => s.entitiesOf(`crypt:${REPO}`).get("p1")!;
/** Put the Player at a spot (a test shortcut for walking there). */
const standAt = (s: RealmSim, x: number, y: number) => Object.assign(me(s), { x, y });

describe("which enemy a summon aims at", () => {
  const rooms = [
    { id: "a", i: 0, j: 0, w: 5, d: 5 },
    { id: "b", i: 10, j: 0, w: 5, d: 5 },
  ];

  it("knows the Room a point is in", () => {
    expect(roomAt(rooms, { x: 2, y: 2 })).toBe("a");
    expect(roomAt(rooms, { x: 12, y: 1 })).toBe("b");
    expect(roomAt(rooms, { x: 7, y: 2 })).toBeNull();
  });

  it("puts your own Room first, then the nearest, and keeps ties in order", () => {
    const list = [
      { id: "far-b", x: 14, y: 4, room: "b" },
      { id: "near-b", x: 5.5, y: 2, room: "b" },
      { id: "in-a", x: 0.5, y: 4.5, room: "a" },
    ];
    expect(summonOrder(list, { x: 4, y: 2 }, "a").map((x) => x.id)).toEqual(["in-a", "near-b", "far-b"]);
    expect(summonOrder(list, { x: 7, y: 2 }, null).map((x) => x.id)).toEqual(["near-b", "in-a", "far-b"]);
    const tie = [
      { id: "1", x: 1, y: 0 },
      { id: "2", x: -1, y: 0 },
    ];
    expect(summonOrder(tie, { x: 0, y: 0 }, null).map((x) => x.id)).toEqual(["1", "2"]);
  });
});

describe("summoning Kiro", () => {
  it("real Kiro goes for the Ghost next to you, and heads to its Room", () => {
    for (const near of [FIRE, WARD]) {
      const s = sim(false);
      s.familiarConnect("p1", REPO);
      s.tick(0.1);
      const g = ghosts(s).find((x) => x.testId === near.testId)!;
      standAt(s, g.x + 0.6, g.y);
      s.drain();
      s.act("p1", { type: "summon" });
      const sent = s.drain().find((o) => o.to === "host" && o.event.kind === "summon");
      expect(sent && sent.to === "host" && sent.event.kind === "summon" && sent.event.target.kind === "ghost" ? sent.event.target.testId : null).toBe(near.testId);
      expect(familiar(s)?.room).toBe(g.room);
    }
  });

  it("the demo Familiar takes the nearest Ghost, not the Crypt's first", () => {
    for (const near of [FIRE, WARD]) {
      const s = sim(true);
      const g = ghosts(s).find((x) => x.testId === near.testId)!;
      standAt(s, g.x + 0.6, g.y);
      s.act("p1", { type: "summon" });
      s.tick(0.05);
      // It sets off for the Room of the Ghost beside you.
      expect(familiar(s)?.room).toBe(g.room);
      expect(familiar(s)?.action).toBe("walk");
    }
  });

  it("waits with a \"This way!\" when you fall behind, and walks on when you catch up", () => {
    const s = sim(true);
    const far = ghosts(s).find((x) => x.testId === WARD.testId)!;
    const fam0 = familiar(s)!;
    // Summon onto the far Ghost by name, from where the Familiar stands.
    standAt(s, fam0.x + 0.9, fam0.y - 0.7);
    s.act("p1", { type: "summon", ghostId: far.id });
    s.drain();
    // Let it set off, then leave the Player behind.
    s.tick(0.3);
    const start = { x: familiar(s)!.x, y: familiar(s)!.y };
    standAt(s, start.x + FAMILIAR_WAIT_TILES + 3, start.y + FAMILIAR_WAIT_TILES + 3);
    s.tick(0.1);
    const said = JSON.stringify(s.drain());
    expect(said).toContain("This way!");
    const waitingAt = { x: familiar(s)!.x, y: familiar(s)!.y };
    for (let i = 0; i < 20; i++) s.tick(0.1);
    expect(familiar(s)!.x).toBeCloseTo(waitingAt.x, 5);
    expect(familiar(s)!.y).toBeCloseTo(waitingAt.y, 5);
    expect(familiar(s)!.action).toBe("walk");
    // Catch up: it walks on.
    standAt(s, waitingAt.x + FAMILIAR_RESUME_TILES / 2, waitingAt.y);
    for (let i = 0; i < 5; i++) s.tick(0.1);
    expect(Math.hypot(familiar(s)!.x - waitingAt.x, familiar(s)!.y - waitingAt.y)).toBeGreaterThan(0.5);
  });
});
