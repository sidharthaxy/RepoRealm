import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { canAddCalendarEvent, canEditCalendarEvent, canSeeCalendarEvent, type AccessFacts, type CalendarAccessTarget, type FoyerSetting } from "../src/access.ts";
import { applyIssueEvent, claimIssue, EMPTY_GREMLINS, openIssues, type GremlinState, type IssueEvent } from "../src/domain/gremlins.ts";

/**
 * Task 53.4, pure parts: who sees and changes Almanac events (Requirement 36.3), and issues that
 * keep their assignees and milestone (Requirement 36.4) while Gremlins behave exactly as before
 * (Property 4).
 */

const canon = (v: unknown): string =>
  JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, (x as Record<string, unknown>)[k]])) : x));

const GUILDS = ["web", "api", "night-watch"];
const PLAYERS = ["mira", "tobias", "wren"];
const subset = <T>(xs: T[]) => fc.subarray(xs).map((s) => new Set(s) as ReadonlySet<T>);

const facts: fc.Arbitrary<AccessFacts> = fc.record({
  isGuest: fc.boolean(),
  realmIsDemo: fc.boolean(),
  realmMember: fc.boolean(),
  guildsOf: subset(GUILDS),
  readableRepos: subset(["spellbook-web", "grimoire-api"]),
  foyer: fc.dictionary(fc.constantFrom(...GUILDS), fc.constantFrom<FoyerSetting>("open", "knock", "hidden")),
  admittedByKnock: subset(GUILDS),
});
const target: fc.Arbitrary<CalendarAccessTarget> = fc.record({
  scope: fc.constantFrom<"me" | "guild">("me", "guild"),
  guildId: fc.option(fc.constantFrom(...GUILDS), { nil: undefined }),
  ownerId: fc.constantFrom(...PLAYERS),
});
const viewer = fc.constantFrom(...PLAYERS);

/** The rule table from Requirement 36.3, written independently of access.ts. */
const sees = (f: AccessFacts, me: string, e: CalendarAccessTarget) => !f.isGuest && !f.realmIsDemo && f.realmMember && (e.scope === "me" ? e.ownerId === me : !!e.guildId && f.guildsOf.has(e.guildId));

describe("Almanac access (Requirement 36.3)", () => {
  it("a personal event is its owner's alone, a Guild's event its members'; never for Guests or in the Demo_Realm", () => {
    fc.assert(
      fc.property(facts, viewer, target, (f, me, e) => {
        expect(canSeeCalendarEvent(f, me, e)).toBe(sees(f, me, e));
      }),
      { numRuns: 2000 },
    );
  });

  it("only its creator or a Guildmaster of its Guild changes an event, and only while they can see it", () => {
    fc.assert(
      fc.property(facts, viewer, target, subset(GUILDS), (f, me, e, leads) => {
        const ok = canEditCalendarEvent(f, me, leads, e);
        expect(ok).toBe(sees(f, me, e) && (e.ownerId === me || (e.scope === "guild" && !!e.guildId && leads.has(e.guildId))));
        // Leading another Guild never helps.
        if (e.scope === "guild" && e.ownerId !== me && !(e.guildId && leads.has(e.guildId))) expect(ok).toBe(false);
      }),
      { numRuns: 2000 },
    );
  });

  it("anyone in the Realm adds personal events; only a Guild's members add to its calendar", () => {
    fc.assert(
      fc.property(facts, target, (f, e) => {
        const signedIn = !f.isGuest && !f.realmIsDemo && f.realmMember;
        expect(canAddCalendarEvent(f, e)).toBe(signedIn && (e.scope === "me" || (!!e.guildId && f.guildsOf.has(e.guildId))));
      }),
      { numRuns: 1000 },
    );
  });

  it("no Foyer setting, knock, or repository access opens a Guild's calendar", () => {
    fc.assert(
      fc.property(facts, viewer, target, facts, (f, me, e, other) => {
        const g: AccessFacts = { ...f, foyer: other.foyer, admittedByKnock: other.admittedByKnock, readableRepos: other.readableRepos };
        expect(canSeeCalendarEvent(g, me, e)).toBe(canSeeCalendarEvent(f, me, e));
        expect(canAddCalendarEvent(g, e)).toBe(canAddCalendarEvent(f, e));
      }),
      { numRuns: 1000 },
    );
  });
});

const ISSUE_URL = "https://github.com/o/r/issues/1";
const issueEvent: fc.Arbitrary<IssueEvent> = fc.record(
  {
    number: fc.integer({ min: 1, max: 3 }),
    title: fc.constantFrom("Lantern flickers", "Fog too thick"),
    state: fc.constantFrom<"open" | "closed">("open", "closed"),
    labels: fc.subarray(["bug", "area:src/lib"]),
    body: fc.constantFrom("", "See src/lib/brew.ts"),
    url: fc.constant(ISSUE_URL),
    updatedAt: fc.integer({ min: 0, max: 4 }),
    assignees: fc.subarray(["mira", "wren", "Mira"]),
    milestone: fc.option(fc.record({ title: fc.constantFrom("v1", "v2"), dueOn: fc.option(fc.constantFrom(1_000, 2_000), { nil: null }) }), { nil: null }),
  },
  { requiredKeys: ["number", "title", "state", "labels", "body", "url", "updatedAt"] },
);
const play = (xs: IssueEvent[], from: GremlinState = EMPTY_GREMLINS) => xs.reduce((s, e) => applyIssueEvent(s, e).state, from);
/** The canonical form issues were versioned with before assignees and milestones were kept. */
const versionBefore = (e: IssueEvent) => JSON.stringify([e.state, e.title, [...e.labels].sort(), e.body, e.url, e.closedBy ?? "", e.closedAt ?? 0]);

describe("Issues keep assignees and milestones (Requirement 36.4); Gremlins don't change (Property 4)", () => {
  it("whatever the order and duplication, the same state results, and a Gremlin exists exactly when the latest state is open", () => {
    fc.assert(
      fc.property(fc.array(issueEvent, { minLength: 1, maxLength: 12 }), fc.array(fc.nat(), { maxLength: 5 }), (evs, dupes) => {
        const order = [...evs, ...dupes.map((k) => evs[k % evs.length]!)];
        const a = play(order);
        expect(canon(play([...order].reverse()))).toBe(canon(a));
        for (const n of new Set(evs.map((e) => e.number))) {
          const mine = evs.filter((e) => e.number === n);
          const latest = mine.filter((e) => e.updatedAt === Math.max(...mine.map((x) => x.updatedAt)));
          const open = openIssues(a).some((i) => i.number === n);
          expect(latest.some((e) => (e.state === "open") === open)).toBe(true);
          if (latest.every((e) => e.state === latest[0]!.state)) expect(open).toBe(latest[0]!.state === "open");
        }
      }),
      { numRuns: 300 },
    );
  });

  it("an issue without assignees or a milestone keeps the record and version it always had", () => {
    fc.assert(
      fc.property(issueEvent, (e) => {
        const { assignees: _a, milestone: _m, ...plain } = e;
        void _a;
        void _m;
        const rec = applyIssueEvent(EMPTY_GREMLINS, { ...plain, assignees: [], milestone: null }).state.issues[e.number]!;
        expect(rec.version).toBe(versionBefore(plain));
        expect(rec).toEqual(applyIssueEvent(EMPTY_GREMLINS, plain).state.issues[e.number]);
        expect("assignees" in rec || "milestone" in rec).toBe(false);
      }),
      { numRuns: 300 },
    );
  });

  it("a record stored before they were kept takes them from the same update, keeping its Claim, and a later update can clear them", () => {
    const base: IssueEvent = { number: 12, title: "Lantern flickers", state: "open", labels: ["bug"], body: "", url: ISSUE_URL, updatedAt: 10 };
    const claimed = claimIssue(play([base]), 12, "p-mira", 5);
    if (!claimed.ok) throw new Error("claim failed");
    // GitHub's updated_at is unchanged, but the issue now arrives with its assignees and milestone.
    const withThem = applyIssueEvent(claimed.state, { ...base, assignees: ["wren", "mira", "mira"], milestone: { title: "Kiroween launch", dueOn: 1_000 } });
    expect(withThem.state.issues[12]).toMatchObject({ assignees: ["mira", "wren"], milestone: { title: "Kiroween launch", dueOn: 1_000 }, claimantId: "p-mira", claimedAt: 5 });
    expect(withThem.changes).toEqual({ opened: [], closed: [], updated: [] });
    // The same again changes nothing; an older one without them is ignored.
    expect(applyIssueEvent(withThem.state, { ...base, assignees: ["mira", "wren"], milestone: { title: "Kiroween launch", dueOn: 1_000 } }).state).toBe(withThem.state);
    expect(applyIssueEvent(withThem.state, { ...base, updatedAt: 9 }).state).toBe(withThem.state);
    // Unassigned and out of the milestone later: both go, the Claim stays.
    const cleared = applyIssueEvent(withThem.state, { ...base, updatedAt: 11, assignees: [], milestone: null }).state.issues[12]!;
    expect(cleared.assignees).toBeUndefined();
    expect(cleared.milestone).toBeUndefined();
    expect(cleared.claimantId).toBe("p-mira");
  });
});
