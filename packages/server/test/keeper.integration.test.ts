import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Harness, slow } from "./harness.ts";

/** Keepers end to end, on a real PostgreSQL and the fixture GitHub organization (Requirement 50). */
const DB_URL = process.env.TEST_DATABASE_URL;

describe.skipIf(!DB_URL)("Keepers on a synced Realm", () => {
  const h = new Harness();
  beforeAll(async () => {
    await h.start(DB_URL!);
    await h.signIn("mira");
  });
  afterAll(() => h.stop());

  const keeper = async (name: string) => {
    const r = await h.db.repo.findFirstOrThrow({ where: { name }, include: { keeper: true } });
    return { login: r.keeper?.login ?? null, by: r.keeperSetBy };
  };

  it("a sync stores each Crypt's Keeper and who the Realm admins are", async () => {
    expect(await keeper("spellbook-web")).toEqual({ login: "tobias", by: "codeowners" });
    expect(await keeper("grimoire-api")).toEqual({ login: "wren", by: "team" });
    const admins = await h.db.orgMember.findMany({ where: { admin: true }, include: { player: true } });
    expect(admins.map((a) => a.player.login)).toEqual(["tobias"]);
  });

  it("a push that changes CODEOWNERS changes the Keeper, and a manual Keeper survives it", async () => {
    const web = h.gh.org.repos.find((r) => r.name === "spellbook-web")!;
    const push = async (text: string, delivery: string) => {
      web.codeowners.CODEOWNERS = text;
      const f = web.files.find((x) => x.path === "CODEOWNERS")!;
      Object.assign(f, { bytes: text.length, lastModified: f.lastModified + 1000 });
      expect((await h.webhook("push", { ref: "refs/heads/main", repository: { id: 7001, owner: { id: 9001 } }, installation: { id: 4242 } }, delivery)).status).toBe(202);
    };
    await push("* @mira", "keeper-1");
    await expect.poll(() => keeper("spellbook-web"), { timeout: slow(5000) }).toEqual({ login: "mira", by: "codeowners" });
    const tobias = await h.db.player.findFirstOrThrow({ where: { login: "tobias" } });
    await h.db.repo.update({ where: { id: 7001 }, data: { keeperId: tobias.id, keeperSetBy: "manual" } });
    await push("* @mira # again", "keeper-2");
    const size = web.files.find((x) => x.path === "CODEOWNERS")!.bytes;
    await expect.poll(async () => ((await h.db.repo.findFirstOrThrow({ where: { id: 7001 } })).tree as { path: string; bytes: number }[]).find((f) => f.path === "CODEOWNERS")?.bytes, { timeout: slow(5000) }).toBe(size);
    expect(await keeper("spellbook-web")).toEqual({ login: "tobias", by: "manual" });
  });

  it("a Realm admin sets a Keeper who can read it, nobody else, and null brings the default back", async () => {
    const tobias = h.client(await h.signIn("tobias"));
    await tobias.open();
    const id = async (login: string) => (await h.db.player.findFirstOrThrow({ where: { login } })).id;
    // Wren can't read spellbook-web.
    tobias.act({ type: "keeper:set", repo: "spellbook-web", playerId: await id("wren") });
    await tobias.until(() => tobias.notes.some((n) => n.kind === "toast" && /must be a member/.test(n.text)), 5000, "refusal");
    expect((await keeper("spellbook-web")).login).toBe("tobias");
    tobias.act({ type: "keeper:list", repo: "spellbook-web" });
    await tobias.until(() => !!tobias.last("keeper:list"), 5000, "candidates");
    expect(tobias.last("keeper:list")!.people.map((p) => p.name).sort()).toEqual(["Mira Vance", "Tobias Hale"]);
    tobias.act({ type: "keeper:set", repo: "spellbook-web", playerId: await id("mira") });
    await expect.poll(() => keeper("spellbook-web"), { timeout: slow(5000) }).toEqual({ login: "mira", by: "manual" });
    tobias.act({ type: "keeper:set", repo: "shared-runes", playerId: null });
    tobias.act({ type: "keeper:set", repo: "spellbook-web", playerId: null });
    await expect.poll(() => keeper("spellbook-web"), { timeout: slow(5000) }).toEqual({ login: "mira", by: "codeowners" });
    // Not in the Guild that has it, and no admin of what she can't read.
    const wren = h.client(await h.signIn("wren"));
    await wren.open();
    wren.act({ type: "keeper:set", repo: "spellbook-web", playerId: await id("wren") });
    await wren.until(() => wren.notes.some((n) => n.kind === "toast" && /Only a Guildmaster/.test(n.text)), 5000, "refusal");
    expect((await keeper("spellbook-web")).login).toBe("mira");
    tobias.close();
    wren.close();
  });
});
