import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { commitList, demoSnapshots, generateHistory } from "../src/demo/history.ts";
import { DEMO_NOW, REPOS } from "../src/demo/data.ts";
import type { GhostRec } from "../src/domain/ghosts.ts";
import type { IssueRec } from "../src/domain/gremlins.ts";
import type { PrRec } from "../src/domain/lich.ts";
import type { Entity } from "../src/entities.ts";
import { findRoomForFile, generateCryptLayout } from "../src/layout/crypt.ts";
import { cryptLayout, enemiesFromState, nearestSnapshot, replayEntities, sortEnemies } from "../src/layout/replay.ts";
import type { Notify, ReplayEnemies } from "../src/protocol.ts";
import { ClientActionSchema } from "../src/schemas.ts";
import { RealmSim } from "../src/sim/realm.ts";
import type { WorldDef } from "../src/sim/world.ts";
import type { AreaLayout, RepoFile } from "../src/types.ts";

/**
 * Property 14: History_Replay is the live generator at a past time.
 * Validates: Requirements 34.2, 34.3
 */

const AT = Date.UTC(2026, 10, 1);
const DAY = 86_400_000;

const segment = fc.constantFrom("src", "lib", "components", "routes", "utils", "tests", "api", "ui", "hooks", "db", "a", "b");
const fileName = fc.constantFrom("index.ts", "brew.ts", "brew.test.ts", "App.tsx", "README.md", "util.ts", "spec.ts", "big.json");
const repoFile: fc.Arbitrary<RepoFile> = fc
  .record({ dirs: fc.array(segment, { minLength: 0, maxLength: 5 }), name: fileName, bytes: fc.integer({ min: 0, max: 40_000 }), ageDays: fc.integer({ min: 0, max: 400 }) })
  .map(({ dirs, name, bytes, ageDays }) => ({ path: [...dirs, name].join("/"), bytes, lastModified: AT - ageDays * DAY }));
const fileTree = fc.uniqueArray(repoFile, { minLength: 1, maxLength: 50, selector: (f) => f.path });
const repoName = fc.stringMatching(/^[a-z][a-z0-9-]{0,14}$/);
/** A commit date from 200 days before the trees were read to the day they were. */
const commitDate = fc.integer({ min: AT - 200 * DAY, max: AT });

/** A file list and enemies that point into it (and some that point nowhere). */
const scene = fileTree.chain((files) => {
  const paths = files.map((f) => f.path);
  const anyPath = fc.oneof(fc.constantFrom(...paths), fc.constantFrom("gone/away.ts", "README.md"));
  const dir = fc.oneof(anyPath.map((p) => p.split("/").slice(0, -1).join("/")), fc.constant(""), fc.constant("nowhere/at/all"));
  const ghost = fc.record({ file: anyPath, name: fc.stringMatching(/^[a-z]{1,8}$/) }).map(({ file, name }) => ({ testId: `${file} > ${name}`, testFile: file, message: "boom" }));
  return fc.record({
    files: fc.constant(files),
    enemies: fc.record({
      ghosts: fc.uniqueArray(ghost, { maxLength: 8, selector: (g) => g.testId }),
      gremlins: fc.uniqueArray(fc.record({ number: fc.integer({ min: 1, max: 999 }), title: fc.constant<string>("bug"), labels: fc.constant<string[]>(["bug"]), room: dir }), { maxLength: 6, selector: (g) => g.number }),
      spikes: fc.uniqueArray(fc.record({ file: anyPath, errors: fc.integer({ min: 1, max: 6 }) }), { maxLength: 6, selector: (s) => s.file }),
      liches: fc.uniqueArray(fc.record({ pr: fc.integer({ min: 1, max: 99 }), title: fc.constant<string>("raid"), hp: fc.integer({ min: 1, max: 6 }), maxHp: fc.constant(6) }), { maxLength: 3, selector: (l) => l.pr }),
    }),
  });
});

function inRoom(layout: AreaLayout, roomId: string, x: number, y: number): boolean {
  const r = layout.rooms.find((q) => q.id === roomId);
  return !!r && x >= r.i && x < r.i + r.w && y >= r.j && y < r.j + r.d;
}

const shuffle = <T>(xs: T[], seed: number): T[] => [...xs].map((x, k) => ({ x, k: (k * 7919 + seed) % 104729 })).sort((a, b) => a.k - b.k).map((v) => v.x);

describe("Property 14: History_Replay is the live generator at a past time", () => {
  it("the replay layout for any file list and commit date is the Requirement 4 generator's, with the chest made an entity", () => {
    fc.assert(
      fc.property(repoName, fileTree, commitDate, (repo, files, date) => {
        const g = generateCryptLayout({ repo, files, at: date });
        const r = cryptLayout({ repo, files, at: date });
        const chest = g.props.find((p) => p.kind === "chest");
        expect(r.layout).toEqual({ ...g, props: g.props.filter((p) => p !== chest) });
        expect(r.chest).toEqual(chest ? { x: chest.i + 0.5, y: chest.j + 0.5 } : null);
        // Gravestones are relative to the commit's date, not to now.
        const stale = files.filter((f) => f.lastModified < date - 90 * DAY).length;
        if (stale === 0) expect(r.layout.props.some((p) => p.kind === "grave")).toBe(false);
      }),
      { numRuns: 150 },
    );
  });

  it("replayEntities places every enemy in the Room its file maps to, the same way whatever the order", () => {
    fc.assert(
      fc.property(repoName, scene, commitDate, fc.nat(), (repo, { files, enemies }, date, seed) => {
        const { layout } = cryptLayout({ repo, files, at: date });
        const a = replayEntities(layout, enemies);
        const lobby = layout.rooms.find((x) => x.id === "")!.id;
        expect(a.ghosts.length).toBe(enemies.ghosts.length);
        for (const g of a.ghosts) {
          expect(g.room).toBe(findRoomForFile(layout.rooms, g.testFile)?.id ?? lobby);
          expect(inRoom(layout, g.room, g.x, g.y)).toBe(true);
        }
        for (const s of a.spikes) {
          expect(s.room).toBe(findRoomForFile(layout.rooms, s.file)?.id ?? lobby);
          expect(inRoom(layout, s.room, s.x, s.y)).toBe(true);
        }
        expect(a.spikes.length).toBe(enemies.spikes.reduce((n, s) => n + Math.min(3, s.errors), 0));
        for (const m of a.gremlins) {
          const named = enemies.gremlins.find((x) => x.number === m.number)!.room;
          const want = layout.rooms.find((r) => r.id === named) ?? findRoomForFile(layout.rooms, `${named}/_`);
          expect(m.room).toBe(want?.id ?? lobby);
          expect(inRoom(layout, m.room, m.x, m.y)).toBe(true);
        }
        expect(a.liches.map((l) => l.pr)).toEqual(enemies.liches.map((l) => l.pr).sort((x, y) => x - y));
        // Deterministic, and independent of the order enemies arrive in.
        const shuffled: ReplayEnemies = { ghosts: shuffle(enemies.ghosts, seed), gremlins: shuffle(enemies.gremlins, seed), spikes: shuffle(enemies.spikes, seed), liches: shuffle(enemies.liches, seed) };
        expect(replayEntities(layout, shuffled)).toEqual(a);
        expect(replayEntities(cryptLayout({ repo, files, at: date }).layout, enemies)).toEqual(a);
      }),
      { numRuns: 150 },
    );
  });

  it("replaying the current head with the current enemies gives the live Crypt's layout and enemy Rooms", () => {
    fc.assert(
      fc.property(scene, fc.nat(), (s, seed) => {
        const repo = "spellbook";
        const world: WorldDef = {
          realmId: "gh-1",
          name: "Crypt Keepers",
          isDemo: false,
          guilds: [{ id: "web", name: "Web", color: "#4aa0ff", emblem: 1, foyer: "open", repos: [repo], motto: "", trophies: [], slack: "" }],
          repos: { [repo]: { name: repo, fullName: `crypt-keepers/${repo}`, color: "#4aa0ff", files: s.files, at: AT } },
          people: [],
        };
        const sim = new RealmSim({ world });
        const ghosts: GhostRec[] = shuffle(s.enemies.ghosts, seed).map((g) => ({ ...g }));
        const issues: IssueRec[] = shuffle(s.enemies.gremlins, seed).map((g) => ({ number: g.number, title: g.title, state: "open", labels: g.labels, roomHint: g.room, url: "", updatedAt: 1, version: "v" }));
        const lint = shuffle(s.enemies.spikes, seed).map((x) => ({ filePath: x.file, errorCount: x.errors, runAt: 1, runId: "r" }));
        const liches: PrRec[] = shuffle(s.enemies.liches, seed).map((l) => ({ number: l.pr, title: l.title, state: "open", toDefault: true, headSha: "", url: "", updatedAt: 1, version: "v", failing: null, hp: l.hp, maxHp: l.maxHp, status: "active" }));
        sim.setRepoGhosts(repo, ghosts);
        sim.setRepoIssues(repo, issues);
        sim.setRepoSpikes(repo, lint);
        sim.setRepoLiches(repo, liches);
        const live = sim.area(`crypt:${repo}`);
        // What the host records as the head's State_Snapshot, replayed at the head's time.
        const snapshot = enemiesFromState({ ghosts, issues, lint, liches });
        const { layout } = cryptLayout({ repo, files: s.files, at: AT });
        expect(layout).toEqual(live.layout);
        const replay = replayEntities(layout, snapshot);
        const where = (es: Iterable<Entity>) =>
          [...es]
            .filter((e) => e.kind === "ghost" || e.kind === "gremlin" || e.kind === "spike" || e.kind === "lich")
            .map((e) => ({ id: e.id, room: "room" in e ? e.room : "vault", x: e.x, y: e.y }))
            .sort((a, b) => (a.id < b.id ? -1 : 1));
        expect(where([...replay.ghosts, ...replay.gremlins, ...replay.spikes, ...replay.liches])).toEqual(where(live.entities.values()));
        // The snapshot is the canonical enemy set: the live realm state gives the same one.
        expect(sortEnemies(snapshot)).toEqual(snapshot);
      }),
      { numRuns: 60 },
    );
  });

  it("the nearest State_Snapshot is the selected commit's or the closest older one, else none", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 30 }), fc.array(fc.boolean(), { minLength: 30, maxLength: 30 }), fc.nat(29), (n, has, pick) => {
        const commits = Array.from({ length: n }, (_, k) => ({ sha: k.toString(16).padStart(40, "0"), date: AT - k * DAY, message: `c${k}` }));
        const k = pick % n;
        const got = nearestSnapshot(commits, (sha) => has[parseInt(sha, 16)]!, commits[k]!.sha);
        const want = commits.slice(k).find((c) => has[parseInt(c.sha, 16)]);
        expect(got).toBe(want?.sha ?? null);
      }),
    );
  });
});

describe("demo history (Requirement 34.7)", () => {
  const web = generateHistory({ repo: "hollowmere-web", files: REPOS["hollowmere-web"]!, now: DEMO_NOW, count: 14 });

  it("has at least 12 commits of hollowmere-web going back weeks, newest first, whose file lists grow", () => {
    expect(web.length).toBeGreaterThanOrEqual(12);
    expect(web[0]!.date).toBe(DEMO_NOW);
    expect(DEMO_NOW - web.at(-1)!.date).toBeGreaterThan(14 * DAY);
    expect(web[0]!.files).toEqual(REPOS["hollowmere-web"]!.map((f) => ({ ...f })).sort((a, b) => (a.path < b.path ? -1 : 1)));
    for (let k = 1; k < web.length; k++) {
      expect(web[k]!.date).toBeLessThan(web[k - 1]!.date);
      const newer = new Set(web[k - 1]!.files.map((f) => f.path));
      expect(web[k]!.files.length).toBeLessThanOrEqual(web[k - 1]!.files.length);
      for (const f of web[k]!.files) {
        expect(newer.has(f.path)).toBe(true);
        expect(f.lastModified).toBeLessThanOrEqual(web[k]!.date);
      }
    }
    expect(web.at(-1)!.files.length).toBeLessThan(web[0]!.files.length / 2);
    expect(new Set(web.map((c) => c.sha)).size).toBe(web.length);
    for (const c of web) expect(c.sha).toMatch(/^[0-9a-f]{40}$/);
    expect(web.at(-1)!.message).toBe("Initial commit");
    // Older commits have fewer Rooms.
    const rooms = (k: number) => generateCryptLayout({ repo: "hollowmere-web", files: web[k]!.files, at: web[k]!.date }).rooms.length;
    expect(rooms(web.length - 1)).toBeLessThan(rooms(0));
  });

  it("is deterministic, and commitList lists it without file trees", () => {
    expect(generateHistory({ repo: "hollowmere-web", files: [...REPOS["hollowmere-web"]!].reverse(), now: DEMO_NOW, count: 14 })).toEqual(web);
    expect(commitList(web, 5)).toEqual(web.slice(0, 5).map(({ sha, date, message }) => ({ sha, date, message })));
  });

  it("snapshots older commits with different Ghost and Gremlin sets, only for files each commit has", () => {
    const base: ReplayEnemies = { ghosts: [{ testId: "src/lib/brew.test.ts > x", testFile: "src/lib/brew.test.ts", message: "m" }], gremlins: [{ number: 13, title: "t", labels: [], room: "src/routes" }], spikes: [{ file: "src/lib/brew.ts", errors: 1 }], liches: [] };
    const snaps = demoSnapshots("hollowmere-web", web, base);
    expect(snaps.size).toBeGreaterThanOrEqual(5);
    const sets = new Set([...snaps.values()].map((e) => JSON.stringify([e.ghosts.map((g) => g.testId), e.gremlins.map((g) => g.number)])));
    expect(sets.size).toBeGreaterThan(2);
    for (const [sha, e] of snaps) {
      const c = web.find((x) => x.sha === sha)!;
      const paths = new Set(c.files.map((f) => f.path));
      for (const g of e.ghosts) expect(paths.has(g.testFile)).toBe(true);
      for (const s of e.spikes) expect(paths.has(s.file)).toBe(true);
    }
    expect(demoSnapshots("hollowmere-web", web, base)).toEqual(snaps);
  });
});

describe("History_Replay in the Demo_Realm simulation", () => {
  const notes = (sim: RealmSim, id: string): Notify[] => sim.outbox.splice(0).flatMap((o) => (o.to === "player" && o.id === id ? [o.notify] : []));

  it("lists hollowmere-web's history to the asking Guest only, and shows a commit with its snapshot or the structure alone", () => {
    const sim = new RealmSim();
    sim.join({ id: "guest-1", name: "Soul", guild: "frontend", isGuest: true });
    sim.join({ id: "guest-2", name: "Other", guild: "frontend", isGuest: true });
    sim.outbox.splice(0);
    sim.act("guest-1", { type: "replay:open", repo: "hollowmere-web" });
    const out = sim.outbox.splice(0);
    expect(out.every((o) => o.to === "player" && o.id === "guest-1")).toBe(true);
    const list = out.map((o) => (o.to === "player" ? o.notify : null)).find((n) => n?.kind === "replay:list");
    if (list?.kind !== "replay:list") throw new Error("no list");
    expect(list.commits.length).toBeGreaterThanOrEqual(12);
    const view = (sha: string) => {
      sim.act("guest-1", { type: "replay:pick", repo: "hollowmere-web", sha });
      const v = notes(sim, "guest-1").find((n) => n.kind === "replay:view");
      if (v?.kind !== "replay:view") throw new Error("no view");
      return v;
    };
    // The head: the live Crypt's files and the enemies standing in it now.
    const head = view(list.commits[0]!.sha);
    expect(head.snapshotSha).toBe(list.commits[0]!.sha);
    expect(head.files.length).toBe(REPOS["hollowmere-web"]!.length);
    expect(head.enemies!.ghosts.length).toBeGreaterThan(0);
    // An older commit with a recorded snapshot, one that borrows the next older snapshot, and the oldest with none.
    expect(view(list.commits[1]!.sha).snapshotSha).toBe(list.commits[1]!.sha);
    expect(view(list.commits[3]!.sha).snapshotSha).toBe(list.commits[4]!.sha);
    const oldest = view(list.commits.at(-1)!.sha);
    expect(oldest.enemies).toBeUndefined();
    expect(oldest.files.length).toBeLessThan(head.files.length);
  });

  it("refuses a Crypt that doesn't exist with an empty list and no view", () => {
    const sim = new RealmSim();
    sim.join({ id: "guest-1", name: "Soul", guild: "frontend", isGuest: true });
    sim.outbox.splice(0);
    sim.act("guest-1", { type: "replay:open", repo: "no-such-crypt" });
    sim.act("guest-1", { type: "replay:pick", repo: "no-such-crypt", sha: "a".repeat(40) });
    const n = notes(sim, "guest-1");
    expect(n.filter((x) => x.kind === "replay:list").every((x) => x.kind === "replay:list" && x.commits.length === 0)).toBe(true);
    expect(n.some((x) => x.kind === "replay:view")).toBe(false);
  });

  it("sends a persistent Realm's request to the host only for a Crypt the Player can read", () => {
    const repo = "spellbook";
    const world: WorldDef = {
      realmId: "gh-1",
      name: "Crypt Keepers",
      isDemo: false,
      guilds: [{ id: "web", name: "Web", color: "#4aa0ff", emblem: 1, foyer: "open", repos: [repo, "secret"], motto: "", trophies: [], slack: "" }],
      repos: { [repo]: { name: repo, fullName: `o/${repo}`, color: "#fff", files: [{ path: "a.ts", bytes: 1, lastModified: AT }], at: AT }, secret: { name: "secret", fullName: "o/secret", color: "#fff", files: [{ path: "b.ts", bytes: 1, lastModified: AT }], at: AT } },
      people: [],
    };
    const sim = new RealmSim({ world });
    sim.join({ id: "mira", name: "Mira", guild: "web", readable: [repo], isGuest: false });
    sim.outbox.splice(0);
    sim.act("mira", { type: "replay:open", repo });
    sim.act("mira", { type: "replay:pick", repo, sha: "b".repeat(40) });
    sim.act("mira", { type: "replay:open", repo: "secret" });
    const host = sim.outbox.flatMap((o) => (o.to === "host" ? [o.event] : []));
    expect(host).toEqual([
      { kind: "replay-open", playerId: "mira", repo },
      { kind: "replay-pick", playerId: "mira", repo, sha: "b".repeat(40) },
    ]);
  });

  it("validates replay actions", () => {
    expect(ClientActionSchema.safeParse({ type: "replay:pick", repo: "x", sha: "abc1234" }).success).toBe(true);
    expect(ClientActionSchema.safeParse({ type: "replay:pick", repo: "x", sha: "--exec=boom" }).success).toBe(false);
    expect(ClientActionSchema.safeParse({ type: "replay:open", repo: "" }).success).toBe(false);
    expect(ClientActionSchema.safeParse({ type: "replay:close" }).success).toBe(true);
  });
});
