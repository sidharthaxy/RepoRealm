import { describe, expect, it } from "vitest";
import { canPostNotice, type AccessFacts } from "../src/access.ts";
import { CONFIG } from "../src/config.ts";
import { digest, ghostNews, gremlinNews, inCrierWindow, quietDigest, type CrierEvent } from "../src/domain/crier.ts";
import { NO_CREATURES } from "../src/domain/creatures.ts";
import { RequestSchema } from "../src/schemas.ts";
import { RealmSim } from "../src/sim/realm.ts";
import type { WorldDef, WorldGuild } from "../src/sim/world.ts";

/** Task 4.1: the Town Crier's digest (Requirements 46.1, 46.2). */

const NOW = 1_800_000_000_000;
const H = 3_600_000;
const W = CONFIG.crierWindowMs;
const ev = (repo: string, kind: CrierEvent["kind"], hoursAgo: number): CrierEvent => ({ repo, kind, at: NOW - hoursAgo * H });
const of = (events: CrierEvent[], repos: string[], now = NOW) => digest({ events, repos, creatures: () => NO_CREATURES, now, windowMs: W });

describe("digest", () => {
  it("counts the window's events of the given repositories by kind", () => {
    const events = [ev("a", "ghost-risen", 1), ev("a", "ghost-risen", 23.9), ev("a", "ghost-risen", 24), ev("a", "ghost-banished", 2), ev("b", "gremlin-opened", 3), ev("b", "gremlin-closed", 3), ev("a", "lich-summoned", 4), ev("a", "lich-defeated", 0), ev("c", "ghost-risen", 1), ev("a", "ghost-risen", -1)];
    expect(of(events, ["a", "b"])).toEqual({ ghostsRisen: 2, ghostsBanished: 1, gremlinsOpened: 1, gremlinsClosed: 1, lichesSummoned: 1, lichesDefeated: 1, horsemen: 0, mummies: 0, banshees: 0 });
    expect(quietDigest(of(events, []))).toBe(true);
    expect(quietDigest(of(events, ["a"], NOW + 48 * H))).toBe(true);
    // A repository named twice counts once.
    expect(of(events, ["a", "a"])).toEqual(of(events, ["a"]));
  });

  it("adds the creatures present now", () => {
    const c = { horsemen: [{ pr: 1, title: "Ada's PR", url: "u" }], mummies: [{ pr: 2, title: "t", url: "u" }, { pr: 3, title: "t", url: "u" }], banshee: true };
    const d = digest({ events: [], repos: ["a", "b"], creatures: (r) => (r === "a" ? c : NO_CREATURES), now: NOW, windowMs: W });
    expect(d).toMatchObject({ horsemen: 1, mummies: 2, banshees: 1 });
    expect(Object.values(d).every((v) => typeof v === "number")).toBe(true);
  });

  it("the window is open at its start and closed at now", () => {
    expect([inCrierWindow(NOW, NOW, W), inCrierWindow(NOW - W, NOW, W), inCrierWindow(NOW - W + 1, NOW, W), inCrierWindow(NOW + 1, NOW, W)]).toEqual([true, false, true, false]);
  });

  it("news of an old issue imported today is old news", () => {
    const issue = { number: 1, title: "t", state: "open" as const, labels: [], roomHint: "", url: "", version: "", updatedAt: NOW - 90 * 24 * H };
    expect(gremlinNews("a", { opened: [issue], closed: [] }, NOW)).toEqual([{ repo: "a", kind: "gremlin-opened", at: issue.updatedAt }]);
    expect(ghostNews("a", { risen: [], banished: [] }, NOW)).toEqual([]);
  });
});

describe("in the world", () => {
  const guild = (id: string, over: Partial<WorldGuild> = {}): WorldGuild => ({ id, name: id.toUpperCase(), color: "#fff", emblem: 1, foyer: "open", repos: [], motto: "", trophies: [], slack: "", ...over });
  const repo = (name: string) => ({ name, fullName: `o/${name}`, color: "#fff", files: [{ path: "a.ts", bytes: 9, lastModified: NOW }], at: NOW });
  const world = (): WorldDef => ({ realmId: "gh-1", name: "R", isDemo: false, guilds: [guild("ops", { repos: ["infra"] }), guild("web", { repos: ["altar", "hush"] }), guild("cabal", { secret: true, repos: ["altar"] })], repos: { altar: repo("altar"), hush: repo("hush"), infra: repo("infra") }, people: [] });
  function sim() {
    let now = NOW;
    const s = new RealmSim({ world: world(), clock: () => now });
    s.join({ id: "a", name: "Ada Lovelace", guild: "web", isGuest: false, readable: ["altar"] });
    s.drain();
    return { s, later: (h: number) => (now += h * H) };
  }
  const ghost = (id: string) => ({ testId: id, testFile: "a.test.ts", message: "boom", claimantId: "a" });

  it("tells each visible Guild's news over the repositories the viewer can read, theirs first", () => {
    const { s } = sim();
    s.setRepoGhosts("altar", [ghost("t1")], { risen: [ghost("t1"), ghost("t2")], banished: [ghost("t3")] });
    s.setRepoGhosts("hush", [ghost("t9")], { risen: [ghost("t9")], banished: [] });
    const r = s.request("a", { kind: "crier" })!;
    expect(r.map((g) => [g.guildId, g.mine])).toEqual([["web", true]]);
    expect(r[0]!.digest).toMatchObject({ ghostsRisen: 2, ghostsBanished: 1 });
    expect(JSON.stringify(r)).not.toMatch(/Ada|hush|t1|cabal|CABAL/);
  });

  it("forgets after a day, and takes stored news on load", () => {
    const { s, later } = sim();
    s.loadCrier([ev("altar", "lich-defeated", 5), ev("infra", "ghost-risen", 1)]);
    expect(s.request("a", { kind: "crier" })![0]!.digest.lichesDefeated).toBe(1);
    later(20);
    expect(s.request("a", { kind: "crier" })![0]!.digest.lichesDefeated).toBe(0);
  });

  it("is a valid request, and the Demo_Realm has news and adds the demo guide's", () => {
    expect(RequestSchema.safeParse({ kind: "crier" }).success).toBe(true);
    const d = new RealmSim({});
    d.join({ id: "me", name: "Me", guild: "frontend", isGuest: true });
    const mine = () => d.request("me", { kind: "crier" })![0]!;
    expect(mine()).toMatchObject({ guildId: "frontend", mine: true, digest: { ghostsRisen: 4, ghostsBanished: 2, lichesSummoned: 1, horsemen: 1, mummies: 1, banshees: 1 } });
    d.ingestTestRun({ repo: "hollowmere-web", testFiles: ["src/lib/brew.test.ts"], results: [{ testId: "src/lib/brew.test.ts > x", testFile: "src/lib/brew.test.ts", status: "fail", message: "no" }] });
    expect(mine().digest.ghostsRisen).toBe(5);
  });
});

describe("posting a note", () => {
  const facts = (over: Partial<AccessFacts> = {}): AccessFacts => ({ isGuest: false, realmIsDemo: false, realmMember: true, guildsOf: new Set(["web"]), readableRepos: new Set(), foyer: { ops: "open" }, admittedByKnock: new Set(["ops"]), ...over });
  it("is for a Guild's members: not visitors, guests, or people outside the Realm", () => {
    expect(canPostNotice(facts(), "web")).toBe(true);
    expect(canPostNotice(facts(), "ops")).toBe(false);
    expect(canPostNotice(facts({ isGuest: true }), "web")).toBe(false);
    expect(canPostNotice(facts({ realmMember: false }), "web")).toBe(false);
  });
});
