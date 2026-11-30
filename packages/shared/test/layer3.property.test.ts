import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyFileDeleted, applyTestRun, clampRunAt, EMPTY_GHOSTS, RUN_AT_WINDOW, type TestRunEvent } from "../src/domain/ghosts.ts";
import { applyIssueEvent, claimIssue, EMPTY_GREMLINS, openIssues, roomHintOf, type IssueEvent } from "../src/domain/gremlins.ts";
import { forestCreatures, openPool, sizeFromLabels, type PoolFacts } from "../src/domain/forest.ts";
import { acceptsPrRuns, activeLiches, applyCheckSuite, applyPrEvent, applyPrRun, EMPTY_LICHES, type CheckSuiteEvent, type LichState, type PrEvent, type PrRunEvent } from "../src/domain/lich.ts";
import { awardFor, EMPTY_LEDGER, recordAwards, totals, type FinishedWork } from "../src/domain/progress.ts";
import { applyLintRun, EMPTY_SPIKES, type LintRunEvent } from "../src/domain/spikes.ts";

const canon = (v: unknown): string =>
  JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, (x as Record<string, unknown>)[k]])) : x));

/* ---------------- Property 4 ---------------- */

const issueEvent: fc.Arbitrary<IssueEvent> = fc.record({
  number: fc.integer({ min: 1, max: 4 }),
  title: fc.constantFrom("Lantern flickers", "Fog too thick", "Cursed coupon"),
  state: fc.constantFrom<"open" | "closed">("open", "closed"),
  labels: fc.subarray(["bug", "good first issue", "area:src/lib", "size:M"]),
  body: fc.constantFrom("", "See src/routes/checkout.tsx", "nothing here"),
  url: fc.constant("https://github.com/o/r/issues/1"),
  updatedAt: fc.integer({ min: 0, max: 6 }),
});

describe("Property 4: Gremlins follow the latest known issue state", () => {
  it("whatever the order and duplication, a Gremlin exists exactly when the latest state is open", () => {
    fc.assert(
      fc.property(fc.array(issueEvent, { minLength: 1, maxLength: 14 }), fc.array(fc.nat(), { maxLength: 6 }), (evs, dupes) => {
        const order = [...evs, ...dupes.map((d) => evs[d % evs.length]!)];
        const play = (xs: IssueEvent[]) => xs.reduce((s, e) => applyIssueEvent(s, e).state, EMPTY_GREMLINS);
        const a = play(order);
        const b = play([...order].reverse());
        expect(canon(b)).toBe(canon(a));
        for (const n of new Set(evs.map((e) => e.number))) {
          const mine = evs.filter((e) => e.number === n);
          const maxAt = Math.max(...mine.map((e) => e.updatedAt));
          const latest = mine.filter((e) => e.updatedAt === maxAt);
          // With ties, the stored state is one of the tied events; the Gremlin matches it.
          const open = openIssues(a).some((i) => i.number === n);
          expect(latest.some((e) => (e.state === "open") === open)).toBe(true);
          if (latest.every((e) => e.state === latest[0]!.state)) expect(open).toBe(latest[0]!.state === "open");
        }
        expect(new Set(openIssues(a).map((i) => i.number)).size).toBe(openIssues(a).length);
      }),
      { numRuns: 200 },
    );
  });

  it("finds the Room from an area: label, else a path in the body", () => {
    expect(roomHintOf(["area:src/lib"], "src/other/x.ts")).toBe("src/lib");
    expect(roomHintOf(["bug"], "Breaks in `src/routes/checkout.tsx` at night")).toBe("src/routes/checkout.tsx");
    expect(roomHintOf([], "no paths")).toBe("");
  });

  it("keeps a Claim across edits and drops it when the issue closes", () => {
    const base: IssueEvent = { number: 7, title: "t", state: "open", labels: [], body: "", url: "", updatedAt: 1 };
    let s = applyIssueEvent(EMPTY_GREMLINS, base).state;
    const c = claimIssue(s, 7, "p1", 0);
    expect(c.ok).toBe(true);
    if (c.ok) s = c.state;
    s = applyIssueEvent(s, { ...base, title: "renamed", updatedAt: 2 }).state;
    expect(s.issues[7]!.claimantId).toBe("p1");
    const closed = applyIssueEvent(s, { ...base, state: "closed", updatedAt: 3, closedBy: "mira", closedAt: 3 });
    expect(closed.changes.closed[0]!.claimantId).toBe("p1");
    expect(closed.state.issues[7]!.claimantId).toBeUndefined();
  });
});

/* ---------------- Property 2 ---------------- */

const TESTS = ["a > 1", "a > 2", "b > 1", "b > 2", "c > 1"];
type LichEv = { t: "pr"; e: PrEvent } | { t: "run"; e: PrRunEvent } | { t: "check"; e: CheckSuiteEvent };
const prEvent = (number: fc.Arbitrary<number>): fc.Arbitrary<PrEvent> =>
  fc.record({ number, title: fc.constant("PR"), state: fc.constantFrom<"open" | "closed" | "merged">("open", "open", "closed", "merged"), toDefault: fc.boolean(), headSha: fc.constant("abc"), url: fc.constant(""), updatedAt: fc.integer({ min: 0, max: 5 }) });
const lichEvent: fc.Arbitrary<LichEv> = fc.oneof(
  prEvent(fc.integer({ min: 1, max: 2 })).map((e): LichEv => ({ t: "pr", e })),
  fc.record({ prNumber: fc.integer({ min: 1, max: 2 }), runId: fc.stringMatching(/^[a-z]{1,4}$/), runAt: fc.integer({ min: 0, max: 5 }), failing: fc.subarray(TESTS) }).map((e): LichEv => ({ t: "run", e })),
  fc.record({ prNumbers: fc.subarray([1, 2], { minLength: 1 }), failed: fc.integer({ min: 0, max: 4 }) }).map((e): LichEv => ({ t: "check", e })),
);
/** GitHub announces both pull requests (a `pull_request` event each) before the rest arrives. */
const announcedThen: fc.Arbitrary<LichEv[]> = fc
  .tuple(prEvent(fc.constant(1)), prEvent(fc.constant(2)), fc.array(lichEvent, { maxLength: 20 }))
  .map(([a, b, rest]) => [{ t: "pr", e: a }, { t: "pr", e: b }, ...rest]);
const applyLich = (s: LichState, x: LichEv) => (x.t === "pr" ? applyPrEvent(s, x.e) : x.t === "run" ? applyPrRun(s, x.e) : applyCheckSuite(s, x.e));

describe("Property 2: Merge_Lich HP is exact and never negative", () => {
  it("after any sequence of PR runs, PR events, and check suites", () => {
    fc.assert(
      fc.property(announcedThen, (evs) => {
        let s = EMPTY_LICHES;
        for (const x of evs) {
          s = applyLich(s, x).state;
          for (const p of Object.values(s.prs)) {
            expect(p.hp).toBeGreaterThanOrEqual(0);
            expect(p.maxHp).toBeGreaterThanOrEqual(p.hp);
            // Active only while open against the default branch with HP > 0.
            expect(p.status === "active").toBe(p.state === "open" && p.toDefault && p.hp > 0);
            if (p.failing) expect(p.hp).toBe(p.failing.length);
          }
        }
        // With test data, HP is the failing count of the latest applied run.
        for (const p of Object.values(s.prs)) {
          const runs = evs.flatMap((x) => (x.t === "run" && x.e.prNumber === p.number ? [x.e] : []));
          if (!runs.length) continue;
          const latest = runs.reduce((a, b) => (b.runAt > a.runAt || (b.runAt === a.runAt && b.runId > a.runId) ? b : a));
          expect(p.hp).toBe(new Set(latest.failing).size);
        }
        expect(activeLiches(s).every((p) => p.hp > 0)).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it("a run for a pull request nobody announced changes nothing; HP still follows the latest applied run", () => {
    fc.assert(
      fc.property(fc.array(lichEvent, { maxLength: 20 }), (evs) => {
        let s = EMPTY_LICHES;
        const applied: PrRunEvent[] = [];
        for (const x of evs) {
          if (x.t === "run" && !s.prs[x.e.prNumber]) {
            const r = applyLich(s, x);
            expect(r.state).toBe(s);
            expect(r.changes).toEqual({ summoned: [], damaged: [], defeated: [], dismissed: [] });
            continue;
          }
          if (x.t === "run") applied.push(x.e);
          s = applyLich(s, x).state;
          for (const p of Object.values(s.prs)) {
            expect(p.hp).toBeGreaterThanOrEqual(0);
            expect(p.maxHp).toBeGreaterThanOrEqual(p.hp);
            expect(p.status === "active").toBe(p.state === "open" && p.toDefault && p.hp > 0);
          }
        }
        for (const p of Object.values(s.prs)) {
          const runs = applied.filter((e) => e.prNumber === p.number);
          if (!runs.length) continue;
          const latest = runs.reduce((a, b) => (b.runAt > a.runAt || (b.runAt === a.runAt && b.runId > a.runId) ? b : a));
          expect(p.hp).toBe(new Set(latest.failing).size);
        }
      }),
      { numRuns: 300 },
    );
  });

  it("damage equals tests that started passing; 0 HP defeats, closing first dismisses", () => {
    const pr: PrEvent = { number: 9, title: "Midnight", state: "open", toDefault: true, headSha: "a", url: "", updatedAt: 1 };
    let s = applyPrEvent(EMPTY_LICHES, pr).state;
    let r = applyPrRun(s, { prNumber: 9, runId: "r1", runAt: 1, failing: ["x", "y", "z"] });
    expect(r.changes.summoned).toHaveLength(1);
    r = applyPrRun(r.state, { prNumber: 9, runId: "r2", runAt: 2, failing: ["z"], by: "p1" });
    expect(r.changes.damaged).toEqual([{ pr: 9, amount: 2, by: "p1", runId: "r2", hp: 1, maxHp: 3 }]);
    const win = applyPrRun(r.state, { prNumber: 9, runId: "r3", runAt: 3, failing: [] });
    expect(win.changes.defeated).toHaveLength(1);
    const quit = applyPrEvent(r.state, { ...pr, state: "closed", updatedAt: 2 });
    expect(quit.changes.dismissed).toHaveLength(1);
    expect(quit.changes.defeated).toHaveLength(0);
    // Check runs stand in only without Test_Runs.
    s = applyCheckSuite(applyPrEvent(EMPTY_LICHES, pr).state, { prNumbers: [9], failed: 2 }).state;
    expect(s.prs[9]!.hp).toBe(2);
    expect(applyCheckSuite(win.state, { prNumbers: [9], failed: 5 }).state.prs[9]!.hp).toBe(0);
  });

  it("a run alone never creates a pull request; only open PRs to the default branch with a head take runs", () => {
    const ghost = applyPrRun(EMPTY_LICHES, { prNumber: 5, runId: "r1", runAt: 1, failing: ["x"] });
    expect(ghost.state).toBe(EMPTY_LICHES);
    expect(ghost.changes.summoned).toEqual([]);
    const pr: PrEvent = { number: 5, title: "PR", state: "open", toDefault: true, headSha: "abc", url: "", updatedAt: 1 };
    const known = applyPrEvent(EMPTY_LICHES, pr).state;
    expect(acceptsPrRuns(known, 5)?.headSha).toBe("abc");
    expect(acceptsPrRuns(known, 6)).toBeNull();
    expect(acceptsPrRuns(applyPrEvent(EMPTY_LICHES, { ...pr, toDefault: false }).state, 5)).toBeNull();
    expect(acceptsPrRuns(applyPrEvent(known, { ...pr, state: "closed", updatedAt: 2 }).state, 5)).toBeNull();
    // A check suite knows the number but not the head: no runs until the pull_request event.
    expect(acceptsPrRuns(applyCheckSuite(EMPTY_LICHES, { prNumbers: [7], failed: 1 }).state, 7)).toBeNull();
  });
});

describe("clampRunAt: the host decides runAt", () => {
  const now = 1_000_000_000_000;
  it("keeps runs inside [now − 10 min, now + 1 min] and clamps the rest, preserving order", () => {
    expect(clampRunAt(now - 5_000, now)).toBe(now - 5_000);
    expect(clampRunAt(now + 30_000, now)).toBe(now + 30_000);
    expect(clampRunAt(now + 365 * 86_400_000, now)).toBe(now + RUN_AT_WINDOW.futureMs);
    expect(clampRunAt(1, now)).toBe(now - RUN_AT_WINDOW.pastMs);
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 * now }), fc.integer({ min: 0, max: 2 * now }), (a, b) => {
        const ca = clampRunAt(a, now);
        expect(ca).toBeGreaterThanOrEqual(now - RUN_AT_WINDOW.pastMs);
        expect(ca).toBeLessThanOrEqual(now + RUN_AT_WINDOW.futureMs);
        if (a <= b) expect(ca).toBeLessThanOrEqual(clampRunAt(b, now));
      }),
    );
  });
});

/* ---------------- Property 3 ---------------- */

describe("Property 3: reducers are idempotent", () => {
  it("applying an already-applied event again changes nothing", () => {
    const run: fc.Arbitrary<TestRunEvent> = fc.record({ runId: fc.stringMatching(/^[a-z]{1,3}$/), runAt: fc.integer({ min: 0, max: 4 }), file: fc.constantFrom("a.test.ts", "b.test.ts"), fail: fc.boolean() }).map((r) => ({ runId: r.runId, runAt: r.runAt, testFiles: [r.file], results: [{ testId: `${r.file} > t`, testFile: r.file, status: r.fail ? "fail" : "pass" }] }));
    const lint: fc.Arbitrary<LintRunEvent> = fc.record({ runId: fc.stringMatching(/^[a-z]{1,3}$/), runAt: fc.integer({ min: 0, max: 4 }), n: fc.integer({ min: 0, max: 4 }) }).map((r) => ({ runId: r.runId, runAt: r.runAt, files: [{ path: "x.ts", errorCount: r.n }] }));
    fc.assert(
      fc.property(fc.array(run, { maxLength: 8 }), fc.array(issueEvent, { maxLength: 8 }), fc.array(lichEvent, { maxLength: 8 }), fc.array(lint, { maxLength: 6 }), (runs, issues, liches, lints) => {
        let g = EMPTY_GHOSTS;
        for (const r of runs) {
          g = applyTestRun(g, r).state;
          const again = applyTestRun(g, r);
          expect(again.state).toBe(g);
        }
        const del = applyFileDeleted(applyFileDeleted(g, "a.test.ts").state, "a.test.ts");
        expect(del.changes.banished).toEqual([]);
        let i = EMPTY_GREMLINS;
        for (const e of issues) {
          i = applyIssueEvent(i, e).state;
          const again = applyIssueEvent(i, e);
          expect(again.state).toBe(i);
          expect(again.changes).toEqual({ opened: [], closed: [], updated: [] });
        }
        let l = EMPTY_LICHES;
        for (const x of liches) {
          l = applyLich(l, x).state;
          const again = applyLich(l, x);
          expect(again.state).toBe(l);
          expect(again.changes).toEqual({ summoned: [], damaged: [], defeated: [], dismissed: [] });
        }
        let sp = EMPTY_SPIKES;
        for (const r of lints) {
          sp = applyLintRun(sp, r).state;
          expect(applyLintRun(sp, r).state).toBe(sp);
        }
      }),
      { numRuns: 200 },
    );
  });
});

/* ---------------- Property 5 ---------------- */

const work: fc.Arbitrary<FinishedWork> = fc.oneof(
  fc.record({ kind: fc.constant("ghost" as const), repo: fc.constantFrom("web", "api"), testId: fc.constantFrom("a > 1", "b > 2"), runId: fc.constantFrom("r1", "r2"), claimantId: fc.constantFrom("p1", "p2") }),
  fc.record({ kind: fc.constant("lich" as const), repo: fc.constant("web"), pr: fc.integer({ min: 1, max: 2 }), runId: fc.constantFrom("r1", "r2"), playerId: fc.constantFrom("p1", "p2"), amount: fc.integer({ min: 0, max: 3 }) }),
  fc.record({ kind: fc.constant("gremlin" as const), repo: fc.constant("web"), number: fc.integer({ min: 1, max: 3 }), closedAt: fc.integer({ min: 0, max: 2 }), playerId: fc.constantFrom("p1", "p2") }),
  fc.record({ kind: fc.constant("chest" as const), repo: fc.constantFrom("web", "api"), playerId: fc.constantFrom("p1", "p2") }),
);
/** Things that happen in the world but are not finished work. */
const noise = fc.constantFrom({ kind: "presence" }, { kind: "move" }, { kind: "chat" }, { kind: "tick" });

describe("Property 5: XP is awarded at most once, and only for finished work", () => {
  it("processing a log once or with repeats gives the same ledger and totals", () => {
    fc.assert(
      fc.property(fc.array(fc.oneof(work, noise), { maxLength: 30 }), fc.array(fc.nat(), { maxLength: 10 }), (log, dupes) => {
        const process = (xs: readonly unknown[]) => {
          let ledger = EMPTY_LEDGER;
          for (const x of xs) {
            const w = x as FinishedWork | { kind: string };
            const award = ["ghost", "lich", "gremlin", "chest"].includes(w.kind) ? awardFor(w as FinishedWork) : null;
            ledger = recordAwards(ledger, [award]).ledger;
          }
          return ledger;
        };
        const once = process(log);
        const repeated = process(log.length ? [...log, ...dupes.map((d) => log[d % log.length]!), ...log] : log);
        expect(canon(repeated)).toBe(canon(once));
        expect([...totals(repeated)].sort()).toEqual([...totals(once)].sort());
        // Non-work never produces a row.
        const onlyNoise = process(log.filter((x) => !["ghost", "lich", "gremlin", "chest"].includes((x as { kind: string }).kind)));
        expect(Object.keys(onlyNoise.awards)).toEqual([]);
      }),
      { numRuns: 200 },
    );
  });
});

/* ---------------- Property 10 ---------------- */

const facts: fc.Arbitrary<PoolFacts> = fc.record({
  repos: fc.subarray(["web", "api", "infra"], { minLength: 1 }),
  readable: fc.subarray(["web", "api", "infra"]).map((a) => new Set(a) as ReadonlySet<string>),
  openLabels: fc.subarray(["good first issue", "help wanted", "Beginner"]),
  issues: fc.array(
    fc.record({ repo: fc.constantFrom("web", "api", "infra", "other"), number: fc.integer({ min: 1, max: 50 }), title: fc.constant("t"), state: fc.constantFrom<"open" | "closed">("open", "closed"), labels: fc.subarray(["good first issue", "help wanted", "beginner", "bug", "size:L"]), claimantId: fc.option(fc.constant("p1"), { nil: undefined }) }),
    { maxLength: 12 },
  ),
  ghosts: fc.array(fc.record({ repo: fc.constantFrom("web", "api", "infra", "other"), testId: fc.constantFrom("x > 1", "y > 2"), claimantId: fc.option(fc.constant("p1"), { nil: undefined }) }), { maxLength: 6 }),
});

describe("Property 10: the Forest offers only open, unclaimed, readable work", () => {
  it("every pool item qualifies, and every qualifying item is in the pool", () => {
    fc.assert(
      fc.property(facts, (f) => {
        const pool = openPool(f);
        const labels = new Set(f.openLabels.map((l) => l.toLowerCase()));
        const visible = (repo: string) => f.repos.includes(repo) && f.readable.has(repo);
        const want = new Set([
          ...f.issues.filter((i) => visible(i.repo) && i.state === "open" && !i.claimantId && i.labels.some((l) => labels.has(l.toLowerCase()))).map((i) => `issue:${i.repo}#${i.number}`),
          ...f.ghosts.filter((g) => visible(g.repo) && !g.claimantId).map((g) => `ghost:${g.repo}:${g.testId}`),
        ]);
        expect(new Set(pool.map((p) => p.itemKey))).toEqual(want);
        for (const p of pool) expect(visible(p.repo)).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it("Creatures are a deterministic choice per Guild and epoch, capped, and everything during a hunt", () => {
    fc.assert(
      fc.property(facts, fc.integer({ min: 0, max: 1000 }), fc.integer({ min: 1, max: 5 }), (f, epoch, max) => {
        const pool = openPool(f);
        const a = forestCreatures(pool, "web", epoch, max);
        expect(forestCreatures([...pool].reverse(), "web", epoch, max)).toEqual(a);
        expect(a.length).toBe(Math.min(max, pool.length));
        expect(forestCreatures(pool, "web", epoch, max, true)).toEqual(pool);
      }),
    );
    expect(sizeFromLabels(["size:m"])).toBe("M");
    expect(sizeFromLabels(["bug"])).toBe("S");
  });
});
