import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Harness, slow } from "./harness.ts";

/** Company mode on a real database (Requirement 60, task 4.23). Skipped without TEST_DATABASE_URL. */

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("company mode on the Server", () => {
  const h = new Harness();
  beforeAll(async () => {
    // New Realms start in company mode (the harness defaults the v1 tests to GitHub-team mode).
    process.env.ACCESS_MODE = "company";
    await h.start(url!);
  });
  afterAll(async () => {
    process.env.ACCESS_MODE = "github";
    await h.stop();
  });

  const player = async (login: string) => (await h.db.player.findFirstOrThrow({ where: { login } })).id;
  const me = async (token: string) => (await (await fetch(`${h.base}/api/me`, { headers: { authorization: `Bearer ${token}` } })).json()) as { realms: { id: string; guilds: { id: string }[] }[] };

  it("only the organization's owners come from GitHub, as admins; there are no GitHub-team Guilds", async () => {
    const tobias = await h.signIn("tobias");
    const mira = await h.signIn("mira");
    expect((await h.db.realm.findUniqueOrThrow({ where: { id: Harness.REALM } })).accessMode).toBe("company");
    const members = await h.db.orgMember.findMany({ where: { realmId: Harness.REALM }, include: { player: { select: { login: true } } } });
    expect(members.map((m) => [m.player.login, m.admin])).toEqual([["tobias", true]]);
    expect(await h.db.guild.count({ where: { realmId: Harness.REALM, source: "github" } })).toBe(0);
    expect(await h.db.repo.count({ where: { realmId: Harness.REALM } })).toBeGreaterThan(2);
    expect((await me(tobias)).realms.map((r) => r.id)).toEqual([Harness.REALM]);
    expect((await me(mira)).realms).toEqual([]);
  });

  it("an admin's project opens its repositories to its team, whatever GitHub says about each person, and to nobody else", async () => {
    const tobias = h.client(await h.signIn("tobias"));
    await tobias.open();
    tobias.act({ type: "company", change: { t: "project:create", name: "Beacon" } });
    await expect.poll(async () => h.db.project.count({ where: { realmId: Harness.REALM, name: "Beacon" } }), { timeout: slow(5000) }).toBe(1);
    const project = (await h.db.project.findFirstOrThrow({ where: { name: "Beacon" } })).id;
    tobias.act({ type: "company", change: { t: "team:create", projectId: project, name: "Beacon Crew" } });
    await expect.poll(async () => h.db.guild.count({ where: { slug: "beacon-crew" } }), { timeout: slow(5000) }).toBe(1);
    // Placed without anyone's GitHub permission on it.
    tobias.act({ type: "company", change: { t: "repo:set", repo: "grimoire-api", projectId: project } });
    await expect.poll(async () => (await h.db.repo.findFirstOrThrow({ where: { name: "grimoire-api" } })).projectId, { timeout: slow(5000) }).toBe(project);

    tobias.act({ type: "company", change: { t: "invite:create", guildId: "beacon-crew", login: "mira" } });
    await tobias.until(() => tobias.notes.some((n) => n.kind === "invite"), 5000, "invite code");
    const code = (tobias.notes.find((n) => n.kind === "invite") as { code: string }).code;
    const mira = await h.signIn("mira");
    expect(await (await h.post("/api/invites/accept", mira, { code })).json()).toMatchObject({ outcome: "joined", guildName: "Beacon Crew" });
    expect((await me(mira)).realms.map((r) => r.guilds.map((g) => g.id))).toEqual([["beacon-crew"]]);

    const host = (await h.realms.host(Harness.REALM))!;
    // Mira can't read grimoire-api on GitHub; in company mode that isn't asked.
    expect((await host.access(await player("mira"), { fresh: true }))!.readable).toEqual(["grimoire-api"]);
    // A repository in no project is nobody's, an admin's included.
    expect((await host.access(await player("tobias"), { fresh: true }))!.readable).toEqual(["grimoire-api"]);
    const m = h.client(mira);
    await m.open();
    m.act({ type: "travel", to: { kind: "crypt", id: "grimoire-api" } });
    await m.until(() => m.area === "crypt:grimoire-api", 5000, "Crypt");
    m.act({ type: "travel", to: { kind: "crypt", id: "spellbook-web" } });
    await m.until(() => m.notes.some((x) => x.kind === "toast" && /don't have access|no such|can't/i.test(x.text)), 5000, "refusal");

    // Out of the project, out of its Crypts.
    tobias.act({ type: "company", change: { t: "team:remove", guildId: "beacon-crew", playerId: await player("mira") } });
    await expect.poll(async () => (await host.access(await player("mira"), { fresh: true }))!.readable, { timeout: slow(5000) }).toEqual([]);
    m.close();
    tobias.close();
  });
});
