import { describe, expect, it } from "vitest";
import type { Db } from "../src/db.ts";
import { timedGitHub, type GhRepo } from "../src/github/api.ts";
import { FixtureGitHub } from "../src/github/fixture.ts";
import { refreshKeepers } from "../src/realms/keepers.ts";

/** Task 2.1 without a database: a stand-in that holds the rows `refreshKeepers` reads and writes. */
interface Row {
  id: number;
  name: string;
  keeperId: string | null;
  keeperSetBy: string | null;
}
function setup(gh = new FixtureGitHub()) {
  const org = gh.org;
  const rows: Row[] = org.repos.map((r) => ({ id: r.id, name: r.name, keeperId: null, keeperSetBy: null }));
  const full = (row: Row) => {
    const r = org.repos.find((x) => x.id === row.id)!;
    return { ...row, fullName: r.fullName, defaultBranch: r.defaultBranch, private: r.private, guilds: org.teams.filter((t) => t.repos.includes(r.name)).map((t) => ({ guild: { slug: t.slug, members: t.members.filter((m) => m.role === "maintainer").map((m) => ({ playerId: `p-${m.login}` })) } })) };
  };
  const db = {
    orgMember: { findMany: async () => org.users.map((u) => ({ player: { id: `p-${u.login}`, login: u.login } })) },
    repo: {
      findMany: async ({ where }: { where: { id?: { in: number[] } } }) => rows.filter((r) => !where.id || where.id.in.includes(r.id)).map(full),
      findUnique: async ({ where }: { where: { id: number } }) => ({ tree: org.repos.find((r) => r.id === where.id)!.files }),
      update: async ({ where, data }: { where: { id: number }; data: Partial<Row> }) => Object.assign(rows.find((r) => r.id === where.id)!, data),
    },
    repoAccess: { upsert: async () => ({}) },
    realm: { findUnique: async () => ({ accessMode: "github" }) },
  } as unknown as Db;
  const row = (name: string) => rows.find((r) => r.name === name)!;
  return { gh, db, row, refresh: (ids?: number[]) => refreshKeepers(db, timedGitHub(gh), "gh-9001", org.installationId, ids) };
}

describe("CODEOWNERS on the fixture organization", () => {
  it("is read by path, and null where there is none", async () => {
    const gh = new FixtureGitHub();
    const web = gh.org.repos.find((r) => r.name === "spellbook-web") as GhRepo;
    const api = gh.org.repos.find((r) => r.name === "grimoire-api") as GhRepo;
    expect(await gh.codeowners(4242, web, "CODEOWNERS")).toContain("@tobias");
    expect(await gh.codeowners(4242, web, ".github/CODEOWNERS")).toBeNull();
    expect(await gh.codeowners(4242, api, "CODEOWNERS")).toBeNull();
  });
});

describe("refreshKeepers", () => {
  it("picks the first CODEOWNERS user GitHub lets read it, else a team maintainer", async () => {
    const { row, refresh } = setup();
    expect(await refresh()).toEqual([]);
    // Wren is listed first but can't read spellbook-web.
    expect(row("spellbook-web")).toMatchObject({ keeperId: "p-tobias", keeperSetBy: "codeowners" });
    expect(row("grimoire-api")).toMatchObject({ keeperId: "p-wren", keeperSetBy: "team" });
    expect(row("warden")).toMatchObject({ keeperId: "p-oskar", keeperSetBy: "team" });
  });

  it("keeps a manual Keeper through re-syncs while they can read the repository", async () => {
    const { gh, row, refresh } = setup();
    Object.assign(row("spellbook-web"), { keeperId: "p-mira", keeperSetBy: "manual" });
    await refresh();
    expect(row("spellbook-web")).toMatchObject({ keeperId: "p-mira", keeperSetBy: "manual" });
    gh.org.permissions.mira = { "spellbook-web": "none" };
    await refresh();
    expect(row("spellbook-web")).toMatchObject({ keeperId: "p-tobias", keeperSetBy: "codeowners" });
  });

  it("follows a changed CODEOWNERS file, for the one repository asked", async () => {
    const { gh, row, refresh } = setup();
    await refresh();
    const web = gh.org.repos.find((r) => r.name === "spellbook-web")!;
    web.codeowners.CODEOWNERS = "* @mira";
    await refresh([7002]);
    expect(row("spellbook-web").keeperId).toBe("p-tobias");
    await refresh([7001]);
    expect(row("spellbook-web")).toMatchObject({ keeperId: "p-mira", keeperSetBy: "codeowners" });
  });

  it("leaves a repository's Keeper alone when GitHub doesn't answer, and the others still refresh", async () => {
    const { gh, row, refresh } = setup();
    Object.assign(row("spellbook-web"), { keeperId: "p-mira", keeperSetBy: "codeowners" });
    gh.codeowners = async () => {
      throw new Error("503");
    };
    expect(await refresh()).toEqual(["spellbook-web"]);
    expect(row("spellbook-web").keeperId).toBe("p-mira");
    expect(row("grimoire-api").keeperId).toBe("p-wren");
  });

  it("is nobody when nobody who could be Keeper can read it", async () => {
    const { gh, row, refresh } = setup();
    Object.assign(row("warden"), { keeperId: "p-oskar", keeperSetBy: "team" });
    gh.org.permissions.oskar = { warden: "none" };
    await refresh();
    expect(row("warden")).toMatchObject({ keeperId: null, keeperSetBy: null });
  });
});
