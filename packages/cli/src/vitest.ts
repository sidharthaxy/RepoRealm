import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { toRepoPath } from "./git.ts";
import { redactMessage } from "./redact.ts";

/** The parts of Vitest's JSON reporter output that RepoRealm reads (Jest-compatible format). */
export interface VitestJson {
  numTotalTests?: number;
  numFailedTests?: number;
  success?: boolean;
  testResults: {
    name: string;
    status: string;
    message?: string;
    assertionResults: { ancestorTitles: string[]; title: string; fullName?: string; status: string; failureMessages?: string[] }[];
  }[];
}

export interface TestResult {
  testId: string;
  testFile: string;
  status: "pass" | "fail" | "skip";
  failureMessage?: string;
}

/** Placeholder test name for a file that failed before any test ran (a syntax error, a bad import). */
export const SUITE_FAILED = "(test file failed to run)";

const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;

export function isTestFile(path: string): boolean {
  return TEST_FILE.test(path);
}

/**
 * Turn Vitest JSON into Test_Run results. A Test_ID is the repository-relative test file,
 * " > ", then the describe blocks and the test title joined with " > ".
 */
export function toResults(json: VitestJson, root: string): { testFiles: string[]; results: TestResult[] } {
  const testFiles: string[] = [];
  const results: TestResult[] = [];
  for (const file of json.testResults ?? []) {
    const rel = toRepoPath(root, file.name, root);
    if (!rel) continue;
    testFiles.push(rel);
    if ((file.assertionResults ?? []).length === 0 && file.status === "failed") {
      results.push({ testId: `${rel} > ${SUITE_FAILED}`, testFile: rel, status: "fail", failureMessage: redactMessage(file.message || "The test file failed to run.", root) });
      continue;
    }
    for (const a of file.assertionResults ?? []) {
      const name = [...(a.ancestorTitles ?? []), a.title].map((s) => s.trim()).filter(Boolean).join(" > ");
      const status = a.status === "passed" ? "pass" : a.status === "failed" ? "fail" : "skip";
      const r: TestResult = { testId: `${rel} > ${name}`, testFile: rel, status };
      if (status === "fail") r.failureMessage = redactMessage((a.failureMessages ?? [])[0] || "Test failed", root);
      results.push(r);
    }
  }
  return { testFiles: [...new Set(testFiles)], results };
}

/** The Vitest binary of the project: the nearest `node_modules/.bin/vitest` at or above `root`. */
export function findVitest(root: string): string | null {
  let dir = root;
  for (;;) {
    const bin = join(dir, "node_modules", ".bin", process.platform === "win32" ? "vitest.cmd" : "vitest");
    if (existsSync(bin)) return bin;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

/**
 * Run Vitest once with the JSON reporter. `changed` runs the tests related to one saved
 * file (the file itself if it is a test). Vitest's own output is shown unless `quiet`.
 */
export async function runVitest(opts: { root: string; files: string[]; changed?: string; quiet: boolean }): Promise<VitestJson> {
  const bin = findVitest(opts.root);
  if (!bin) throw new Error("Vitest isn't installed in this project (no node_modules/.bin/vitest).");
  const dir = await mkdtemp(join(tmpdir(), "rr-vitest-"));
  const out = join(dir, "results.json");
  const common = ["--reporter=json", `--outputFile=${out}`, "--passWithNoTests", ...(opts.quiet ? [] : ["--reporter=default"])];
  const args = opts.changed && !isTestFile(opts.changed) ? ["related", opts.changed, "--run", ...common] : ["run", ...(opts.changed ? [opts.changed] : opts.files), ...common];
  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(bin, args, { cwd: opts.root, stdio: opts.quiet ? ["ignore", "ignore", "pipe"] : "inherit", env: { ...process.env, FORCE_COLOR: opts.quiet ? "0" : process.env.FORCE_COLOR } });
      let err = "";
      child.stderr?.on("data", (b: Buffer) => (err = (err + b.toString()).slice(-4000)));
      child.on("error", reject);
      // Vitest exits 1 when tests fail; that's a result, not an error. No JSON file means it crashed.
      child.on("close", () => (existsSync(out) ? resolve() : reject(new Error(`Vitest didn't produce results.${err ? `\n${err.trim()}` : ""}`))));
    });
    return JSON.parse(await readFile(out, "utf8")) as VitestJson;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Pull request number and head SHA from GitHub Actions' event file (`--ci`). */
export async function ciContext(env: NodeJS.ProcessEnv = process.env): Promise<{ commitSha?: string; prNumber?: number; prHeadSha?: string }> {
  const out: { commitSha?: string; prNumber?: number; prHeadSha?: string } = {};
  if (env.GITHUB_SHA && /^[0-9a-f]{40}$/.test(env.GITHUB_SHA)) out.commitSha = env.GITHUB_SHA;
  if (!env.GITHUB_EVENT_PATH) return out;
  try {
    const ev = JSON.parse(await readFile(env.GITHUB_EVENT_PATH, "utf8")) as { pull_request?: { number?: number; head?: { sha?: string } } };
    const pr = ev.pull_request;
    if (pr && typeof pr.number === "number") {
      out.prNumber = pr.number;
      if (pr.head?.sha && /^[0-9a-f]{40}$/.test(pr.head.sha)) {
        out.prHeadSha = pr.head.sha;
        // On pull_request events GITHUB_SHA is a merge commit; the head is what was pushed.
        out.commitSha = pr.head.sha;
      }
    }
  } catch {
    // not readable: no PR context
  }
  return out;
}
