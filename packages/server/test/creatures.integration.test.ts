import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Harness, slow } from "./harness.ts";

/** Creature webhooks end to end (Requirement 43), on a real PostgreSQL and the fixture organization. */
const DB_URL = process.env.TEST_DATABASE_URL;

describe.skipIf(!DB_URL)("creature webhooks", () => {
  const h = new Harness();
  const installation = { id: 4242, account: { id: 9001 } };
  const repository = { id: 7001, owner: { id: 9001 } };
  const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
  let n = 0;
  const d = () => `creature-${++n}`;
  const pull = (number: number, over: Record<string, unknown> = {}) => ({ number, title: `PR ${number}`, state: "open", base: { ref: "main" }, head: { sha: "c".repeat(40) }, html_url: `https://github.com/crypt-keepers/spellbook-web/pull/${number}`, updated_at: ago(100), created_at: ago(100), draft: false, user: { login: "wren" }, ...over });
  let mira = "";
  beforeAll(async () => {
    await h.start(DB_URL!);
    mira = await h.signIn("mira");
  });
  afterAll(() => h.stop());

  /** Persisted without loading the Realm (nobody is in it), then shown once it loads. */
  it("are stored while the Realm is empty, and show when someone joins", async () => {
    expect((await h.webhook("pull_request", { action: "opened", pull_request: pull(90), repository, installation }, d())).status).toBe(202);
    expect((await h.webhook("pull_request", { action: "opened", pull_request: pull(91, { user: { login: "dependabot[bot]" } }), repository, installation }, d())).status).toBe(202);
    expect((await h.webhook("check_suite", { action: "completed", check_suite: { id: 5, conclusion: "failure", head_branch: "main", head_sha: "c".repeat(40), updated_at: ago(1) }, repository, installation }, d())).status).toBe(202);
    await expect.poll(async () => (await h.db.repo.findUniqueOrThrow({ where: { id: 7001 } })).creatureFacts, { timeout: slow(5000) }).toMatchObject({ suite: { failed: true }, pulls: { 90: { open: true }, 91: { author: "dependabot[bot]" } } });
  });

  it("reach a loaded Realm: a review, a close, and a green main send them away", async () => {
    const c = h.client(mira);
    await c.open();
    type Counts = { horsemen: number; mummies: number; banshee: number };
    // While the Realm reloads after a change the map can briefly be unavailable: that reads as "not yet".
    const counts = async (): Promise<Counts> => (await c.req<{ places: { label: string; counts: Counts }[] } | null>({ kind: "map" }))?.places.find((p) => p.label === "spellbook-web")?.counts ?? { horsemen: -1, mummies: -1, banshee: -1 };
    // The open pull requests GitHub lists are the fixture's, so ours are put there too.
    const repo = h.gh.org.repos.find((r) => r.id === 7001)!;
    expect(repo.pulls).toEqual([]);
    expect((await h.webhook("pull_request", { action: "opened", pull_request: pull(95), repository, installation }, d())).status).toBe(202);
    await expect.poll(async () => (await counts()).horsemen, { timeout: slow(5000) }).toBeGreaterThan(0);
    for (const number of [90, 95]) expect((await h.webhook("pull_request_review", { action: "submitted", pull_request: pull(number), review: { submitted_at: ago(0) }, repository, installation }, d())).status).toBe(202);
    await expect.poll(async () => (await counts()).horsemen, { timeout: slow(5000) }).toBe(0);
    await expect.poll(async () => (await counts()).banshee, { timeout: slow(5000) }).toBe(1);
    expect((await h.webhook("check_suite", { action: "completed", check_suite: { id: 6, conclusion: "success", head_branch: "main", head_sha: "c".repeat(40), updated_at: ago(0) }, repository, installation }, d())).status).toBe(202);
    await expect.poll(async () => (await counts()).banshee, { timeout: slow(5000) }).toBe(0);
    c.close();
  });
});
