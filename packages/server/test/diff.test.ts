import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DIFF_MAX_BYTES, DIFF_MAX_LINES } from "@reporealm/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { FixtureGitHub } from "../src/github/fixture.ts";
import { latestDiff, prDiff } from "../src/github/mirror.ts";

/**
 * Task 47.1: Diff_View in the Repo_Mirror (Requirement 33.1, 33.2, 33.5, 33.6) against a real
 * temporary git repository: a pull request's file diffed against its merge base (not the
 * default branch's tip), a file's latest default-branch change, the line and byte caps, binary
 * refusal, and paths that git must never see. Plus the fixture's canned diffs.
 */

const lines = (n: number, f: (k: number) => string) => Array.from({ length: n }, (_, k) => f(k)).join("\n") + "\n";

describe("Repo_Mirror diffs", () => {
  let src = "";
  let opts: { dir: string; fullName: string; branch: string; token: string; url: string };
  const git = (args: string[], date = "2026-01-01T00:00:00Z") =>
    execFileSync("git", ["-c", "user.email=a@b", "-c", "user.name=a", ...args], { cwd: src, env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } }).toString();

  beforeAll(() => {
    src = mkdtempSync(join(tmpdir(), "rr-diff-src-"));
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: src });
    // Honour `--filter=blob:none`, so the mirror is really blobless and diffs fetch blobs lazily.
    execFileSync("git", ["config", "uploadpack.allowFilter", "true"], { cwd: src });
    execFileSync("git", ["config", "uploadpack.allowAnySHA1InWant", "true"], { cwd: src });
    mkdirSync(join(src, "src"));
    writeFileSync(join(src, "src", "a.ts"), lines(20, (k) => `line ${k}`));
    writeFileSync(join(src, "README.md"), "hello\n");
    git(["add", "."]);
    git(["commit", "-q", "-m", "one"]);

    // The pull request branches here: changes line 0, adds a binary file and two big ones.
    git(["checkout", "-q", "-b", "feature"]);
    writeFileSync(join(src, "src", "a.ts"), lines(20, (k) => (k === 0 ? "PR line" : `line ${k}`)));
    writeFileSync(join(src, "logo.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 1, 2, 3, 0, 255]));
    writeFileSync(join(src, "many.txt"), lines(3000, (k) => `row ${k}`));
    writeFileSync(join(src, "wide.txt"), lines(1000, (k) => `${k} ${"x".repeat(400)}`));
    git(["add", "."]);
    git(["commit", "-q", "-m", "pr"], "2026-01-02T00:00:00Z");
    git(["update-ref", "refs/pull/5/head", "HEAD"]);

    // Meanwhile main changes line 19 of the same file, and the README.
    git(["checkout", "-q", "main"]);
    writeFileSync(join(src, "src", "a.ts"), lines(20, (k) => (k === 19 ? "main line" : `line ${k}`)));
    git(["commit", "-q", "-am", "main moves on"], "2026-01-03T00:00:00Z");
    writeFileSync(join(src, "README.md"), "hello again\n");
    git(["commit", "-q", "-am", "readme"], "2026-01-04T00:00:00Z");

    opts = { dir: mkdtempSync(join(tmpdir(), "rr-diff-mirrors-")), fullName: "o/diffs", branch: "main", token: "not-used-locally", url: `file://${src}` };
  });

  it("diffs a pull request's file against the merge base, not the default branch's tip", async () => {
    const d = (await prDiff({ ...opts, pr: 5, path: "src/a.ts" }))!;
    expect(d.binary).toBe(false);
    expect(d.truncated).toBe(false);
    expect(d.text).toMatch(/^diff --git a\/src\/a\.ts b\/src\/a\.ts\n/);
    expect(d.text).toContain("\n-line 0\n+PR line\n");
    // Main's later change to line 19 isn't part of the PR.
    expect(d.text).not.toContain("main line");
    expect(d.base).toBe(git(["merge-base", "main", "feature"]).trim());
    expect(d.head).toBe(git(["rev-parse", "feature"]).trim());
    // The mirror is a partial clone: file contents arrived only as the diff needed them.
    const mirror = join(opts.dir, "o_diffs.git");
    expect(execFileSync("git", ["config", "remote.origin.promisor"], { cwd: mirror }).toString().trim()).toBe("true");
    // A file the PR doesn't change, and a PR GitHub doesn't have.
    expect(await prDiff({ ...opts, pr: 5, path: "README.md" })).toBeNull();
    expect(await prDiff({ ...opts, pr: 99, path: "src/a.ts" })).toBeNull();
  });

  it("shows a file's latest default-branch change", async () => {
    const a = (await latestDiff({ ...opts, path: "src/a.ts" }))!;
    expect(a.head).toBe(git(["rev-parse", "main~1"]).trim());
    expect(a.text).toContain("\n-line 19\n+main line\n");
    expect(a.text).not.toContain("PR line");
    const r = (await latestDiff({ ...opts, path: "README.md" }))!;
    expect(r.head).toBe(git(["rev-parse", "main"]).trim());
    expect(r.text).toContain("+hello again");
    // Never changed on main (only in the PR), and a glob that would match if git expanded it.
    expect(await latestDiff({ ...opts, path: "logo.png" })).toBeNull();
    expect(await latestDiff({ ...opts, path: "src/*.ts" })).toBeNull();
  });

  it("caps at 2,000 lines and 256 KB, saying so", async () => {
    const many = (await prDiff({ ...opts, pr: 5, path: "many.txt" }))!;
    expect(many.truncated).toBe(true);
    expect(many.text.split("\n").length - 1).toBe(DIFF_MAX_LINES);
    const wide = (await prDiff({ ...opts, pr: 5, path: "wide.txt" }))!;
    expect(wide.truncated).toBe(true);
    expect(Buffer.byteLength(wide.text)).toBeLessThanOrEqual(DIFF_MAX_BYTES);
    expect(wide.text.endsWith("\n")).toBe(true);
    expect(wide.text.split("\n").length - 1).toBeLessThan(DIFF_MAX_LINES);
  });

  it("refuses binary files", async () => {
    const d = (await prDiff({ ...opts, pr: 5, path: "logo.png" }))!;
    expect(d).toMatchObject({ binary: true, text: "", truncated: false });
  });

  it("never passes an unsafe path or PR number to git", async () => {
    for (const path of ["--output=/tmp/rr-pwned", "-p", "../outside", "/etc/passwd", ":(top)README.md", "a\nb", "x".repeat(301)]) {
      await expect(prDiff({ ...opts, pr: 5, path })).rejects.toThrow(/invalid diff path/);
      await expect(latestDiff({ ...opts, path })).rejects.toThrow(/invalid diff path/);
    }
    await expect(prDiff({ ...opts, pr: -1, path: "src/a.ts" })).rejects.toThrow(/invalid pull request/);
    await expect(prDiff({ ...opts, pr: 1.5, path: "src/a.ts" })).rejects.toThrow(/invalid pull request/);
  });
});

describe("FixtureGitHub canned diffs", () => {
  const gh = new FixtureGitHub();
  const web = gh.org.repos.find((r) => r.name === "spellbook-web")!;
  const api = gh.org.repos.find((r) => r.name === "grimoire-api")!;
  const inst = gh.org.installationId;

  it("lists PR #42's files, with a binary one and one over the cap", async () => {
    const files = await gh.pullFiles(inst, web, 42);
    expect(files.length).toBe(6);
    expect(files.find((f) => f.path === "src/lib/spice.ts")).toEqual({ path: "src/lib/spice.ts", status: "added", additions: 21, deletions: 0 });
    await expect(gh.pullFiles(inst, web, 7)).rejects.toThrow("Not Found");
    await expect(gh.pullFiles(inst, api, 42)).rejects.toThrow("Not Found");
  });

  it("serves PR and latest-change diffs with GitHub links, caps, and binary refusal", async () => {
    const pr = (await gh.diff(inst, web, { pr: 42, path: "src/routes/checkout.tsx" }))!;
    expect(pr).toMatchObject({ binary: false, truncated: false });
    expect(pr.url).toMatch(/^https:\/\/github\.com\/crypt-keepers\/spellbook-web\/pull\/42\/files#diff-/);
    expect((await gh.diff(inst, web, { pr: 42, path: "public/pumpkin-spice.png" }))!).toMatchObject({ binary: true, text: "" });
    const big = (await gh.diff(inst, web, { pr: 42, path: "src/data/spice-table.json" }))!;
    expect(big.truncated).toBe(true);
    expect(big.text.split("\n").length - 1).toBe(DIFF_MAX_LINES);
    expect(await gh.diff(inst, web, { pr: 42, path: "README.md" })).toBeNull();

    const latest = (await gh.diff(inst, api, { path: "src/auth/tokens.test.ts" }))!;
    expect(latest.url).toMatch(/^https:\/\/github\.com\/crypt-keepers\/grimoire-api\/commit\/[0-9a-f]{40}#diff-/);
    expect(latest.text).toContain("diff --git a/src/auth/tokens.test.ts b/src/auth/tokens.test.ts");
    expect(await gh.diff(inst, api, { path: "nope.ts" })).toBeNull();
    await expect(gh.diff(inst, api, { path: "../x" })).rejects.toThrow(/invalid diff path/);
  });
});
