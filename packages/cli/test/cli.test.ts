import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TestRunSchema } from "@reporealm/shared/schemas";
import { describe, expect, it } from "vitest";
import { EXIT, lint, note, test, type Io } from "../src/commands.ts";
import { writeCredentials } from "../src/config.ts";
import { parseRemote, toRepoPath } from "../src/git.ts";
import { HttpError, request, retryAfterMs } from "../src/http.ts";
import { eslintCounts, oxlintCounts } from "../src/lint.ts";
import { redactMessage } from "../src/redact.ts";
import { ciContext, isTestFile, SUITE_FAILED, toResults, type VitestJson } from "../src/vitest.ts";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/vitest.json", import.meta.url), "utf8")) as VitestJson;

describe("Vitest JSON → Test_Run", () => {
  const { testFiles, results } = toResults(fixture, "/repo");

  it("builds repository-relative Test_IDs from describe blocks and titles", () => {
    expect([...testFiles].sort()).toEqual(["src/brew.test.ts", "src/broken.test.ts"]);
    const byId = new Map(results.map((r) => [r.testId, r]));
    expect(byId.get("src/brew.test.ts > brew > steeps for three minutes")?.status).toBe("fail");
    expect(byId.get("src/brew.test.ts > brew > pours")?.status).toBe("pass");
    expect(byId.get("src/brew.test.ts > brew > skips")?.status).toBe("skip");
  });

  it("turns a test file that failed to load into one failing Ghost for that file", () => {
    const r = results.find((x) => x.testFile === "src/broken.test.ts")!;
    expect(r.testId).toBe(`src/broken.test.ts > ${SUITE_FAILED}`);
    expect(r.status).toBe("fail");
    expect(r.failureMessage).toContain("Cannot find module");
  });

  it("keeps the assertion and drops stack frames and absolute paths", () => {
    const msg = results.find((x) => x.testId.endsWith("steeps for three minutes"))!.failureMessage!;
    expect(msg).toBe("AssertionError: expected 120 to be 180 // Object.is equality");
    expect(redactMessage("Error at /Users/someone/secret/app/x.ts\n    at foo (/a/b.js:1:1)", "/repo", "/Users/someone")).toBe("Error at ~…");
    expect(redactMessage("boom in /repo/src/a.ts", "/repo", "/home/x")).toBe("boom in src/a.ts");
    // Repository-relative paths with folders survive.
    expect(redactMessage("boom in /repo/src/lib/brew.ts at /opt/x/y.js", "/repo", "/home/x")).toBe("boom in src/lib/brew.ts at …");
  });

  it("produces a Test_Run the Server's schema accepts", () => {
    const run = { repo: "o/r", runId: "r1", commitSha: "a".repeat(40), runAt: 1, testFiles, results };
    expect(TestRunSchema.safeParse(run).success).toBe(true);
  });

  it("knows test files", () => {
    expect(isTestFile("src/a.test.ts")).toBe(true);
    expect(isTestFile("src/a.spec.tsx")).toBe(true);
    expect(isTestFile("src/a.ts")).toBe(false);
  });
});

describe("CI and git context", () => {
  it("reads the pull request number and head SHA from the GitHub Actions event", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rr-ci-"));
    const path = join(dir, "event.json");
    writeFileSync(path, JSON.stringify({ pull_request: { number: 42, head: { sha: "b".repeat(40) } } }));
    expect(await ciContext({ GITHUB_EVENT_PATH: path, GITHUB_SHA: "c".repeat(40) })).toEqual({ prNumber: 42, prHeadSha: "b".repeat(40), commitSha: "b".repeat(40) });
    expect(await ciContext({ GITHUB_SHA: "c".repeat(40) })).toEqual({ commitSha: "c".repeat(40) });
    expect(await ciContext({ GITHUB_EVENT_PATH: join(dir, "missing.json") })).toEqual({});
  });

  it("parses GitHub remotes", () => {
    expect(parseRemote("git@github.com:crypt-keepers/spellbook-web.git")).toBe("crypt-keepers/spellbook-web");
    expect(parseRemote("https://github.com/crypt-keepers/spellbook-web")).toBe("crypt-keepers/spellbook-web");
    expect(parseRemote("https://gitlab.com/a/b.git")).toBeNull();
  });

  it("keeps paths inside the repository", () => {
    expect(toRepoPath("/repo", "src/a.ts", "/repo")).toBe("src/a.ts");
    expect(toRepoPath("/repo", "/repo/src/a.ts", "/elsewhere")).toBe("src/a.ts");
    expect(toRepoPath("/repo", "../etc/passwd", "/repo")).toBeNull();
  });
});

describe("HTTP retries", () => {
  const res = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });

  it("reads Retry-After in seconds and as a date", () => {
    expect(retryAfterMs("3")).toBe(3000);
    expect(retryAfterMs(new Date(10_000).toUTCString(), 4_000)).toBe(6000);
    expect(retryAfterMs(null)).toBeNull();
    expect(retryAfterMs("soon")).toBeNull();
  });

  it("retries 429 with the server's Retry-After, then succeeds", async () => {
    const waits: number[] = [];
    const replies = [res(429, {}, { "retry-after": "2" }), res(503, {}), res(202, { ok: true })];
    const out = await request("POST", "http://x/api", {}, "t", { sleep: async (ms) => void waits.push(ms), fetch: async () => replies.shift()! });
    expect(out).toEqual({ ok: true });
    expect(waits).toEqual([2000, 1000]);
  });

  it("retries network errors and gives up with a network error", async () => {
    let calls = 0;
    const p = request("GET", "http://x/api", undefined, null, { attempts: 3, sleep: async () => undefined, fetch: async () => (calls++, Promise.reject(new TypeError("fetch failed"))) });
    await expect(p).rejects.toMatchObject({ status: 0, code: "network" });
    expect(calls).toBe(3);
  });

  it("doesn't retry a 400 and surfaces the server's error", async () => {
    let calls = 0;
    const p = request("POST", "http://x/api", {}, "t", { sleep: async () => undefined, fetch: async () => (calls++, res(400, { error: { code: "invalid_payload", message: "bad" } })) });
    await expect(p).rejects.toBeInstanceOf(HttpError);
    await expect(p).rejects.toMatchObject({ status: 400, code: "invalid_payload" });
    expect(calls).toBe(1);
  });
});

describe("lint counts", () => {
  it("ESLint: every linted file, with its error count", () => {
    expect([...eslintCounts([{ filePath: "/repo/a.ts", errorCount: 2 }, { filePath: "/repo/b.ts", errorCount: 0 }], "/repo")]).toEqual([
      ["a.ts", 2],
      ["b.ts", 0],
    ]);
  });
  it("oxlint: only errors count, and clean files report 0", () => {
    const m = oxlintCounts({ diagnostics: [{ filename: "a.ts", severity: "error" }, { filename: "a.ts", severity: "warning" }] }, ["a.ts", "b.ts"], "/repo");
    expect([...m]).toEqual([
      ["a.ts", 1],
      ["b.ts", 0],
    ]);
  });
});

describe("exit codes", () => {
  /** A throwaway git repository with an origin, and credentials pointing at a fake server. */
  async function setup() {
    const dir = mkdtempSync(join(tmpdir(), "rr-repo-"));
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
    execFileSync("git", ["-c", "user.email=a@b", "-c", "user.name=a", "commit", "-q", "--allow-empty", "-m", "x"], { cwd: dir });
    execFileSync("git", ["remote", "add", "origin", "git@github.com:crypt-keepers/spellbook-web.git"], { cwd: dir });
    const creds = join(dir, "creds.json");
    await writeCredentials({ current: "http://rr.test", profiles: { "http://rr.test": { token: "rr_x", realmId: "gh-1", realmName: "R" } } }, creds);
    const sent: { url: string; body: unknown }[] = [];
    const lines: string[] = [];
    const io = (status = 202): Io => ({
      out: (s) => lines.push(s),
      err: (s) => lines.push(s),
      cwd: dir,
      env: {},
      credentialsPath: creds,
      http: {
        attempts: 1,
        fetch: async (url, init) => {
          sent.push({ url: String(url), body: JSON.parse(String(init?.body ?? "null")) });
          return new Response(JSON.stringify(status < 300 ? { accepted: true, skippedFiles: [] } : { error: { code: "x", message: "nope" } }), { status });
        },
      },
    });
    const json = (failing: boolean): VitestJson => ({ testResults: [{ name: join(dir, "a.test.ts"), status: failing ? "failed" : "passed", assertionResults: [{ ancestorTitles: [], title: "t", status: failing ? "failed" : "passed", failureMessages: failing ? ["boom"] : [] }] }] });
    return { dir, io, json, sent, lines };
  }

  it("0 when tests pass, 1 when they fail; both are reported", async () => {
    const s = await setup();
    expect(await test(s.io(), [], { fromJson: s.json(false) })).toBe(EXIT.ok);
    expect(await test(s.io(), [], { fromJson: s.json(true) })).toBe(EXIT.failed);
    expect(s.sent.map((x) => x.url)).toEqual(["http://rr.test/api/test-runs", "http://rr.test/api/test-runs"]);
    expect((s.sent[1]!.body as { repo: string; results: { status: string }[] }).repo).toBe("crypt-keepers/spellbook-web");
  });

  it("2 when not logged in, but 0 in --quiet so editor hooks don't fail every save", async () => {
    const s = await setup();
    const io = { ...s.io(), credentialsPath: join(s.dir, "none.json") };
    expect(await test(io, [], { fromJson: s.json(false) })).toBe(EXIT.usage);
    expect(await test(io, [], { fromJson: s.json(false), quiet: true })).toBe(EXIT.ok);
    expect(s.sent).toEqual([]);
  });

  it("3 when the server can't be reached and the tests passed", async () => {
    const s = await setup();
    const io = { ...s.io(), http: { attempts: 1, fetch: async () => Promise.reject(new TypeError("fetch failed")) } };
    expect(await test(io, [], { fromJson: s.json(false) })).toBe(EXIT.network);
    expect(await test(io, [], { fromJson: s.json(true) })).toBe(EXIT.failed);
  });

  describe("rr note", () => {
    const reply = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });

    it("posts one scrubbed line through report_progress, with a status", async () => {
      const s = await setup();
      const sent: { url: string; auth: string | null; body: unknown }[] = [];
      const io: Io = { ...s.io(), http: { attempts: 1, fetch: async (url, init) => (sent.push({ url: String(url), auth: new Headers(init?.headers).get("authorization"), body: JSON.parse(String(init?.body)) }), new Response(JSON.stringify({ ok: true }))) } };
      expect(await note(io, ["Fixed", "the", "checkout"], {})).toBe(EXIT.ok);
      const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: s.dir }).toString().trim();
      expect(await note(io, [`done in ${root}/src/a.ts\nGITHUB_TOKEN=ghp_${"a".repeat(36)} /Users/someone/x/y ${"z".repeat(200)}`], { status: "done" })).toBe(EXIT.ok);
      expect(sent[0]).toEqual({ url: "http://rr.test/api/mcp/report_progress", auth: "Bearer rr_x", body: { message: "Fixed the checkout" } });
      const second = sent[1]!.body as { message: string; status: string };
      expect(second.status).toBe("done");
      expect(second.message.length).toBeLessThanOrEqual(80);
      expect(second.message).toMatch(/^done in src\/a\.ts /);
      expect(second.message).not.toMatch(/ghp_|Users|\n/);
    });

    it("refuses an empty note or an unknown status before sending anything", async () => {
      const s = await setup();
      expect(await note(s.io(), ["  \n "], { quiet: true })).toBe(EXIT.usage);
      expect(await note(s.io(), ["x"], { status: "great" })).toBe(EXIT.usage);
      expect(s.sent).toEqual([]);
    });

    it("says why a note wasn't shown, and stays silent and 0 with --quiet", async () => {
      const s = await setup();
      const cases: [Io, number][] = [
        [{ ...s.io(), credentialsPath: join(s.dir, "none.json") }, EXIT.usage],
        [{ ...s.io(), http: { attempts: 1, fetch: reply({ ok: false, message: "No Familiar is connected for this account." }) } }, EXIT.usage],
        [{ ...s.io(), http: { attempts: 1, fetch: reply({ error: { code: "x", message: "nope" } }, 401) } }, EXIT.usage],
        [{ ...s.io(), http: { attempts: 1, fetch: async () => Promise.reject(new TypeError("fetch failed")) } }, EXIT.network],
      ];
      for (const [io, code] of cases) {
        s.lines.length = 0;
        expect(await note(io, ["hello"], {})).toBe(code);
        expect(s.lines).toHaveLength(1);
        s.lines.length = 0;
        expect(await note(io, ["hello"], { quiet: true })).toBe(EXIT.ok);
        expect(s.lines).toEqual([]);
      }
    });
  });

  it("lint: 1 with errors, 0 when clean", async () => {
    const s = await setup();
    writeFileSync(join(s.dir, "a.ts"), "x");
    expect(await lint(s.io(), ["a.ts"], { counts: new Map([["a.ts", 2]]) })).toBe(EXIT.failed);
    expect(await lint(s.io(), ["a.ts"], { counts: new Map([["a.ts", 0]]) })).toBe(EXIT.ok);
    expect((s.sent[0]!.body as { files: unknown }).files).toEqual([{ path: "a.ts", errorCount: 2 }]);
  });
});
