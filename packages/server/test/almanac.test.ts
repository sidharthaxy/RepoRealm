import type { AccessFacts, GhostState, GremlinState, IssueRec } from "@reporealm/shared";
import { describe, expect, it } from "vitest";
import { almanacItems, type AlmanacState } from "../src/realms/almanac.ts";

/** The Almanac's read-only items (Requirement 36.4), from Realm state, for one viewer. */

const TIMEOUT = 10_000;
const facts = (guilds: string[], readable: string[], more: Partial<AccessFacts> = {}): AccessFacts => ({ isGuest: false, realmIsDemo: false, realmMember: true, guildsOf: new Set(guilds), readableRepos: new Set(readable), foyer: {}, admittedByKnock: new Set(), ...more });
const issue = (n: number, more: Partial<IssueRec> = {}): IssueRec => ({ number: n, title: `Issue ${n}`, state: "open", labels: [], roomHint: "", url: `https://github.com/o/web/issues/${n}`, updatedAt: 1, version: "v", ...more });
const LONG = `src/a.test.ts > lantern > ${"flickers ".repeat(100)}`;

const ghosts: GhostState = {
  files: {},
  ghosts: {
    "src/a.test.ts > lantern > flickers": { testId: "src/a.test.ts > lantern > flickers", testFile: "src/a.test.ts", message: "boom", claimantId: "p-mira", claimedAt: 1_000 },
    "src/a.test.ts > wren's": { testId: "src/a.test.ts > wren's", testFile: "src/a.test.ts", message: "boom", claimantId: "p-wren", claimedAt: 2_000 },
    "src/a.test.ts > free": { testId: "src/a.test.ts > free", testFile: "src/a.test.ts", message: "boom" },
  },
};
const issues: GremlinState = {
  issues: {
    1: issue(1, { claimantId: "p-mira", claimedAt: 5_000 }),
    2: issue(2, { assignees: ["Mira"], milestone: { title: "v1", dueOn: 50_000 } }),
    3: issue(3, { assignees: ["mira"], milestone: { title: "v1", dueOn: null } }),
    4: issue(4, { assignees: ["wren"], milestone: { title: "v1", dueOn: 60_000 } }),
    5: issue(5, { state: "closed", assignees: ["mira"], milestone: { title: "v1", dueOn: 70_000 }, claimantId: "p-mira", claimedAt: 1 }),
  },
};
const state: AlmanacState = {
  repos: [
    { name: "web", ghosts, issues },
    // GitHub doesn't let Mira read ops: nothing from it, though it names her.
    { name: "ops", ghosts: { files: {}, ghosts: { "x > y": { testId: "x > y", testFile: "x", message: "", claimantId: "p-mira", claimedAt: 0 } } }, issues: { issues: { 9: issue(9, { assignees: ["mira"], milestone: { title: "secret", dueOn: 40_000 }, claimantId: "p-mira", claimedAt: 0 }) } } },
  ],
  hunts: [
    { guildId: "web", guildName: "Web", endsAt: 90_000 },
    { guildId: "api", guildName: "API", endsAt: 95_000 },
  ],
};
const mira = { playerId: "p-mira", login: "mira", facts: facts(["web"], ["web"]) };

describe("Almanac items (Requirement 36.4)", () => {
  it("lists the viewer's Claims with their expiry, milestones assigned to them, and their Guilds' hunts, soonest first", () => {
    expect(almanacItems(state, mira, { from: 0, to: 100_000 }, TIMEOUT)).toEqual([
      { id: expect.stringMatching(/^claim:ghost:web:[0-9a-z]+$/), source: "claim", title: "Claim expires: lantern › flickers", at: 11_000, repo: "web", detail: "src/a.test.ts" },
      { id: "claim:gremlin:web#1", source: "claim", title: "Claim expires: #1 Issue 1", at: 15_000, repo: "web", url: "https://github.com/o/web/issues/1" },
      { id: "milestone:web#2", source: "milestone", title: "v1 due: #2 Issue 2", at: 50_000, repo: "web", url: "https://github.com/o/web/issues/2" },
      { id: "hunt:web", source: "hunt", title: "Blood Moon Hunt ends", at: 90_000, detail: "Web" },
    ]);
  });

  it("keeps items due in [from, to) only", () => {
    expect(almanacItems(state, mira, { from: 15_000, to: 90_000 }, TIMEOUT).map((i) => i.at)).toEqual([15_000, 50_000]);
  });

  it("shows other people nothing of Mira's, and Guests nothing at all", () => {
    const tobias = { playerId: "p-tobias", login: "tobias", facts: facts(["web", "api"], ["web"]) };
    expect(almanacItems(state, tobias, { from: 0, to: 100_000 }, TIMEOUT).map((i) => i.id)).toEqual(["hunt:web", "hunt:api"]);
    const wren = { playerId: "p-wren", login: "wren", facts: facts(["api"], ["web", "ops"]) };
    expect(almanacItems(state, wren, { from: 0, to: 100_000 }, TIMEOUT).map((i) => i.title)).toEqual(["Claim expires: wren's", "v1 due: #4 Issue 4", "Blood Moon Hunt ends"]);
    const guest = { ...mira, facts: facts(["web"], ["web"], { isGuest: true }) };
    expect(almanacItems(state, guest, { from: 0, to: 100_000 }, TIMEOUT)).toEqual([]);
  });

  it("keeps ids short and titles bounded for long test names", () => {
    const long: AlmanacState = { repos: [{ name: "web", ghosts: { files: {}, ghosts: { [LONG]: { testId: LONG, testFile: "src/a.test.ts", message: "", claimantId: "p-mira", claimedAt: 0 } } }, issues: { issues: {} } }], hunts: [] };
    const [item] = almanacItems(long, mira, { from: 0, to: 100_000 }, TIMEOUT);
    expect(item!.id.length).toBeLessThan(40);
    expect(item!.title.length).toBeLessThanOrEqual(200);
  });
});
