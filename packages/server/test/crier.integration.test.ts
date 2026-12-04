import type { GuildDigest } from "@reporealm/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Harness } from "./harness.ts";

/** The Town_Crier's news end to end (Requirement 46.1), on a real PostgreSQL. */
const DB_URL = process.env.TEST_DATABASE_URL;

describe.skipIf(!DB_URL)("the Town Crier's news", () => {
  const h = new Harness();
  let mira = "";
  beforeAll(async () => {
    await h.start(DB_URL!);
    mira = await h.signIn("mira");
  });
  afterAll(() => h.stop());

  it("is stored with the change, names nobody, and survives a restart", async () => {
    const token = await h.repoToken(mira);
    const run = (n: number, status: "pass" | "fail") => ({ repo: "crypt-keepers/spellbook-web", runId: `crier-${n}`, commitSha: "a".repeat(40), runAt: Date.now() + n, testFiles: ["a.test.ts"], results: [{ testId: "a.test.ts > t", testFile: "a.test.ts", status, ...(status === "fail" ? { failureMessage: "no" } : {}) }] });
    expect((await h.post("/api/test-runs", token, run(1, "fail"))).status).toBe(202);
    expect((await h.post("/api/test-runs", token, run(2, "pass"))).status).toBe(202);
    const rows = await h.db.crierEvent.findMany();
    expect(rows.map((r) => r.kind).sort()).toEqual(["ghost-banished", "ghost-risen"]);
    expect(Object.keys(rows[0]!).sort()).toEqual(["at", "id", "kind", "repoId"]);
    const read = async () => {
      const c = h.client(mira);
      await c.open();
      const r = await c.req<GuildDigest[]>({ kind: "crier" });
      c.close();
      return r.find((g) => g.guildId === "web")!.digest;
    };
    expect(await read()).toMatchObject({ ghostsRisen: 1, ghostsBanished: 1 });
    await h.shutdown();
    await h.boot();
    expect(await read()).toMatchObject({ ghostsRisen: 1, ghostsBanished: 1 });
  });
});

describe.skipIf(!DB_URL)("post_notice on a synced Realm", () => {
  const h = new Harness();
  beforeAll(() => h.start(DB_URL!));
  afterAll(() => h.stop());

  it("pins to the poster's own Guild's board only, and changes nothing else", async () => {
    const mira = await h.signIn("mira");
    const token = await h.repoToken(mira);
    expect((await h.post("/api/mcp/post_notice", token, { guild: "web", text: "All quiet." })).status).toBe(200);
    for (const guild of ["api", "night-watch", "nope"]) expect((await h.post("/api/mcp/post_notice", token, { guild, text: "hi" })).status).toBe(403);
    const rows = await h.db.noticePost.findMany();
    expect(rows.map((r) => [r.guildSlug, r.text])).toEqual([["web", "All quiet."]]);
    expect([await h.db.ghost.count(), await h.db.xpEvent.count(), await h.db.trophy.count(), await h.db.chatMessage.count()]).toEqual([0, 0, 0, 0]);
    const c = h.client(mira);
    await c.open();
    expect((await c.req<{ text: string }[]>({ kind: "notices" })).map((n) => n.text)).toContain("All quiet.");
    c.close();
  });
});
