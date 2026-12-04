import { describe, expect, it } from "vitest";
import { applyPullFact, applyReview, applySuite, creaturesAt, EMPTY_CREATURES, type CreatureFacts, type PullFactEvent } from "../src/domain/creatures.ts";
import { CreatureFactsSchema, GitHubWebhookSchema } from "../src/schemas.ts";
import { RealmSim } from "../src/sim/realm.ts";

/** Task 3.1: creature facts and the creatures they make (Requirement 43). */

const H = 3_600_000;
const T0 = 1_800_000_000_000;
const pull = (over: Partial<PullFactEvent> = {}): PullFactEvent => ({ number: 7, title: "Add lanterns", url: "https://github.com/o/r/pull/7", author: "ada", open: true, draft: false, createdAt: T0, updatedAt: T0, ...over });
const facts = (...es: PullFactEvent[]) => es.reduce(applyPullFact, EMPTY_CREATURES);
/** With a 72-hour review period, to check the timing rules. */
const horsemen = (s: CreatureFacts, hours: number) => creaturesAt(s, T0 + hours * H, { reviewPeriodMs: 72 * H }).horsemen.map((x) => x.pr);

describe("a Headless_Horseman", () => {
  it("by default comes as soon as a pull request waits for review, so new ones show", () => {
    const s = facts(pull());
    expect(creaturesAt(s, T0).horsemen.map((x) => x.pr)).toEqual([7]);
    expect(creaturesAt(facts(pull({ draft: true })), T0).horsemen).toEqual([]);
    expect(creaturesAt(applyReview(s, { number: 7, submittedAt: T0 + 1 }), T0 + 2).horsemen).toEqual([]);
  });

  it("comes after the review period, not before", () => {
    const s = facts(pull());
    expect(horsemen(s, 71.99)).toEqual([]);
    expect(horsemen(s, 72)).toEqual([7]);
    expect(creaturesAt(s, T0 + H, { reviewPeriodMs: H }).horsemen).toEqual([{ pr: 7, title: "Add lanterns", url: "https://github.com/o/r/pull/7" }]);
  });

  it("leaves when reviewed, turned into a draft, closed, or merged", () => {
    const s = facts(pull());
    expect(horsemen(applyReview(s, { number: 7, submittedAt: T0 + 80 * H }), 100)).toEqual([]);
    expect(horsemen(applyPullFact(s, pull({ draft: true, updatedAt: T0 + H })), 100)).toEqual([]);
    expect(horsemen(applyPullFact(s, pull({ open: false, updatedAt: T0 + H })), 100)).toEqual([]);
  });

  it("counts from the last time it was marked ready, and an older review doesn't count", () => {
    let s = facts(pull({ draft: true }), pull({ updatedAt: T0 + 50 * H, markedReady: true }));
    expect(horsemen(s, 100)).toEqual([]);
    expect(horsemen(s, 122)).toEqual([7]);
    s = applyReview(s, { number: 7, submittedAt: T0 + 10 * H });
    expect(horsemen(s, 122)).toEqual([7]);
    expect(horsemen(applyReview(s, { number: 7, submittedAt: T0 + 60 * H }), 122)).toEqual([]);
  });
});

describe("facts", () => {
  it("come out the same for every delivery order", () => {
    const steps: ((s: CreatureFacts) => CreatureFacts)[] = [
      (s) => applyPullFact(s, pull({ draft: true })),
      (s) => applyPullFact(s, pull({ updatedAt: T0 + 5 * H, markedReady: true })),
      (s) => applyPullFact(s, pull({ title: "Add more lanterns", updatedAt: T0 + 6 * H })),
      (s) => applyReview(s, { number: 7, submittedAt: T0 + 2 * H }),
      (s) => applyReview(s, { number: 7, submittedAt: T0 + 1 * H }),
    ];
    const orders = (xs: number[]): number[][] => (xs.length < 2 ? [xs] : xs.flatMap((x, i) => orders([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r])));
    const all = new Set(orders([0, 1, 2, 3, 4]).map((o) => JSON.stringify(Object.entries(o.reduce((s, k) => steps[k]!(s), EMPTY_CREATURES).pulls[7]!).sort())));
    expect(all.size).toBe(1);
    expect([...all][0]).toContain("Add more lanterns");
  });

  it("don't change for a repeated or an older event", () => {
    const s = facts(pull({ updatedAt: T0 + H }));
    expect(applyPullFact(s, pull({ updatedAt: T0 + H }))).toBe(s);
    expect(applyPullFact(s, pull({ title: "old", open: false }))).toBe(s);
    const r = applyReview(s, { number: 7, submittedAt: T0 + H });
    expect(applyReview(r, { number: 7, submittedAt: T0 })).toBe(r);
  });

  it("keep a review that arrived before its pull request, without showing anything", () => {
    const s = applyReview(EMPTY_CREATURES, { number: 7, submittedAt: T0 + H });
    expect(creaturesAt(s, T0 + 500 * H)).toEqual({ horsemen: [], mummies: [], banshee: false });
    expect(horsemen(applyPullFact(s, pull()), 100)).toEqual([]);
  });

  it("stay small: old closed pull requests are forgotten, open ones never", () => {
    let s = facts(pull({ number: 1 }));
    for (let n = 2; n < 400; n++) s = applyPullFact(s, pull({ number: n, open: false, updatedAt: T0 + n }));
    expect(Object.keys(s.pulls)).toHaveLength(201);
    expect(s.pulls[1]!.open).toBe(true);
    expect(s.pulls[399]).toBeDefined();
  });

  it("survive storage", () => {
    const s = applySuite(applyReview(facts(pull(), pull({ number: 9, author: "dependabot[bot]" })), { number: 7, submittedAt: T0 }), { id: 1, at: T0, conclusion: "failure" });
    expect(CreatureFactsSchema.parse(JSON.parse(JSON.stringify(s)))).toEqual(JSON.parse(JSON.stringify(s)));
    expect(CreatureFactsSchema.safeParse({ pulls: { x: 1 } }).success).toBe(false);
  });
});

describe("a Mummy", () => {
  it("stands for each open pull request of a dependency bot", () => {
    const s = facts(pull({ number: 1, author: "dependabot[bot]" }), pull({ number: 2, author: "renovate[bot]", draft: true }), pull({ number: 3, author: "dependabot" }), pull({ number: 4, author: "dependabot[bot]", open: false }));
    expect(creaturesAt(s, T0).mummies.map((m) => m.pr)).toEqual([1, 2]);
  });
});

describe("a Banshee", () => {
  const suite = (id: number, at: number, conclusion: string) => ({ id, at, conclusion });
  it("wails while the latest default-branch suite failed", () => {
    for (const bad of ["failure", "timed_out", "startup_failure"]) expect(creaturesAt(applySuite(EMPTY_CREATURES, suite(1, 5, bad)), 9).banshee).toBe(true);
    const red = applySuite(EMPTY_CREATURES, suite(1, 5, "failure"));
    expect(creaturesAt(applySuite(red, suite(2, 6, "success")), 9).banshee).toBe(false);
    expect(applySuite(red, suite(2, 4, "success"))).toBe(red);
    for (const quiet of ["neutral", "skipped", "cancelled", "stale", "action_required"]) expect(applySuite(red, suite(3, 8, quiet))).toBe(red);
  });
  it("agrees for any order at the same moment", () => {
    const xs = [suite(1, 5, "success"), suite(2, 5, "failure"), suite(2, 5, "success")];
    const of = (order: number[]) => order.reduce((s, k) => applySuite(s, xs[k]!), EMPTY_CREATURES).suite;
    for (const o of [[0, 1, 2], [2, 1, 0], [1, 0, 2], [2, 0, 1]]) expect(of(o)).toEqual({ id: 2, at: 5, failed: true });
  });
});

describe("webhooks and the map", () => {
  it("accepts what GitHub sends for reviews and drafts", () => {
    const p = { action: "submitted", pull_request: { number: 7, title: "t", state: "open", base: { ref: "main" }, head: { sha: "a".repeat(40) }, html_url: "https://x", updated_at: "2026-12-01T00:00:00Z", created_at: "2026-12-01T00:00:00Z", draft: false, user: { login: "dependabot[bot]" } }, review: { submitted_at: "2026-12-02T00:00:00Z", body: "secret" } };
    const r = GitHubWebhookSchema.parse(p);
    expect(r.review).toEqual({ submitted_at: "2026-12-02T00:00:00Z" });
  });

  it("the Realm_Map counts creatures of readable Crypts only", () => {
    const s = new RealmSim({});
    s.join({ id: "me", name: "Me", guild: "frontend", isGuest: true, readable: ["hollowmere-api"] });
    const c = (pr: number) => ({ pr, title: "x", url: "" });
    s.setRepoCreatures("hollowmere-api", { horsemen: [c(1), c(2)], mummies: [c(3)], banshee: true });
    s.setRepoCreatures("hollowmere-web", { horsemen: [c(4)], mummies: [], banshee: true });
    const at = (label: string) => s.request("me", { kind: "map" })!.places.find((p) => p.label === label)!.counts;
    expect(at("hollowmere-api")).toMatchObject({ horsemen: 2, mummies: 1, banshee: 1 });
    expect(at("Frontend Guild Hall")).toMatchObject({ horsemen: 2, mummies: 1, banshee: 1 });
    expect(at("Private repository")).toMatchObject({ horsemen: 0, banshee: 0 });
  });
});
