import type { GhostRec, TestRunEvent } from "./ghosts.ts";

/**
 * Ghosts from the repository's own CI (Requirement 64.5): a check suite on the default branch
 * stands in for a Test_Run, so nobody has to run `rr test`. Each failure annotation GitHub kept
 * (a file and a message) is a Ghost in that file's Room; a failed check with none is one Ghost in
 * `.github/workflows`. A green suite banishes every CI Ghost. Pure; the Server reads GitHub.
 */

export interface CiFailure {
  /** The check run's name, e.g. "test (20.x)". */
  check: string;
  /** Repository-relative path, or null when the check left no annotation. */
  path: string | null;
  title: string;
  message: string;
}

/** Where a CI Ghost's name says it came from: never a real test name, so a local run can't clash with it. */
export const CI_MARK = " > CI: ";

export const isCiGhost = (g: { testId: string }): boolean => g.testId.includes(CI_MARK);

/** At most this many CI Ghosts from one suite: a broken build mustn't flood a Crypt. */
export const CI_GHOSTS_MAX = 40;

const clean = (s: string, n: number) => s.replace(/[\p{Cc}\p{Cf}]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, n);
const workflowFile = (check: string) => `.github/workflows/${check.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "ci"}`;

export function ciTestRun(failures: readonly CiFailure[], current: readonly GhostRec[], suite: { id: number; at: number }): TestRunEvent {
  const results = new Map<string, TestRunEvent["results"][number]>();
  for (const f of failures) {
    if (results.size >= CI_GHOSTS_MAX) break;
    const path = f.path?.replace(/^\/+/, "") || workflowFile(f.check);
    const what = clean(f.title || f.message.split("\n")[0] || "failed", 120);
    const testId = `${path}${CI_MARK}${clean(f.check, 80)}${f.path ? `: ${what}` : ""}`;
    if (!results.has(testId)) results.set(testId, { testId, testFile: path, status: "fail", failureMessage: clean(f.message || f.title || "The check failed.", 1000) });
  }
  // Files that had CI Ghosts are covered too, so a fixed one is banished.
  const files = new Set([...current.filter(isCiGhost).map((g) => g.testFile), ...[...results.values()].map((r) => r.testFile)]);
  return { runId: `ci:${suite.id}`, runAt: suite.at, testFiles: [...files].sort(), results: [...results.values()] };
}
