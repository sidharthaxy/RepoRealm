import { describe, expect, it } from "vitest";
import { CI_GHOSTS_MAX, ciTestRun, isCiGhost, type CiFailure } from "../src/domain/ciGhosts.ts";
import { applyTestRun, EMPTY_GHOSTS } from "../src/domain/ghosts.ts";

/** Requirement 64.5: Ghosts from the repository's own CI, with no `rr test`. */

const T = 1_800_000_000_000;
const fail = (over: Partial<CiFailure> = {}): CiFailure => ({ check: "test", path: "src/lib/brew.test.ts", title: "brew > pours ale", message: "expected 3 to be 4", ...over });

describe("CI Ghosts", () => {
  it("raise one Ghost per failure annotation, in that file's Room", () => {
    const run = ciTestRun([fail(), fail({ path: "src/ui/map.test.ts", title: "map draws" })], [], { id: 7, at: T });
    const s = applyTestRun(EMPTY_GHOSTS, run).state;
    const ghosts = Object.values(s.ghosts);
    expect(ghosts.map((g) => g.testFile).sort()).toEqual(["src/lib/brew.test.ts", "src/ui/map.test.ts"]);
    expect(ghosts.every(isCiGhost)).toBe(true);
    expect(ghosts.find((g) => g.testFile === "src/lib/brew.test.ts")!.message).toBe("expected 3 to be 4");
  });

  it("put a failed check with no annotation in .github/workflows", () => {
    const run = ciTestRun([fail({ check: "Build & Test (20.x)", path: null, title: "", message: "Process completed with exit code 1." })], [], { id: 8, at: T });
    expect(run.results).toEqual([{ testId: ".github/workflows/build-test-20-x > CI: Build & Test (20.x)", testFile: ".github/workflows/build-test-20-x", status: "fail", failureMessage: "Process completed with exit code 1." }]);
  });

  it("are banished by a green suite, and a fixed file's Ghost by the next red one", () => {
    let s = applyTestRun(EMPTY_GHOSTS, ciTestRun([fail(), fail({ path: "src/ui/map.test.ts", title: "map" })], [], { id: 1, at: T })).state;
    s = applyTestRun(s, ciTestRun([fail()], Object.values(s.ghosts), { id: 2, at: T + 1 })).state;
    expect(Object.values(s.ghosts).map((g) => g.testFile)).toEqual(["src/lib/brew.test.ts"]);
    s = applyTestRun(s, ciTestRun([], Object.values(s.ghosts), { id: 3, at: T + 2 })).state;
    expect(Object.values(s.ghosts)).toEqual([]);
  });

  it("leave Ghosts from other runs in other files alone", () => {
    const local = { runId: "local", runAt: T, testFiles: ["src/db.test.ts"], results: [{ testId: "src/db.test.ts > connects", testFile: "src/db.test.ts", status: "fail" as const }] };
    let s = applyTestRun(EMPTY_GHOSTS, local).state;
    s = applyTestRun(s, ciTestRun([], Object.values(s.ghosts), { id: 4, at: T + 1 })).state;
    expect(Object.keys(s.ghosts)).toEqual(["src/db.test.ts > connects"]);
  });

  it("never flood a Crypt, and keep messages short and printable", () => {
    const many = Array.from({ length: 200 }, (_, k) => fail({ path: `src/f${k}.test.ts`, message: `bad\u0000\u0007 ${"x".repeat(5000)}` }));
    const run = ciTestRun(many, [], { id: 5, at: T });
    expect(run.results.length).toBe(CI_GHOSTS_MAX);
    for (const r of run.results) {
      expect(r.failureMessage!.length).toBeLessThanOrEqual(1000);
      expect([...r.failureMessage!].some((ch) => ch.charCodeAt(0) < 32)).toBe(false);
    }
  });
});
