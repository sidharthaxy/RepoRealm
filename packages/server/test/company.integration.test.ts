import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { syncRealm } from "../src/github/sync.ts";
import { Harness } from "./harness.ts";

/** Phase 4b on a real database (Requirements 51–53). Skipped without TEST_DATABASE_URL. */

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("company on the Server", () => {
  const h = new Harness();
  beforeAll(async () => {
    await h.start(url!);
    await h.signIn("mira");
  });
  afterAll(() => h.stop());

  const player = async (login: string) => (await h.db.player.findFirstOrThrow({ where: { login } })).id;

  it("a sync keeps Guilds and members made in RepoRealm, and keeps removed people out", async () => {
    const project = await h.db.project.create({ data: { realmId: Harness.REALM, name: "Atlas" } });
    const guild = await h.db.guild.create({ data: { realmId: Harness.REALM, slug: "atlas-crew", name: "Atlas Crew", privacy: "closed", color: "#4aa0ff", source: "realm", projectId: project.id } });
    const outsider = await h.db.player.create({ data: { githubId: 990001, login: "outsider" } });
    await h.db.orgMember.create({ data: { realmId: Harness.REALM, playerId: outsider.id, source: "realm" } });
    await h.db.guildMember.create({ data: { guildId: guild.id, playerId: outsider.id, role: "member" } });
    const pip = await player("pip");
    await h.db.orgMember.deleteMany({ where: { realmId: Harness.REALM, playerId: pip } });
    await h.db.removedMember.create({ data: { realmId: Harness.REALM, playerId: pip } });
    await h.db.orgMember.update({ where: { realmId_playerId: { realmId: Harness.REALM, playerId: await player("mira") } }, data: { adminGrant: true } });

    await syncRealm(h.db, h.gh, h.gh.org.installationId);

    expect(await h.db.guild.count({ where: { id: guild.id } })).toBe(1);
    expect(await h.db.guildMember.count({ where: { guildId: guild.id, playerId: outsider.id } })).toBe(1);
    expect(await h.db.orgMember.count({ where: { realmId: Harness.REALM, playerId: outsider.id } })).toBe(1);
    expect(await h.db.orgMember.count({ where: { realmId: Harness.REALM, playerId: pip } })).toBe(0);
    expect((await h.db.orgMember.findFirstOrThrow({ where: { realmId: Harness.REALM, player: { login: "mira" } } })).adminGrant).toBe(true);
  });

  it("a GitHub team that takes a RepoRealm Guild's slug gets another one", async () => {
    h.gh.org.teams.push({ id: 599, slug: "atlas-crew", name: "Atlas Crew (GitHub)", privacy: "closed", members: [{ login: "wren", role: "maintainer" }], repos: [] });
    await syncRealm(h.db, h.gh, h.gh.org.installationId);
    const rows = await h.db.guild.findMany({ where: { realmId: Harness.REALM, name: { startsWith: "Atlas" } }, orderBy: { slug: "asc" } });
    expect(rows.map((g) => [g.slug, g.source])).toEqual([["atlas-crew", "realm"], ["atlas-crew-2", "github"]]);
    h.gh.org.teams.pop();
    await syncRealm(h.db, h.gh, h.gh.org.installationId);
    expect(await h.db.guild.count({ where: { slug: "atlas-crew-2" } })).toBe(0);
  });
});
