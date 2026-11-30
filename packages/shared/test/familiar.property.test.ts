import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { GhostRec } from "../src/domain/ghosts.ts";
import type { IssueRec } from "../src/domain/gremlins.ts";
import type { PrRec } from "../src/domain/lich.ts";
import type { BridgeAction } from "../src/protocol.ts";
import { RealmSim } from "../src/sim/realm.ts";
import type { WorldDef } from "../src/sim/world.ts";

/**
 * Property 6: Familiars and MCP calls never change enemies. Any interleaving of Familiar_Bridge
 * events, MCP dispatches and reports, summons, and permission decisions with real enemy
 * commands leaves every Ghost, Gremlin, Merge_Lich, and Spike_Trap exactly as the enemy
 * commands alone would (Requirements 15.9, 16.4; architecture rule 8).
 */

const NOW = 1_800_000_000_000;
const REPO = "spellbook";
const FILES = ["src/spells/fire.ts", "src/spells/fire.test.ts", "src/lib/ward.ts", "src/lib/ward.test.ts", "README.md"].map((path) => ({ path, bytes: 4000, lastModified: NOW - 86_400_000 }));

function world(): WorldDef {
  return {
    realmId: "gh-1",
    name: "Crypt Keepers",
    isDemo: false,
    guilds: [{ id: "web", name: "Web", color: "#4aa0ff", emblem: 1, foyer: "open", repos: [REPO], motto: "", trophies: [], slack: "" }],
    repos: { [REPO]: { name: REPO, fullName: `crypt-keepers/${REPO}`, color: "#4aa0ff", files: FILES, at: NOW } },
    people: [],
  };
}

type EnemyCmd =
  | { t: "ghosts"; recs: GhostRec[] }
  | { t: "issues"; recs: IssueRec[] }
  | { t: "liches"; recs: PrRec[] }
  | { t: "spikes"; files: { filePath: string; errorCount: number }[] };

type FamCmd =
  | { t: "connect" }
  | { t: "disconnect" }
  | { t: "action"; a: BridgeAction }
  | { t: "busy"; busy: boolean }
  | { t: "permission"; requestId: string }
  | { t: "permission-done" }
  | { t: "dispatch"; room: string }
  | { t: "report"; message: string }
  | { t: "summon"; pick: number }
  | { t: "decision"; allow: boolean; stale: boolean };

type Step = { e: EnemyCmd } | { f: FamCmd } | { tick: number };

const ghostRec = fc.record({
  testId: fc.constantFrom("fire > burns", "fire > spreads", "ward > holds"),
  testFile: fc.constantFrom("src/spells/fire.test.ts", "src/lib/ward.test.ts"),
  message: fc.constantFrom("expected 1 to be 2", "timeout"),
  claimantId: fc.option(fc.constant("p1"), { nil: undefined }),
});
const issueRec: fc.Arbitrary<IssueRec> = fc.record({
  number: fc.integer({ min: 1, max: 4 }),
  title: fc.constantFrom("Lantern flickers", "Fog too thick"),
  state: fc.constant<"open">("open"),
  labels: fc.subarray(["bug", "good first issue"]),
  roomHint: fc.constantFrom("", "src/lib", "src/spells"),
  url: fc.constant("https://github.com/crypt-keepers/spellbook/issues/1"),
  updatedAt: fc.constant(NOW),
  version: fc.constant("v"),
});
const prRec: fc.Arbitrary<PrRec> = fc.record({
  number: fc.integer({ min: 1, max: 3 }),
  title: fc.constant("Add frost"),
  state: fc.constant<"open">("open"),
  toDefault: fc.constant(true),
  headSha: fc.constant("abc1234"),
  url: fc.constant(""),
  updatedAt: fc.constant(NOW),
  version: fc.constant("v"),
  failing: fc.subarray(["fire > burns", "ward > holds"]),
  hp: fc.integer({ min: 0, max: 3 }),
  maxHp: fc.constant(3),
  status: fc.constant("active" as PrRec["status"]),
});

const uniq = <T, K>(xs: T[], key: (x: T) => K) => [...new Map(xs.map((x) => [key(x), x])).values()];

const enemyCmd: fc.Arbitrary<EnemyCmd> = fc.oneof(
  fc.array(ghostRec, { maxLength: 3 }).map((recs) => ({ t: "ghosts" as const, recs: uniq(recs, (r) => r.testId) })),
  fc.array(issueRec, { maxLength: 3 }).map((recs) => ({ t: "issues" as const, recs: uniq(recs, (r) => r.number) })),
  fc.array(prRec, { maxLength: 2 }).map((recs) => ({ t: "liches" as const, recs: uniq(recs, (r) => r.number) })),
  fc.array(fc.record({ filePath: fc.constantFrom("src/spells/fire.ts", "src/lib/ward.ts"), errorCount: fc.integer({ min: 0, max: 3 }) }), { maxLength: 2 }).map((files) => ({ t: "spikes" as const, files: uniq(files, (f) => f.filePath) })),
);

const famCmd: fc.Arbitrary<FamCmd> = fc.oneof(
  fc.constant({ t: "connect" as const }),
  fc.constant({ t: "disconnect" as const }),
  fc
    .record({
      kind: fc.constantFrom<BridgeAction["kind"]>("plan", "study", "attack", "cast", "channel", "speak", "success", "fizzle"),
      path: fc.option(fc.constantFrom("src/spells/fire.ts", "src/lib/ward.test.ts", "nope/x.ts"), { nil: undefined }),
      title: fc.constantFrom("Reading fire.ts", "Running tests", "Editing ward"),
      status: fc.constantFrom<BridgeAction["status"]>("pending", "in_progress", "completed", "failed"),
    })
    .map((a) => ({ t: "action" as const, a })),
  fc.boolean().map((busy) => ({ t: "busy" as const, busy })),
  fc.constantFrom("r1", "r2").map((requestId) => ({ t: "permission" as const, requestId })),
  fc.constant({ t: "permission-done" as const }),
  fc.constantFrom("", "src", "src/spells", "src/lib", "missing").map((room) => ({ t: "dispatch" as const, room })),
  fc.constantFrom("Fixing the fire ghost", "Blocked on a flaky test").map((message) => ({ t: "report" as const, message })),
  fc.nat(5).map((pick) => ({ t: "summon" as const, pick })),
  fc.record({ allow: fc.boolean(), stale: fc.boolean() }).map((d) => ({ t: "decision" as const, ...d })),
);

const step: fc.Arbitrary<Step> = fc.oneof({ weight: 2, arbitrary: enemyCmd.map((e) => ({ e })) }, { weight: 3, arbitrary: famCmd.map((f) => ({ f })) }, { weight: 1, arbitrary: fc.integer({ min: 1, max: 20 }).map((n) => ({ tick: n / 10 })) });

function newSim(): RealmSim {
  const sim = new RealmSim({ world: world(), allowDebug: true, rng: () => 0.5 });
  sim.join({ id: "p1", name: "Ada", guild: "web", isGuest: false, xp: 0 });
  sim.act("p1", { type: "debug:travel", areaId: `crypt:${REPO}` });
  sim.drain();
  return sim;
}

function applyEnemy(sim: RealmSim, e: EnemyCmd): void {
  if (e.t === "ghosts") sim.setRepoGhosts(REPO, e.recs);
  else if (e.t === "issues") sim.setRepoIssues(REPO, e.recs);
  else if (e.t === "liches") sim.setRepoLiches(REPO, e.recs);
  else sim.setRepoSpikes(REPO, e.files);
}

let lastPermission = "r1";
function applyFamiliar(sim: RealmSim, f: FamCmd): void {
  switch (f.t) {
    case "connect":
      return sim.familiarConnect("p1", REPO);
    case "disconnect":
      return sim.familiarDisconnect("p1");
    case "action":
      return sim.familiarAction("p1", f.a);
    case "busy":
      return sim.familiarBusy("p1", f.busy);
    case "permission":
      lastPermission = f.requestId;
      return sim.familiarPermission("p1", { requestId: f.requestId, title: "Run the tests", kind: "execute" });
    case "permission-done":
      return sim.familiarPermission("p1", null);
    case "dispatch":
      sim.familiarDispatch("p1", f.room);
      return;
    case "report":
      sim.familiarReport("p1", f.message, "working");
      return;
    case "summon": {
      const ids = [...sim.entitiesOf(`crypt:${REPO}`).values()].filter((e) => ENEMY.has(e.kind)).map((e) => e.id);
      return sim.act("p1", { type: "summon", ghostId: f.pick < ids.length ? ids[f.pick] : undefined });
    }
    case "decision":
      return sim.act("p1", { type: "decision", requestId: f.stale ? "stale" : lastPermission, allow: f.allow });
  }
}

const ENEMY = new Set(["ghost", "gremlin", "lich", "spike"]);

/** Everything that makes up enemy state: the sim's records and the enemy entities in the Crypt. */
function enemies(sim: RealmSim): string {
  const area = [...sim.entitiesOf(`crypt:${REPO}`).values()].filter((e) => ENEMY.has(e.kind)).sort((a, b) => a.id.localeCompare(b.id));
  const spikes = [...(sim.spikes.get(REPO) ?? new Map())].sort();
  return JSON.stringify({
    ghosts: [...sim.ghosts.entries()].sort(),
    issues: [...sim.issues.entries()].sort(),
    liches: [...sim.liches.entries()].sort(),
    spikes,
    area,
    vault: sim.vaultOpenIn(`crypt:${REPO}`),
    xp: sim.players.get("p1")?.xp,
  });
}

describe("Property 6: Familiars and MCP calls never change enemies", () => {
  it("enemy state with Familiar events interleaved equals enemy state from the enemy commands alone", () => {
    fc.assert(
      fc.property(fc.array(step, { minLength: 1, maxLength: 40 }), (steps) => {
        const withFam = newSim();
        const alone = newSim();
        lastPermission = "r1";
        for (const s of steps) {
          if ("e" in s) {
            applyEnemy(withFam, s.e);
            applyEnemy(alone, s.e);
          } else if ("tick" in s) {
            withFam.tick(s.tick);
            alone.tick(s.tick);
          } else applyFamiliar(withFam, s.f);
          // Host events (summon, decision) go to the bridge, never to an enemy reducer.
          for (const o of withFam.drain()) if (o.to === "host") expect(["summon", "decision"]).toContain(o.event.kind);
          alone.drain();
          expect(enemies(withFam)).toBe(enemies(alone));
        }
      }),
      { numRuns: 150 },
    );
  });

  it("a summon reaches the host only when the Familiar is connected, idle, and in its Crypt", () => {
    const sim = newSim();
    const ghost: GhostRec = { testId: "fire > burns", testFile: "src/spells/fire.test.ts", message: "boom" };
    sim.setRepoGhosts(REPO, [ghost]);
    sim.drain();
    const summons = () => sim.drain().filter((o) => o.to === "host" && o.event.kind === "summon").length;
    expect(sim.players.get("p1")?.areaId).toBe(`crypt:${REPO}`);
    sim.act("p1", { type: "summon" });
    expect(summons()).toBe(0); // absent
    sim.familiarConnect("p1", REPO);
    sim.tick(0.1);
    expect([...sim.entitiesOf(`crypt:${REPO}`).values()].some((e) => e.kind === "familiar")).toBe(true);
    expect([...sim.entitiesOf(`crypt:${REPO}`).values()].some((e) => e.kind === "ghost")).toBe(true);
    sim.act("p1", { type: "summon" });
    expect(summons()).toBe(1);
    sim.act("p1", { type: "summon" });
    expect(summons()).toBe(0); // busy
    sim.familiarBusy("p1", false);
    sim.familiarDisconnect("p1");
    sim.act("p1", { type: "summon" });
    expect(summons()).toBe(0); // lost
  });
});
