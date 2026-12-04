import { describe, expect, it } from "vitest";
import { GUILDS, PEOPLE, REPOS } from "../src/demo/data.ts";
import { codeownersPath, defaultKeeper, keeperCandidates, starOwners } from "../src/domain/keeper.ts";
import { demoWorld } from "../src/sim/world.ts";

/** Task 2.1: who keeps a Crypt by default (Requirement 50.1, 50.6). */

const members = [
  { id: "p1", login: "Mira" },
  { id: "p2", login: "tobias" },
  { id: "p3", login: "wren" },
];

describe("codeownersPath", () => {
  it("is the first place GitHub looks that exists", () => {
    const at = (...paths: string[]) => codeownersPath(paths.map((path) => ({ path })));
    expect(at("docs/CODEOWNERS", "CODEOWNERS", ".github/CODEOWNERS")).toBe(".github/CODEOWNERS");
    expect(at("docs/CODEOWNERS", "CODEOWNERS")).toBe("CODEOWNERS");
    expect(at("docs/CODEOWNERS")).toBe("docs/CODEOWNERS");
    expect(at("src/CODEOWNERS", "codeowners")).toBeNull();
  });
});

describe("starOwners", () => {
  it("reads the users of the last `*` line, without teams, emails, or comments", () => {
    expect(starOwners("# owners\r\n*   @org/web @mira mail@example.com @tobias # and friends\r\n/docs/ @wren")).toEqual(["mira", "tobias"]);
    expect(starOwners("* @mira\n* @wren")).toEqual(["wren"]);
    expect(starOwners("* @mira @mira\n")).toEqual(["mira"]);
  });
  it("is empty when nobody owns `*`", () => {
    for (const text of ["", "/src/ @mira", "*.ts @mira", "#* @mira", "* @mira\n*", "** @mira", "* @", "* @../x"]) expect(starOwners(text), JSON.stringify(text)).toEqual([]);
  });
});

describe("defaultKeeper", () => {
  const teams = [
    { slug: "web", maintainers: ["p3", "p1"] },
    { slug: "api", maintainers: ["p2"] },
  ];
  it("takes the first `*` owner who is a member, whatever the case of the login", () => {
    expect(defaultKeeper("* @ghost @MIRA @tobias", members, teams)).toEqual({ playerId: "p1", by: "codeowners" });
  });
  it("falls back to a team maintainer, in a fixed order", () => {
    expect(defaultKeeper(null, members, teams)).toEqual({ playerId: "p2", by: "team" });
    expect(defaultKeeper("* @org/web @stranger", members, [...teams].reverse())).toEqual({ playerId: "p2", by: "team" });
  });
  it("is nobody when no one fits", () => {
    expect(defaultKeeper("* @stranger", members, [])).toBeNull();
    expect(defaultKeeper(null, [], teams)).toBeNull();
    expect(defaultKeeper(null, members, [{ slug: "x", maintainers: ["outsider"] }])).toBeNull();
  });
  it("lists every candidate once, best first", () => {
    expect(keeperCandidates("* @wren @mira", members, teams)).toEqual([
      { playerId: "p3", by: "codeowners" },
      { playerId: "p1", by: "codeowners" },
      { playerId: "p2", by: "team" },
    ]);
  });
});

describe("the Demo_Realm", () => {
  it("gives every Crypt a Keeper from a Guild that can read it", () => {
    const w = demoWorld();
    expect(Object.fromEntries(Object.keys(REPOS).map((r) => [r, w.repos[r]!.keeper?.id]))).toEqual({ "hollowmere-web": "mira", "hollowmere-api": "rowan", "hollowmere-infra": "sable" });
    for (const r of Object.values(w.repos)) {
      const person = PEOPLE.find((p) => p.id === r.keeper!.id)!;
      expect(GUILDS.find((g) => g.id === person.guild)!.repos).toContain(r.name);
      expect(r.keeper!.name).toBe(person.name);
    }
  });
});
