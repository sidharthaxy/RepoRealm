import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { canEnter, canSeeGuild, type AccessFacts, type AccessTarget, type FoyerSetting } from "../src/access.ts";

/**
 * Property 9: Access follows GitHub, exactly.
 * Validates: Requirements 2.2–2.7, 13.5, 24.1
 */

const GUILD_IDS = ["frontend", "backend", "infra", "design", "secret-team"];
const REPOS = ["web", "api", "infra", "shared-lib", "private-ops"];
/** Manual Alliances (War_Rooms, Requirement 31). */
const WAR_ROOMS = ["pumpkin-spice", "night-shift", "launch"];

const subset = <T>(xs: T[]) => fc.subarray(xs).map((s) => new Set(s) as ReadonlySet<T>);
const foyer = fc.dictionary(fc.constantFrom(...GUILD_IDS), fc.constantFrom<FoyerSetting>("open", "knock", "hidden"));

const facts: fc.Arbitrary<AccessFacts> = fc.record({
  isGuest: fc.boolean(),
  realmIsDemo: fc.boolean(),
  realmMember: fc.boolean(),
  guildsOf: subset(GUILD_IDS),
  readableRepos: subset(REPOS),
  foyer,
  admittedByKnock: subset(GUILD_IDS),
  warRooms: subset(WAR_ROOMS),
});

const target: fc.Arbitrary<AccessTarget> = fc.oneof(
  fc.record({ kind: fc.constant("tavern" as const), id: fc.constant("realm") }),
  fc.record({ kind: fc.constant("crypt" as const), id: fc.constantFrom(...REPOS) }),
  fc.record({ kind: fc.constant("forest" as const), id: fc.constantFrom(...GUILD_IDS) }),
  fc.record({ kind: fc.constant("warroom" as const), id: fc.constantFrom(...WAR_ROOMS, "unknown") }),
  fc.record({ kind: fc.constant("hall" as const), id: fc.constantFrom(...GUILD_IDS), foyer: fc.boolean() }),
);

/** The rule table from the requirements, written independently of `access.ts`. */
function oracle(f: AccessFacts, t: AccessTarget): boolean {
  if (f.isGuest && !f.realmIsDemo) return false;
  if (!f.realmMember) return false;
  if (t.kind === "tavern") return true;
  if (t.kind === "crypt") return f.readableRepos.has(t.id);
  if (t.kind === "forest") return f.guildsOf.has(t.id);
  if (t.kind === "warroom") return !!f.warRooms?.has(t.id);
  if (f.guildsOf.has(t.id)) return true;
  if (!t.foyer) return false;
  const s = f.foyer[t.id] ?? "hidden";
  return s === "open" || (s === "knock" && f.admittedByKnock.has(t.id));
}

describe("Property 9: access", () => {
  it("canEnter matches the rule table for every organization and Area", () => {
    fc.assert(fc.property(facts, target, (f, t) => {
        expect(canEnter(f, t)).toBe(oracle(f, t));
      }), { numRuns: 2000 });
  });

  it("no Alliance, knock, Foyer setting, or Guild membership ever opens a Crypt", () => {
    fc.assert(
      fc.property(facts, fc.constantFrom(...REPOS), foyer, subset(GUILD_IDS), subset(GUILD_IDS), subset(WAR_ROOMS), (f, repo, otherFoyer, knocks, guilds, wars) => {
        const crypt: AccessTarget = { kind: "crypt", id: repo };
        // Changing everything except GitHub read access (as an Alliance or a knock would) changes nothing.
        const g: AccessFacts = { ...f, foyer: otherFoyer, admittedByKnock: knocks, guildsOf: guilds, warRooms: wars };
        expect(canEnter(g, crypt)).toBe(canEnter(f, crypt));
        if (!f.readableRepos.has(repo)) expect(canEnter(g, crypt)).toBe(false);
      }),
      { numRuns: 1000 },
    );
  });

  it("Guests never enter any Area outside the Demo_Realm", () => {
    fc.assert(
      fc.property(facts, target, (f, t) => {
        expect(canEnter({ ...f, isGuest: true, realmIsDemo: false }, t)).toBe(false);
      }),
      { numRuns: 1000 },
    );
  });

  it("a Foyer never admits past the velvet rope: visiting a Hall needs foyer: true unless you're a member", () => {
    fc.assert(
      fc.property(facts, fc.constantFrom(...GUILD_IDS), (f, id) => {
        if (!f.guildsOf.has(id)) expect(canEnter(f, { kind: "hall", id })).toBe(false);
      }),
      { numRuns: 1000 },
    );
  });

  it("hidden Guilds stay out of the Waystone Directory for non-members", () => {
    fc.assert(
      fc.property(facts, fc.constantFrom(...GUILD_IDS), (f, id) => {
        const shown = canSeeGuild(f, id);
        if (f.guildsOf.has(id)) expect(shown).toBe(true);
        else expect(shown).toBe(f.realmMember && (f.foyer[id] ?? "hidden") !== "hidden");
      }),
      { numRuns: 1000 },
    );
  });
});
