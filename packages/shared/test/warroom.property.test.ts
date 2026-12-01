import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { canEnter, warRoomsOf, type AccessFacts, type AccessTarget, type FoyerSetting } from "../src/access.ts";
import { warRoomPool, type WorldAlliance } from "../src/domain/alliance.ts";
import type { IssueRec } from "../src/domain/gremlins.ts";
import type { PoolItem } from "../src/protocol.ts";
import { RealmSim } from "../src/sim/realm.ts";
import type { WorldDef } from "../src/sim/world.ts";

/**
 * Property 15: War_Rooms and their boards follow GitHub access.
 * A Player may enter a War_Room exactly when they belong to one of its two Guilds (and are
 * not a Guest outside the Demo_Realm), and its Bounty_Board lists only open issues with the
 * Alliance's label in repositories the viewer can read; Alliances never change `canEnter`
 * for a Crypt.
 * Validates: Requirements 31.2, 31.3, 31.4
 */

const GUILDS = ["web", "api", "ops", "data"];
const REPOS = ["spellbook", "grimoire", "shared", "warden", "ledger"];
const LABELS = ["war-room", "bug", "good first issue", "help wanted", "size:M", "War-Room"];

const subset = <T>(xs: T[]) => fc.subarray(xs).map((s) => new Set(s) as ReadonlySet<T>);
const pair = fc.uniqueArray(fc.constantFrom(...GUILDS), { minLength: 2, maxLength: 2 }).map((g) => g as [string, string]);
const alliances: fc.Arbitrary<WorldAlliance[]> = fc
  .uniqueArray(fc.record({ id: fc.constantFrom("a1", "a2", "a3", "a4"), guilds: pair, label: fc.option(fc.constantFrom("war-room", "bug"), { nil: undefined }) }), { maxLength: 4, selector: (a) => a.id })
  .map((xs) => xs.map((x) => ({ id: x.id, name: `Alliance ${x.id}`, guilds: x.guilds, ...(x.label ? { label: x.label } : {}) })));

const facts: fc.Arbitrary<Omit<AccessFacts, "warRooms">> = fc.record({
  isGuest: fc.boolean(),
  realmIsDemo: fc.boolean(),
  realmMember: fc.boolean(),
  guildsOf: subset(GUILDS),
  readableRepos: subset(REPOS),
  foyer: fc.dictionary(fc.constantFrom(...GUILDS), fc.constantFrom<FoyerSetting>("open", "knock", "hidden")),
  admittedByKnock: subset(GUILDS),
});

const issues = fc.array(
  fc.record({ repo: fc.constantFrom(...REPOS), number: fc.integer({ min: 1, max: 60 }), title: fc.constant("Bug"), state: fc.constantFrom<"open" | "closed">("open", "closed"), labels: fc.subarray(LABELS), claimantId: fc.option(fc.constant("someone"), { nil: undefined }) }),
  { maxLength: 25 },
);

describe("Property 15: War_Rooms and their boards follow GitHub access", () => {
  it("a War_Room admits exactly the members of its two Guilds, never a Guest outside the Demo_Realm", () => {
    fc.assert(
      fc.property(facts, alliances, fc.constantFrom("a1", "a2", "a3", "a4", "gone"), (f, list, id) => {
        const full: AccessFacts = { ...f, warRooms: warRoomsOf(f.guildsOf, list) };
        const a = list.find((x) => x.id === id);
        const member = !!a && a.guilds.some((g) => f.guildsOf.has(g));
        const expected = member && f.realmMember && !(f.isGuest && !f.realmIsDemo);
        expect(canEnter(full, { kind: "warroom", id })).toBe(expected);
      }),
      { numRuns: 2000 },
    );
  });

  it("Alliances never change canEnter for a Crypt, a Hall, a Foyer, a Forest, or the Tavern", () => {
    const other: fc.Arbitrary<AccessTarget> = fc.oneof(
      fc.record({ kind: fc.constant("crypt" as const), id: fc.constantFrom(...REPOS) }),
      fc.record({ kind: fc.constant("hall" as const), id: fc.constantFrom(...GUILDS), foyer: fc.boolean() }),
      fc.record({ kind: fc.constant("forest" as const), id: fc.constantFrom(...GUILDS) }),
      fc.record({ kind: fc.constant("tavern" as const), id: fc.constant("realm") }),
    );
    fc.assert(
      fc.property(facts, alliances, other, (f, list, t) => {
        const without = canEnter(f, t);
        expect(canEnter({ ...f, warRooms: warRoomsOf(f.guildsOf, list) }, t)).toBe(without);
        // Even War_Room ids for every Alliance there is grant nothing else.
        expect(canEnter({ ...f, warRooms: new Set(list.map((a) => a.id)) }, t)).toBe(without);
        if (t.kind === "crypt" && !f.readableRepos.has(t.id)) expect(without).toBe(false);
      }),
      { numRuns: 2000 },
    );
  });

  it("the board lists exactly the open, unclaimed issues with the Alliance's label in either Guild's repositories the viewer can read", () => {
    fc.assert(
      fc.property(fc.constantFrom("war-room", "bug"), fc.subarray(REPOS), subset(REPOS), issues, (label, repos, readable, list) => {
        const alliance: WorldAlliance = { id: "a1", name: "A", guilds: ["web", "api"], label };
        const board = warRoomPool({ alliance, repos, readable, fallbackLabels: ["good first issue"], issues: list });
        const want = new Set(list.filter((i) => i.state === "open" && !i.claimantId && repos.includes(i.repo) && readable.has(i.repo) && i.labels.some((l) => l.toLowerCase() === label)).map((i) => `issue:${i.repo}#${i.number}`));
        for (const item of board) {
          expect(readable.has(item.repo)).toBe(true);
          expect(repos).toContain(item.repo);
          expect(item.source).toBe("issue");
          expect(item.labels.map((l) => l.toLowerCase())).toContain(label);
        }
        expect(new Set(board.map((x) => x.itemKey))).toEqual(want);
      }),
      { numRuns: 1000 },
    );
  });
});

/* ---------- The same rules through the simulation ---------- */

const NOW = 1_800_000_000_000;
const files = (paths: string[]) => paths.map((path) => ({ path, bytes: 4000, lastModified: NOW - 86_400_000 }));

function world(list: WorldAlliance[]): WorldDef {
  const repo = (name: string) => ({ name, fullName: `crypt-keepers/${name}`, color: "#4aa0ff", files: files(["src/a.ts", "src/a.test.ts"]), at: NOW });
  return {
    realmId: "gh-1",
    name: "Crypt Keepers",
    isDemo: false,
    guilds: [
      { id: "web", name: "Web", color: "#4aa0ff", emblem: 1, foyer: "open", repos: ["spellbook", "shared"], motto: "", trophies: [], slack: "" },
      { id: "api", name: "API", color: "#ff8a3d", emblem: 2, foyer: "open", repos: ["grimoire", "shared"], motto: "", trophies: [], slack: "" },
      { id: "ops", name: "Ops", color: "#3ddc97", emblem: 3, foyer: "open", repos: ["warden"], motto: "", trophies: [], slack: "" },
      { id: "data", name: "Data", color: "#e8c547", emblem: 4, foyer: "knock", repos: ["ledger"], motto: "", trophies: [], slack: "" },
    ],
    repos: Object.fromEntries(REPOS.map((r) => [r, repo(r)])),
    people: [],
    alliances: list,
  };
}

const rec = (number: number, labels: string[]): IssueRec => ({ number, title: `Issue ${number}`, state: "open", labels, roomHint: "", url: "", updatedAt: 1, version: "v" });

describe("Property 15 in the simulation", () => {
  it("travel, the board, and the dice follow membership and read access; Crypts follow read access alone", () => {
    fc.assert(
      fc.property(alliances, subset(GUILDS), subset(REPOS), fc.boolean(), (list, guildSet, readable, guest) => {
        const s = new RealmSim({ world: world(list), rng: () => 0 });
        for (const r of REPOS) s.setRepoIssues(r, [rec(1, ["war-room"]), rec(2, ["bug", "War-Room"]), rec(3, ["help wanted"])]);
        const guilds = [...guildSet];
        s.join({ id: "p", name: "Pat", guild: guilds[0] ?? "", guilds, readable: [...readable], isGuest: guest });
        for (const a of list) {
          s.act("p", { type: "travel", to: { kind: "warroom", id: a.id } });
          const p = s.players.get("p")!;
          const member = a.guilds.some((g) => guildSet.has(g));
          expect(p.areaId === `warroom:${a.id}`, `enter ${a.id}`).toBe(member && !guest);
          if (p.areaId !== `warroom:${a.id}`) continue;
          expect(p.channel).toBe(`#war-${a.id}`);
          const board = s.request("p", { kind: "board" }) as PoolItem[];
          const repos = new Set(a.guilds.flatMap((g) => s.guildOf(g)!.repos));
          const label = (a.label ?? "").toLowerCase();
          for (const item of board) {
            expect(readable.has(item.repo) && repos.has(item.repo)).toBe(true);
            if (label) expect(item.labels.map((l) => l.toLowerCase())).toContain(label);
          }
          if (label) expect(board.length).toBe([...repos].filter((r) => readable.has(r)).length * (label === "war-room" ? 2 : 1));
          const dice = s.request("p", { kind: "dice" }) as PoolItem | null;
          if (board.length) expect(board.map((x) => x.itemKey)).toContain(dice!.itemKey);
          else expect(dice).toBeNull();
        }
        // Whatever the Alliances, a Crypt opens exactly when GitHub gives read access.
        for (const r of REPOS) {
          s.act("p", { type: "travel", to: { kind: "crypt", id: r } });
          expect(s.players.get("p")!.areaId === `crypt:${r}`, `crypt ${r}`).toBe(readable.has(r) && !guest);
        }
      }),
      { numRuns: 60 },
    );
  });
});
