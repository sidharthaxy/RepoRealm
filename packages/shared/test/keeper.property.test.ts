import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { canEnter, type AccessTarget } from "../src/access.ts";
import { toWire } from "../src/entities.ts";
import type { KeeperInfo } from "../src/protocol.ts";
import { RealmSim } from "../src/sim/realm.ts";
import type { WorldDef, WorldGuild } from "../src/sim/world.ts";

/**
 * Property 21: Keepers and admin settings never change access.
 * Validates: Requirements 50.2, 50.5
 */

const NOW = 1_800_000_000_000;
const REPOS = ["altar-repo", "hush-repo", "umbra-repo"];
const FILE: Record<string, string> = { "altar-repo": "altarfile.ts", "hush-repo": "hushfile.ts", "umbra-repo": "umbrafile.ts" };
const GUILDS = ["web", "ops"];
const IDS = ["a", "k"];

const who = (id: string): KeeperInfo => ({ id, name: `Name-${id}`, cls: "ghost-hunter", appearance: { cls: "ghost-hunter", seed: id } });
const keepers = fc.record(Object.fromEntries(REPOS.map((r) => [r, fc.option(fc.constantFrom(...IDS, "elsewhere"))])) as Record<string, fc.Arbitrary<string | null>>);
const settings = fc.record({ openLabels: fc.subarray(["help wanted", "bug"]), slack: fc.constantFrom("", "https://x.slack.com/"), leaderboard: fc.boolean(), color: fc.constantFrom("#111111", "#eeeeee") });
const person = fc.record({ guilds: fc.subarray(GUILDS, { minLength: 1 }), readable: fc.subarray(REPOS), lead: fc.boolean(), admin: fc.boolean() });

const world = (ks: Record<string, string | null>, set: Partial<WorldGuild>): WorldDef => ({
  realmId: "gh-1",
  name: "R",
  isDemo: false,
  guilds: GUILDS.map((id) => ({ id, name: id.toUpperCase(), color: "#4aa0ff", emblem: 1, foyer: "open" as const, repos: REPOS, motto: "", trophies: [], slack: "", ...set })),
  repos: Object.fromEntries(REPOS.map((r) => [r, { name: r, fullName: `org/${r}`, color: "#4aa0ff", files: [{ path: `src/${FILE[r]}`, bytes: 4000, lastModified: NOW }], at: NOW, ...(ks[r] ? { keeper: who(ks[r]) } : {}) }])),
  people: [],
});
const TARGETS: AccessTarget[] = [{ kind: "tavern", id: "gh-1" }, ...REPOS.map((id): AccessTarget => ({ kind: "crypt", id })), ...GUILDS.flatMap((id): AccessTarget[] => [{ kind: "hall", id }, { kind: "hall", id, foyer: true }, { kind: "forest", id }])];

function sim(w: WorldDef, people: { guilds: string[]; readable: string[]; lead: boolean; admin: boolean }[]): RealmSim {
  const s = new RealmSim({ world: w, allowDebug: true });
  people.forEach((p, k) => s.join({ id: IDS[k]!, name: `Name-${IDS[k]}`, guild: p.guilds[0]!, guilds: p.guilds, readable: p.readable, isGuest: false, guildmasterOf: p.lead ? p.guilds : [], admin: p.admin }));
  for (const r of REPOS) {
    s.setRepoGhosts(r, [{ testId: `${r}-test`, testFile: `src/${FILE[r]}`, message: `${r}-message` }]);
    s.setRepoIssues(r, [{ number: 1, title: `${r}-issue`, state: "open", labels: ["help wanted", "bug"], roomHint: "", url: "", updatedAt: NOW, version: "" }]);
    s.setRepoCreatures(r, { horsemen: [{ pr: 1, title: `${r}-pr`, url: "" }], mummies: [], banshee: true });
  }
  return s;
}

describe("Property 21: Keepers", () => {
  it("and Guild settings never change what anyone can enter", () => {
    fc.assert(
      fc.property(keepers, settings, fc.tuple(person, person), (ks, set, people) => {
        const plain = sim(world({}, {}), people);
        const kept = sim(world(ks, set), people);
        for (const id of IDS) for (const t of TARGETS) expect(canEnter(kept.facts(kept.players.get(id)!), t)).toBe(canEnter(plain.facts(plain.players.get(id)!), t));
        // Changing Keepers later changes nothing either.
        plain.setWorld(world(ks, set));
        for (const id of IDS) for (const t of TARGETS) expect(canEnter(plain.facts(plain.players.get(id)!), t)).toBe(canEnter(kept.facts(kept.players.get(id)!), t));
      }),
      { numRuns: 100 },
    );
  });

  it("is shown only while they can read it, and an unreadable repository shows nothing else", () => {
    fc.assert(
      fc.property(keepers, fc.tuple(person, person), fc.constantFrom("hall", "forest", "tavern"), (ks, people, at) => {
        const s = sim(world(ks, {}), people);
        const a = people[0]!;
        const k = people[1]!;
        for (const r of REPOS) {
          const keeper = s.keeperOf(r);
          if (keeper && IDS.includes(keeper.id)) expect((keeper.id === "a" ? a : k).readable).toContain(r);
        }
        if (at !== "hall") s.act("a", { type: "travel", to: { kind: at as "forest" | "tavern", id: "home" } });
        const p = s.players.get("a")!;
        const seen = JSON.stringify([
          s.snapshot("a", 1, toWire),
          s.layoutFor(s.facts(p), p.areaId),
          s.request("a", { kind: "map" }),
          s.request("a", { kind: "board" }),
          s.request("a", { kind: "spots" }),
          s.request("a", { kind: "directory" }),
          s.request("a", { kind: "card", id: "k" }),
          s.drain().filter((m) => m.to === "player" && m.id === "a"),
        ]);
        for (const r of REPOS) if (!a.readable.includes(r)) for (const secret of [r, FILE[r]!]) expect(seen.includes(secret), `${secret} in ${at}`).toBe(false);
      }),
      { numRuns: 150 },
    );
  });
});
