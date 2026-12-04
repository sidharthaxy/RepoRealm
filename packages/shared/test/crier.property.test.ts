import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CONFIG } from "../src/config.ts";
import { CRIER_KINDS, type CrierEvent, type CrierKind, digest } from "../src/domain/crier.ts";
import { NO_CREATURES } from "../src/domain/creatures.ts";
import { RealmSim } from "../src/sim/realm.ts";
import type { WorldDef, WorldGuild } from "../src/sim/world.ts";

/**
 * Property 20: The Town Crier carries no personal data.
 * Validates: Requirements 46.1, 46.2
 */

const NOW = 1_800_000_000_000;
const REPOS = ["altar", "hush", "infra"];
const PEOPLE = ["zara-person", "quill-person", "moss-person"];
const FIELD: Record<CrierKind, string> = { "ghost-risen": "ghostsRisen", "ghost-banished": "ghostsBanished", "gremlin-opened": "gremlinsOpened", "gremlin-closed": "gremlinsClosed", "lich-summoned": "lichesSummoned", "lich-defeated": "lichesDefeated" };

const event: fc.Arbitrary<CrierEvent> = fc.record({ repo: fc.constantFrom(...REPOS), kind: fc.constantFrom(...CRIER_KINDS), at: fc.integer({ min: -60, max: 2 }).map((h) => NOW + h * 1_800_000) });
const inWindow = (e: CrierEvent) => NOW - e.at >= 0 && NOW - e.at < CONFIG.crierWindowMs;

const guild = (id: string, over: Partial<WorldGuild> = {}): WorldGuild => ({ id, name: id.toUpperCase(), color: "#fff", emblem: 1, foyer: "open", repos: [], motto: "", trophies: [], slack: "", ...over });
const repo = (name: string) => ({ name, fullName: `o/${name}`, color: "#fff", files: [{ path: "a.ts", bytes: 9, lastModified: NOW }], at: NOW });
const world: WorldDef = { realmId: "gh-1", name: "R", isDemo: false, guilds: [guild("web", { repos: ["altar", "hush"] }), guild("ops", { repos: ["infra", "altar"] }), guild("cabal", { secret: true, repos: ["altar"] })], repos: Object.fromEntries(REPOS.map((r) => [r, repo(r)])), people: [] };

describe("Property 20: the Town Crier", () => {
  it("counts exactly the window's events of the given repositories, as numbers only", () => {
    fc.assert(
      fc.property(fc.array(event, { maxLength: 40 }), fc.subarray(REPOS), (events, repos) => {
        const d = digest({ events, repos, creatures: () => NO_CREATURES, now: NOW, windowMs: CONFIG.crierWindowMs }) as unknown as Record<string, number>;
        for (const k of CRIER_KINDS) expect(d[FIELD[k]]).toBe(events.filter((e) => e.kind === k && repos.includes(e.repo) && inWindow(e)).length);
        for (const v of Object.values(d)) expect(Number.isInteger(v) && v >= 0).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it("says the same whoever claimed, fought, or stood there, and names nobody and nothing unreadable", () => {
    const step = fc.record({ repo: fc.constantFrom(...REPOS), id: fc.integer({ min: 1, max: 5 }), risen: fc.boolean(), who: fc.constantFrom(...PEOPLE) });
    fc.assert(
      fc.property(fc.array(step, { maxLength: 20 }), fc.array(event, { maxLength: 10 }), fc.subarray(REPOS), fc.uniqueArray(fc.constantFrom(...PEOPLE)), (steps, stored, readable, online) => {
        const run = (people: string[], rename: (w: string) => string) => {
          const s = new RealmSim({ world, clock: () => NOW });
          s.join({ id: "reader", name: "Reader", guild: "web", isGuest: false, readable });
          for (const p of people) s.join({ id: p, name: `Name-${p}`, guild: "ops", isGuest: false, readable: REPOS });
          s.loadCrier(stored);
          for (const x of steps) {
            const g = { testId: `test-${x.id}`, testFile: "a.test.ts", message: `broke by ${x.who}`, claimantId: rename(x.who) };
            s.setRepoGhosts(x.repo, x.risen ? [g] : [], x.risen ? { risen: [g], banished: [] } : { risen: [], banished: [g] }, rename(x.who));
          }
          return s.request("reader", { kind: "crier" })!;
        };
        const told = run(online, (w) => w);
        const text = JSON.stringify(told);
        for (const p of PEOPLE) expect(text.includes(p)).toBe(false);
        for (const r of REPOS) expect(text.includes(`"${r}"`)).toBe(false);
        expect(text).not.toMatch(/Name-|Reader|test-\d|cabal|CABAL/);
        // Who did it, and who is online, changes nothing.
        expect(run([], () => PEOPLE[0]!)).toEqual(told);
        for (const g of told) {
          const repos = world.guilds.find((w) => w.id === g.guildId)!.repos.filter((r) => readable.includes(r));
          expect(g.digest.ghostsRisen).toBe(steps.filter((x) => x.risen && repos.includes(x.repo)).length + stored.filter((e) => e.kind === "ghost-risen" && repos.includes(e.repo) && inWindow(e)).length);
        }
      }),
      { numRuns: 100 },
    );
  });
});
