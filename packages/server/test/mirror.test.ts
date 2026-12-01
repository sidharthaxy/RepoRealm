import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GITHUB_TIMEOUT_MS, withTimeout } from "../src/github/api.ts";
import { commitLog, GIT_TIMEOUT_MS, lastModifiedTimes, timesAt } from "../src/github/mirror.ts";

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

  it("lists default-branch commits newest first with first-line messages, and reads times up to a past commit (History_Replay)", async () => {
    const src = mkdtempSync(join(tmpdir(), "rr-src-"));
    const git = (args: string[], date: string) =>
      execFileSync("git", ["-c", "user.email=a@b", "-c", "user.name=a", ...args], { cwd: src, env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: src });
    writeFileSync(join(src, "README.md"), "x");
    git(["add", "."], "2026-01-01T00:00:00Z");
    git(["commit", "-q", "-m", "one\n\nmore detail"], "2026-01-01T00:00:00Z");
    mkdirSync(join(src, "src"));
    writeFileSync(join(src, "src", "a.ts"), "1");
    git(["add", "."], "2026-02-01T00:00:00Z");
    git(["commit", "-q", "-m", "two"], "2026-02-01T00:00:00Z");
    writeFileSync(join(src, "README.md"), "y");
    git(["commit", "-q", "-am", "three"], "2026-03-01T00:00:00Z");
    // A side branch's commit is not on the default branch.
    git(["checkout", "-q", "-b", "side"], "2026-03-02T00:00:00Z");
    writeFileSync(join(src, "side.ts"), "s");
    git(["add", "."], "2026-03-02T00:00:00Z");
    git(["commit", "-q", "-m", "side"], "2026-03-02T00:00:00Z");
    const sideSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: src }).toString().trim();
    git(["checkout", "-q", "main"], "2026-03-02T00:00:00Z");

    const dir = mkdtempSync(join(tmpdir(), "rr-mirrors-"));
    const opts = { dir, fullName: "o/h", branch: "main", token: "not-used-locally", url: `file://${src}` };
    const log = await commitLog({ ...opts, limit: 100 });
    expect(log.map((c) => c.message)).toEqual(["three", "two", "one"]);
    expect(log.map((c) => c.date)).toEqual([Date.parse("2026-03-01T00:00:00Z"), Date.parse("2026-02-01T00:00:00Z"), Date.parse("2026-01-01T00:00:00Z")]);
    expect((await commitLog({ ...opts, limit: 2 })).length).toBe(2);

    const atTwo = await timesAt({ ...opts, sha: log[1]!.sha });
    expect(atTwo?.get("README.md")).toBe(Date.parse("2026-01-01T00:00:00Z"));
    expect(atTwo?.get("src/a.ts")).toBe(Date.parse("2026-02-01T00:00:00Z"));
    expect(await timesAt({ ...opts, sha: sideSha })).toBeNull();
    expect(await timesAt({ ...opts, sha: "--output=/tmp/x" })).toBeNull();
  });
});

describe("time limits inside the Event_Queue", () => {
  it("are about 20 seconds for GitHub calls and for a silent git command", () => {
    expect(GITHUB_TIMEOUT_MS).toBe(20_000);
    expect(GIT_TIMEOUT_MS).toBe(20_000);
  });

  it("a git server that never answers is given up on, not waited for", async () => {
    const held: Socket[] = [];
    const server = createServer((s) => void held.push(s));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const { port } = server.address() as AddressInfo;
    try {
      const dir = mkdtempSync(join(tmpdir(), "rr-mirrors-"));
      const t0 = Date.now();
      await expect(lastModifiedTimes({ dir, fullName: "o/stuck", branch: "main", token: "t", url: `http://127.0.0.1:${port}/o/stuck.git`, timeoutMs: 300 })).rejects.toThrow(/timeout/i);
      expect(Date.now() - t0).toBeLessThan(5000);
    } finally {
      for (const s of held) s.destroy();
      server.close();
    }
  });

  it("a GitHub call that never settles is abandoned after its limit", async () => {
    const never = new Promise<number>(() => undefined);
    await expect(withTimeout(never, 30, "openIssues")).rejects.toThrow(/timed out after 30 ms: openIssues/);
    await expect(withTimeout(Promise.resolve(7), 30, "x")).resolves.toBe(7);
  });
});
