import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { syncRealm } from "../src/github/sync.ts";
import { Harness, slow } from "./harness.ts";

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
    await h.db.orgMember.update({ where: { realmId_playerId: { realmId: Harness.REALM, playerId: await player("oskar") } }, data: { adminGrant: true } });

    await syncRealm(h.db, h.gh, h.gh.org.installationId);

    expect(await h.db.guild.count({ where: { id: guild.id } })).toBe(1);
    expect(await h.db.guildMember.count({ where: { guildId: guild.id, playerId: outsider.id } })).toBe(1);
    expect(await h.db.orgMember.count({ where: { realmId: Harness.REALM, playerId: outsider.id } })).toBe(1);
    expect(await h.db.orgMember.count({ where: { realmId: Harness.REALM, playerId: pip } })).toBe(0);
    expect((await h.db.orgMember.findFirstOrThrow({ where: { realmId: Harness.REALM, player: { login: "oskar" } } })).adminGrant).toBe(true);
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

  const company = async () => {
    const [project] = await h.db.project.findMany({ where: { realmId: Harness.REALM, name: "Beacon" }, include: { managers: true, guilds: { include: { members: true, repos: true } }, repos: true } });
    return project!;
  };

  it("an admin makes a project and its manager; the manager a Guild; a repository needs maintain on GitHub", async () => {
    const tobias = h.client(await h.signIn("tobias"));
    await tobias.open();
    const mira = h.client(await h.signIn("mira"));
    await mira.open();
    tobias.act({ type: "company", change: { t: "project:create", name: "Beacon" } });
    await expect.poll(async () => h.db.project.count({ where: { name: "Beacon" } }), { timeout: slow(5000) }).toBe(1);
    const id = (await company()).id;
    // Mira isn't its manager yet.
    mira.act({ type: "company", change: { t: "team:create", projectId: id, name: "Beacon Crew" } });
    await mira.until(() => mira.notes.some((n) => n.kind === "toast" && /can't change that/.test(n.text)), 5000, "refusal");
    tobias.act({ type: "company", change: { t: "project:manager", projectId: id, playerId: await player("mira"), on: true } });
    await expect.poll(async () => (await company()).managers.length, { timeout: slow(5000) }).toBe(1);
    mira.act({ type: "company", change: { t: "team:create", projectId: id, name: "Beacon Crew" } });
    await expect.poll(async () => (await company()).guilds.map((g) => g.slug), { timeout: slow(5000) }).toEqual(["beacon-crew"]);
    // "write" isn't enough; "maintain" is.
    mira.act({ type: "company", change: { t: "repo:set", repo: "spellbook-web", projectId: id } });
    await mira.until(() => mira.notes.some((n) => n.kind === "toast" && /maintain or admin/.test(n.text)), 5000, "GitHub refusal");
    h.gh.org.permissions.mira = { "spellbook-web": "maintain" };
    mira.act({ type: "company", change: { t: "repo:set", repo: "spellbook-web", projectId: id } });
    await expect.poll(async () => (await company()).repos.map((r) => r.name), { timeout: slow(5000) }).toEqual(["spellbook-web"]);
    expect((await company()).guilds[0]!.repos.length).toBe(1);
    tobias.close();
    mira.close();
  });

  it("an invite brings someone from outside the organization into the Guild, with no Crypt GitHub keeps closed", async () => {
    const mira = h.client(await h.signIn("mira"));
    await mira.open();
    mira.act({ type: "company", change: { t: "invite:create", guildId: "beacon-crew", login: "nia" } });
    await mira.until(() => mira.notes.some((n) => n.kind === "invite"), 5000, "invite code");
    const code = (mira.notes.find((n) => n.kind === "invite") as { code: string }).code;
    expect(await h.db.invite.count({ where: { codeHash: code } })).toBe(0);
    const nia = await h.signIn("nia");
    const me = async () => (await (await fetch(`${h.base}/api/me`, { headers: { authorization: `Bearer ${nia}` } })).json()) as { realms: { guilds: { id: string }[] }[] };
    expect((await me()).realms).toEqual([]);
    expect((await h.post("/api/invites/accept", await h.signIn("wren"), { code })).status).toBe(403);
    expect(await (await h.post("/api/invites/accept", nia, { code })).json()).toMatchObject({ outcome: "joined", guildName: "Beacon Crew" });
    expect((await h.post("/api/invites/accept", nia, { code })).status).toBe(403);
    expect((await me()).realms.map((r) => r.guilds.map((g) => g.id))).toEqual([["beacon-crew"]]);
    const n = h.client(nia);
    await n.open();
    n.act({ type: "travel", to: { kind: "crypt", id: "spellbook-web" } });
    await n.until(() => n.notes.some((x) => x.kind === "toast" && /don't have access/.test(x.text)), 5000, "Crypt refusal");
    // GitHub's key turned: now she may enter. Wren can read it on GitHub too but isn't in the project.
    h.gh.org.permissions.nia = { "spellbook-web": "read" };
    h.gh.org.permissions.wren = { "spellbook-web": "read" };
    const host = (await h.realms.host(Harness.REALM))!;
    expect((await host.access(await player("nia"), { fresh: true }))!.readable).toContain("spellbook-web");
    expect((await host.access(await player("wren"), { fresh: true }))!.readable).not.toContain("spellbook-web");
    n.close();
    mira.close();
  });

  it("removing someone ends their access, tokens, and way back; only an admin's invite returns them", async () => {
    const nia = await h.signIn("nia");
    const token = await h.repoToken(nia);
    const tobias = h.client(await h.signIn("tobias"));
    await tobias.open();
    const n = h.client(nia);
    await n.open();
    tobias.act({ type: "company", change: { t: "member:remove", playerId: await player("nia") } });
    await n.until(() => n.notes.some((x) => x.kind === "error"), 5000, "kicked");
    expect(await h.db.orgMember.count({ where: { realmId: Harness.REALM, player: { login: "nia" } } })).toBe(0);
    expect((await h.post("/api/mcp/get_dungeon_state", token, {})).status).toBe(401);
    expect(await h.db.roleChange.count({ where: { text: { contains: "Nia Frost" } } })).toBeGreaterThan(0);
    const mira = h.client(await h.signIn("mira"));
    await mira.open();
    mira.act({ type: "company", change: { t: "invite:create", guildId: "beacon-crew", login: "nia" } });
    await mira.until(() => mira.notes.some((x) => x.kind === "invite"), 5000, "invite");
    expect((await h.post("/api/invites/accept", nia, { code: (mira.notes.findLast((x) => x.kind === "invite") as { code: string }).code })).status).toBe(403);
    tobias.act({ type: "company", change: { t: "invite:create", guildId: "beacon-crew", login: "nia" } });
    await tobias.until(() => tobias.notes.some((x) => x.kind === "invite"), 5000, "admin's invite");
    expect((await h.post("/api/invites/accept", nia, { code: (tobias.notes.findLast((x) => x.kind === "invite") as { code: string }).code })).status).toBe(200);
    expect(await h.db.removedMember.count({ where: { player: { login: "nia" } } })).toBe(0);
    n.close();
    tobias.close();
    mira.close();
  });
  it("a manager lets an email sign in to their Guild; a Google account with it lands there once (Requirement 57)", async () => {
    const mira = h.client(await h.signIn("mira"));
    await mira.open();
    mira.act({ type: "company", change: { t: "allow:add", pattern: "@hollowmere.test" } });
    await mira.until(() => mira.notes.some((n) => n.kind === "toast" && /Only a company admin/.test(n.text)), 5000, "domain refused");
    mira.act({ type: "company", change: { t: "allow:add", pattern: "Rosa@Hollowmere.test", guildId: "beacon-crew" } });
    await expect.poll(async () => h.db.allowedEmail.count({ where: { realmId: Harness.REALM, pattern: "rosa@hollowmere.test" } }), { timeout: slow(5000) }).toBe(1);
    const rosa = await h.db.player.create({ data: { googleSub: "it-rosa", login: "google:it-rosa", name: "Rosa Vale", email: "rosa@hollowmere.test" } });
    const host = (await h.realms.host(Harness.REALM))!;
    expect(await host.admitSignIn({ id: rosa.id, name: "Rosa Vale", login: rosa.login }, "rosa@hollowmere.test")).toEqual({ guilds: ["Beacon Crew"], joined: true });
    expect(await h.db.orgMember.count({ where: { realmId: Harness.REALM, playerId: rosa.id, source: "realm" } })).toBe(1);
    expect(await h.db.guildMember.count({ where: { playerId: rosa.id, guild: { slug: "beacon-crew" } } })).toBe(1);
    expect((await h.db.allowedEmail.findFirstOrThrow({ where: { pattern: "rosa@hollowmere.test" } })).usedBy).toEqual([rosa.id]);
    // Once per entry: taken out of the Guild, the next sign-in doesn't put her back.
    await h.db.guildMember.deleteMany({ where: { playerId: rosa.id } });
    expect(await host.admitSignIn({ id: rosa.id, name: "Rosa Vale", login: rosa.login }, "rosa@hollowmere.test")).toBeNull();
    expect(await h.db.guildMember.count({ where: { playerId: rosa.id } })).toBe(0);
    mira.close();
  });
});
