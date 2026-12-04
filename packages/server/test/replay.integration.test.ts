import type { CommitInfo, Notify } from "@reporealm/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Harness, type Client, slow } from "./harness.ts";

/**
 * History_Replay end to end (task 48), on a real database with the fixture organization's
 * recorded history: opening the History_Slider lists the default branch's commits newest first;
 * picking one returns its files and the enemies of the nearest State_Snapshot at or before it;
 * snapshots follow enemy changes at the head; a Crypt the Player can't read is refused the same
 * way as one that doesn't exist, without naming it.
 */

const DB_URL = process.env.TEST_DATABASE_URL;
const WEB_REPO = { id: 7001, name: "spellbook-web", fullName: "crypt-keepers/spellbook-web", defaultBranch: "main", private: true };
const TEST_FILE = "src/lib/brew.test.ts";
const TEST_ID = `${TEST_FILE} > brew > steeps for three minutes`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type View = Extract<Notify, { kind: "replay:view" }>;
type List = Extract<Notify, { kind: "replay:list" }>;

describe.skipIf(!DB_URL)("History_Replay (database)", () => {
  const h = new Harness();
  let mira = "";
  let m: Client;
  let token = "";
  let commits: CommitInfo[] = [];

  const list = async (c: Client, repo: string): Promise<List> => {
    c.notes = [];
    c.act({ type: "replay:open", repo });
    await c.until(() => !!c.last("replay:list"), 5000, `replay:list ${repo}`);
    return c.last("replay:list")!;
  };
  const view = async (sha: string): Promise<View> => {
    m.notes = [];
    m.act({ type: "replay:pick", repo: "spellbook-web", sha });
    await m.until(() => !!m.last("replay:view") || m.notes.some((n) => n.kind === "toast" && n.icon === "door"), 5000, `replay:view ${sha}`);
    const v = m.last("replay:view");
    if (!v) throw new Error(`no view: ${JSON.stringify(m.notes)}`);
    return v;
  };
  const headSnapshot = async () => {
    const repo = await h.db.repo.findUnique({ where: { id: 7001 } });
    return repo?.headSha ? h.db.cryptSnapshot.findUnique({ where: { repoId_commitSha: { repoId: 7001, commitSha: repo.headSha } } }) : null;
  };

  beforeAll(async () => {
    await h.start(DB_URL!);
    mira = await h.signIn("mira");
    token = await h.repoToken(mira);
    m = h.client(mira);
    await m.open();
    await m.goto("crypt:spellbook-web", { type: "travel", to: { kind: "crypt", id: "spellbook-web" } });
  }, slow(30_000));

  afterAll(async () => {
    m?.close();
    await h.stop();
  });

  it("opening the History_Slider lists the default branch's commits, newest first, with dates and first-line messages", async () => {
    const l = await list(m, "spellbook-web");
    commits = l.commits;
    expect(l.repo).toBe("spellbook-web");
    expect(commits.length).toBeGreaterThanOrEqual(12);
    for (let k = 1; k < commits.length; k++) expect(commits[k]!.date).toBeLessThan(commits[k - 1]!.date);
    for (const c of commits) {
      expect(c.sha).toMatch(/^[0-9a-f]{40}$/);
      expect(c.message.length).toBeGreaterThan(0);
      expect(c.message).not.toContain("\n");
    }
    // The newest is the head the Crypt was built from.
    const repo = await h.db.repo.findUnique({ where: { id: 7001 } });
    expect(repo?.headSha).toBe(commits[0]!.sha);
    expect(commits.at(-1)!.message).toBe("Initial commit");
  });

  it("picking a commit returns its file tree from the history; with no snapshot at or before it, the structure alone", async () => {
    const history = h.gh.history(4242, WEB_REPO);
    const k = commits.length - 2;
    const v = await view(commits[k]!.sha);
    expect(v.sha).toBe(commits[k]!.sha);
    expect(v.date).toBe(commits[k]!.date);
    expect(v.message).toBe(commits[k]!.message);
    expect(v.files).toEqual(history[k]!.files);
    expect(v.files.length).toBeLessThan(history[0]!.files.length);
    for (const f of v.files) expect(f.lastModified).toBeLessThanOrEqual(v.date);
    expect(v.enemies).toBeUndefined();
    expect(v.snapshotSha).toBeUndefined();
  });

  it("the head's State_Snapshot is recorded when enemies change, and picking the head shows it", async () => {
    const res = await h.post("/api/test-runs", token, {
      repo: "crypt-keepers/spellbook-web",
      runId: "replay-run-1",
      commitSha: "a".repeat(40),
      runAt: Date.now(),
      testFiles: [TEST_FILE],
      results: [{ testId: TEST_ID, testFile: TEST_FILE, status: "fail", failureMessage: "AssertionError: expected 120 to be 180" }],
    });
    expect([200, 202]).toContain(res.status);
    const end = Date.now() + 5000;
    for (;;) {
      const snap = await headSnapshot();
      const ghosts = (snap?.enemies as { ghosts?: { testId: string }[] } | undefined)?.ghosts ?? [];
      if (ghosts.some((g) => g.testId === TEST_ID)) break;
      if (Date.now() > end) throw new Error(`no snapshot with the Ghost: ${JSON.stringify(snap?.enemies)}`);
      await sleep(100);
    }
    const v = await view(commits[0]!.sha);
    expect(v.snapshotSha).toBe(commits[0]!.sha);
    expect(v.enemies!.ghosts.map((g) => g.testId)).toContain(TEST_ID);
    // The open issues the fixture imported are Gremlins of the same snapshot.
    expect(v.enemies!.gremlins.map((g) => g.number)).toEqual(expect.arrayContaining([12, 15]));
    // Claims aren't part of the enemy set.
    expect(JSON.stringify(v.enemies)).not.toContain("claimant");
  });

  it("an older commit shows the nearest State_Snapshot at or before it", async () => {
    const older = commits[8]!.sha;
    const enemies = { ghosts: [{ testId: "src/lib/brew.test.ts > brew > old ghost", testFile: "src/lib/brew.test.ts", message: "boo" }], gremlins: [], spikes: [{ file: "src/lib/brew.ts", errors: 2 }], liches: [] };
    await h.db.cryptSnapshot.create({ data: { repoId: 7001, commitSha: older, enemies } });
    const v = await view(commits[5]!.sha);
    expect(v.snapshotSha).toBe(older);
    expect(v.enemies).toEqual(enemies);
    const exact = await view(older);
    expect(exact.snapshotSha).toBe(older);
    const oldest = await view(commits[10]!.sha);
    expect(oldest.enemies).toBeUndefined();
  });

  it("a Crypt the Player can't read is refused the same way as one that doesn't exist, and nothing names it", async () => {
    const hidden = await list(m, "grimoire-api");
    const hiddenToast = m.last("toast");
    const missing = await list(m, "no-such-crypt");
    const missingToast = m.last("toast");
    expect(hidden.commits).toEqual([]);
    expect(missing.commits).toEqual([]);
    expect(hiddenToast?.text).toBe(missingToast?.text);
    m.notes = [];
    m.act({ type: "replay:pick", repo: "warden", sha: commits[0]!.sha });
    await m.until(() => !!m.last("replay:list"), 5000, "refusal");
    await sleep(200);
    expect(m.last("replay:view")).toBeUndefined();
    expect(JSON.stringify(m.notes)).not.toMatch(/crypt-keepers\/(warden|grimoire-api)/);
  });

  it("an invalid commit SHA changes nothing", async () => {
    m.notes = [];
    m.act({ type: "replay:pick", repo: "spellbook-web", sha: "--upload-pack=evil" });
    await m.until(() => !!m.last("error"), 3000, "invalid_payload");
    expect(m.last("error")?.code).toBe("invalid_payload");
    expect(m.last("replay:view")).toBeUndefined();
  });
});
