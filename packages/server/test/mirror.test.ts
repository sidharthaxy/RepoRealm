import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { lastModifiedTimes } from "../src/github/mirror.ts";

describe("blobless mirror", () => {
  it("reads each file's last commit time from history, and refreshes on fetch", async () => {
    const src = mkdtempSync(join(tmpdir(), "rr-src-"));
    const git = (args: string[], date: string) =>
      execFileSync("git", ["-c", "user.email=a@b", "-c", "user.name=a", ...args], { cwd: src, env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: src });
    mkdirSync(join(src, "src"));
    writeFileSync(join(src, "src", "old.ts"), "1");
    writeFileSync(join(src, "README.md"), "x");
    git(["add", "."], "2026-01-01T00:00:00Z");
    git(["commit", "-q", "-m", "one"], "2026-01-01T00:00:00Z");
    writeFileSync(join(src, "README.md"), "y");
    git(["commit", "-q", "-am", "two"], "2026-06-01T00:00:00Z");

    const dir = mkdtempSync(join(tmpdir(), "rr-mirrors-"));
    const opts = { dir, fullName: "o/r", branch: "main", token: "not-used-locally", url: `file://${src}` };
    const a = await lastModifiedTimes(opts);
    expect(a.sha).toMatch(/^[0-9a-f]{40}$/);
    expect(a.times.get("README.md")).toBe(Date.parse("2026-06-01T00:00:00Z"));
    expect(a.times.get("src/old.ts")).toBe(Date.parse("2026-01-01T00:00:00Z"));

    writeFileSync(join(src, "src", "old.ts"), "2");
    git(["commit", "-q", "-am", "three"], "2026-09-01T00:00:00Z");
    const b = await lastModifiedTimes(opts);
    expect(b.sha).not.toBe(a.sha);
    expect(b.times.get("src/old.ts")).toBe(Date.parse("2026-09-01T00:00:00Z"));
  });
});
