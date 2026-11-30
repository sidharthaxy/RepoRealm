// Feature: repo-realm, Property 1
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyFileDeleted, applyTestRun, claimGhost, EMPTY_GHOSTS, expireClaims, releaseGhost, type GhostState, type TestRunEvent } from "../src/domain/ghosts.ts";
import { applyLintRun, EMPTY_SPIKES, spikyFiles, trapsFor, type LintRunEvent } from "../src/domain/spikes.ts";
import { TestRunSchema } from "../src/schemas.ts";

/**
 * Property 1: Ghosts mirror the latest run per test file, whatever the delivery order.
 * Validates: Requirements 6.2, 6.3, 6.4, 6.6
 */

const FILES = ["src/a.test.ts", "src/b.test.ts", "lib/c.test.ts"];
const NAMES = ["works", "fails sometimes", "group > nested"];

const result = fc.record({
  file: fc.constantFrom(...FILES),
  name: fc.constantFrom(...NAMES),
  status: fc.constantFrom<"pass" | "fail" | "skip">("pass", "fail", "fail", "skip"),
  message: fc.constantFrom("expected 1 to be 2", "timeout", undefined),
});

/** Runs with unique ids; run times collide often so the runId tiebreak is exercised. */
const runs = fc
  .uniqueArray(
    fc.record({
      runId: fc.stringMatching(/^[a-z0-9]{1,6}$/),
      runAt: fc.integer({ min: 0, max: 6 }),
      extraFiles: fc.subarray(FILES),
      results: fc.array(result, { maxLength: 8 }),
    }),
    { selector: (r) => r.runId, minLength: 1, maxLength: 8 },
  )
  .map((rs) =>
    rs.map(
      (r): TestRunEvent => ({
        runId: r.runId,
        runAt: r.runAt,
        testFiles: [...new Set([...r.extraFiles, ...r.results.map((x) => x.file)])],
        results: r.results.map((x) => ({ testId: `${x.file} > ${x.name}`, testFile: x.file, status: x.status, failureMessage: x.message })),
      }),
    ),
  );

/** Deliveries: every run at least once, in a shuffled order, some repeated. */
const deliveries = runs.chain((rs) =>
  fc.tuple(fc.constant(rs), fc.shuffledSubarray(rs, { minLength: rs.length, maxLength: rs.length }), fc.array(fc.constantFrom(...rs), { maxLength: 6 })).chain(([all, order, dupes]) =>
    fc.tuple(fc.constant(all), fc.shuffledSubarray([...order, ...dupes], { minLength: order.length + dupes.length, maxLength: order.length + dupes.length })),
  ),
);

/** Key order doesn't matter: compare a canonical form. */
function canon(s: GhostState): string {
  const sortObj = (o: Record<string, unknown>) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
  return JSON.stringify({ files: sortObj(s.files), ghosts: sortObj(Object.fromEntries(Object.entries(s.ghosts).map(([k, v]) => [k, sortObj(v as unknown as Record<string, unknown>)]))) });
}

const later = (a: TestRunEvent, b: TestRunEvent) => a.runAt > b.runAt || (a.runAt === b.runAt && a.runId > b.runId);

/** The rule, written independently: per file, the failing tests of its latest run. */
function oracle(all: TestRunEvent[]): Map<string, string> {
  const ghosts = new Map<string, string>();
  for (const file of FILES) {
    const covering = all.filter((r) => r.testFiles.includes(file) || r.results.some((x) => x.testFile === file));
    if (covering.length === 0) continue;
    const latest = covering.reduce((a, b) => (later(b, a) ? b : a));
    for (const x of latest.results) if (x.testFile === file && x.status === "fail") ghosts.set(x.testId, file);
  }
  return ghosts;
}

function play(order: TestRunEvent[], each?: (s: GhostState) => void): GhostState {
  let s = EMPTY_GHOSTS;
  for (const r of order) {
    s = applyTestRun(s, r).state;
    each?.(s);
  }
  return s;
}

describe("Property 1: Ghosts mirror the latest run per test file", () => {
  it("in any delivery order, with duplicates", () => {
    fc.assert(
      fc.property(deliveries, ([all, order]) => {
        const s = play(order, (step) => {
          // At most one Ghost per Test_ID, and each sits in its own test file.
          for (const [id, g] of Object.entries(step.ghosts)) {
            expect(g.testId).toBe(id);
            expect(id.startsWith(`${g.testFile} > `)).toBe(true);
          }
        });
        const want = oracle(all);
        expect(new Map(Object.values(s.ghosts).map((g) => [g.testId, g.testFile]))).toEqual(want);
        // Any other order gives identical state.
        expect(canon(play([...all].reverse()))).toBe(canon(s));
        expect(canon(play(all))).toBe(canon(s));
      }),
      { numRuns: 300 },
    );
  });

  it("re-applying an applied run changes nothing (idempotent)", () => {
    fc.assert(
      fc.property(deliveries, ([, order]) => {
        const s = play(order);
        for (const r of order) {
          const again = applyTestRun(s, r);
          expect(again.state).toBe(s);
          expect(again.changes.risen).toEqual([]);
          expect(again.changes.banished).toEqual([]);
          expect(again.changes.updated).toEqual([]);
        }
      }),
      { numRuns: 300 },
    );
  });
});

describe("Ghost reducer examples", () => {
  const run = (runId: string, runAt: number, results: [string, "pass" | "fail", string?][]): TestRunEvent => ({
    runId,
    runAt,
    testFiles: [...new Set(results.map(([id]) => id.split(" > ")[0]!))],
    results: results.map(([testId, status, failureMessage]) => ({ testId, testFile: testId.split(" > ")[0]!, status, failureMessage })),
  });

  it("raises, updates, and banishes, keeping the Claim when the message changes", () => {
    let s = applyTestRun(EMPTY_GHOSTS, run("r1", 1, [["a.test.ts > x", "fail", "boom"]])).state;
    const c = claimGhost(s, "a.test.ts > x", "p1", 100);
    expect(c.ok).toBe(true);
    s = c.ok ? c.state : s;
    const upd = applyTestRun(s, run("r2", 2, [["a.test.ts > x", "fail", "different"]]));
    expect(upd.changes.updated).toHaveLength(1);
    expect(upd.state.ghosts["a.test.ts > x"]).toMatchObject({ claimantId: "p1", message: "different" });
    const fixed = applyTestRun(upd.state, run("r3", 3, [["a.test.ts > x", "pass"]]));
    expect(fixed.changes.banished.map((g) => g.claimantId)).toEqual(["p1"]);
    expect(fixed.state.ghosts).toEqual({});
  });

  it("skips files a newer run already covered, and reports them", () => {
    const s = applyTestRun(EMPTY_GHOSTS, run("r9", 9, [["a.test.ts > x", "pass"]])).state;
    const old = applyTestRun(s, run("r1", 1, [["a.test.ts > x", "fail"]]));
    expect(old.changes.skippedFiles).toEqual(["a.test.ts"]);
    expect(old.state.ghosts).toEqual({});
  });

  it("claims: one holder, release by the holder only, expiry after inactivity", () => {
    const s = applyTestRun(EMPTY_GHOSTS, run("r1", 1, [["a.test.ts > x", "fail"]])).state;
    const a = claimGhost(s, "a.test.ts > x", "p1", 0);
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    expect(claimGhost(a.state, "a.test.ts > x", "p2", 1)).toEqual({ ok: false, reason: "taken" });
    expect(claimGhost(a.state, "nope", "p2", 1)).toEqual({ ok: false, reason: "missing" });
    expect(releaseGhost(a.state, "a.test.ts > x", "p2").released).toBeNull();
    expect(releaseGhost(a.state, "a.test.ts > x", "p1").released?.claimantId).toBeUndefined();
    expect(expireClaims(a.state, 10, 30).expired).toEqual([]);
    const ex = expireClaims(a.state, 30, 30);
    expect(ex.expired).toHaveLength(1);
    expect(ex.state.ghosts["a.test.ts > x"]!.claimantId).toBeUndefined();
  });

  it("removes a deleted test file's Ghosts", () => {
    const s = applyTestRun(EMPTY_GHOSTS, run("r1", 1, [["a.test.ts > x", "fail"], ["b.test.ts > y", "fail"]])).state;
    const d = applyFileDeleted(s, "a.test.ts");
    expect(Object.keys(d.state.ghosts)).toEqual(["b.test.ts > y"]);
    expect(d.changes.banished).toHaveLength(1);
    expect(applyFileDeleted(d.state, "a.test.ts").state).toBe(d.state);
  });

  it("the Test_Run schema rejects mismatched Test_IDs and paths that escape the repository", () => {
    const base = { repo: "web", runId: "r", commitSha: "abcdef1", runAt: 1, testFiles: ["a.test.ts"] };
    expect(TestRunSchema.safeParse({ ...base, results: [{ testId: "a.test.ts > x", testFile: "a.test.ts", status: "fail" }] }).success).toBe(true);
    expect(TestRunSchema.safeParse({ ...base, results: [{ testId: "b.test.ts > x", testFile: "a.test.ts", status: "fail" }] }).success).toBe(false);
    expect(TestRunSchema.safeParse({ ...base, testFiles: ["../etc/passwd"], results: [] }).success).toBe(false);
    expect(TestRunSchema.safeParse({ ...base, testFiles: ["/abs.test.ts"], results: [] }).success).toBe(false);
  });
});

describe("Spike reducer", () => {
  const lint = (runId: string, runAt: number, files: [string, number][]): LintRunEvent => ({ runId, runAt, files: files.map(([path, errorCount]) => ({ path, errorCount })) });

  it("keeps traps while a file has errors, at most 3, and clears them at 0", () => {
    let s = applyLintRun(EMPTY_SPIKES, lint("a", 1, [["x.ts", 5], ["y.ts", 0]])).state;
    expect(spikyFiles(s).map((f) => [f.filePath, trapsFor(f.errorCount)])).toEqual([["x.ts", 3]]);
    s = applyLintRun(s, lint("b", 2, [["x.ts", 0]])).state;
    expect(spikyFiles(s)).toEqual([]);
  });

  it("is order independent and idempotent", () => {
    const lintRun = fc.record({ runId: fc.stringMatching(/^[a-z]{1,4}$/), runAt: fc.integer({ min: 0, max: 5 }), files: fc.array(fc.record({ path: fc.constantFrom("a.ts", "b.ts"), errorCount: fc.integer({ min: 0, max: 5 }) }), { maxLength: 3 }) });
    fc.assert(
      fc.property(fc.uniqueArray(lintRun, { selector: (r) => r.runId, minLength: 1, maxLength: 6 }), (rs) => {
        const playAll = (xs: LintRunEvent[]) => xs.reduce((s, r) => applyLintRun(s, r).state, EMPTY_SPIKES);
        const a = playAll(rs);
        const b = playAll([...rs].reverse());
        expect(spikyFiles(b)).toEqual(spikyFiles(a));
        for (const r of rs) expect(applyLintRun(a, r).changes.changed).toEqual([]);
      }),
      { numRuns: 200 },
    );
  });
});
