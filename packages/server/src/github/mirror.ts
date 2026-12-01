import { spawn } from "node:child_process";
import { mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { capDiff, DIFF_MAX_BYTES, isBinaryDiff, isDiffPath } from "@reporealm/shared";
import { simpleGit, type SimpleGit } from "simple-git";

/**
 * A blobless bare clone per repository, used only for commit history: `git log` walks
 * commits and trees without downloading file contents. The installation token is passed as
 * a one-off HTTP header and never written to git config or logs.
 */

/** How far back to look. Files untouched for longer count as stale (Gravestones need 90 days). */
const HISTORY_DAYS = 400;
/**
 * Longest a git command may go without output before it is killed, so a stuck clone or fetch
 * can't stall a Realm's Event_Queue. Clone and fetch run with `--progress`, so a slow but
 * moving transfer keeps printing and isn't cut off.
 */
export const GIT_TIMEOUT_MS = 20_000;

export interface MirrorOptions {
  dir: string;
  fullName: string;
  branch: string;
  token: string;
  url?: string;
  timeoutMs?: number;
}

/** Clone the mirror if it is missing; fetch the default branch when `fetch` is set (always after a clone). */
async function openMirror(opts: MirrorOptions, fetch: boolean): Promise<{ repo: SimpleGit; ref: string; fetchNow: () => Promise<void>; repoDir: string; header: string; url: string }> {
  const { dir, fullName, branch, token } = opts;
  const url = opts.url ?? `https://github.com/${fullName}.git`;
  const header = `http.extraheader=AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`;
  const repoDir = join(dir, fullName.replace(/[^A-Za-z0-9._-]/g, "_") + ".git");
  await mkdir(dir, { recursive: true });
  const exists = await stat(join(repoDir, "HEAD")).then(
    () => true,
    () => false,
  );
  const timeout = { block: opts.timeoutMs ?? GIT_TIMEOUT_MS };
  const ref = `refs/heads/${branch}`;
  if (!exists) await simpleGit({ config: [header], timeout }).clone(url, repoDir, ["--bare", "--filter=blob:none", "--no-tags", "--single-branch", "--progress", `--branch=${branch}`]);
  const repo = simpleGit({ baseDir: repoDir, config: [header], timeout });
  const fetchNow = async () => {
    await repo.fetch(url, `+${ref}:${ref}`, { "--filter": "blob:none", "--no-tags": null, "--progress": null });
  };
  if (exists && fetch) await fetchNow();
  return { repo, ref, fetchNow, repoDir, header, url };
}

/** Last-modified time per path from `git log --name-only` output (newest commit first). */
async function timesFrom(repo: SimpleGit, rev: string): Promise<Map<string, number>> {
  const log = await repo.raw(["log", rev, `--since=${HISTORY_DAYS}.days`, "--format=%x00%ct", "--name-only", "--no-renames"]);
  const times = new Map<string, number>();
  let at = 0;
  for (const line of log.split("\n")) {
    if (line.startsWith("\u0000")) at = Number(line.slice(1)) * 1000;
    else if (line && !times.has(line)) times.set(line, at);
  }
  return times;
}

export async function lastModifiedTimes(opts: MirrorOptions): Promise<{ sha: string; times: Map<string, number> }> {
  const { repo, ref } = await openMirror(opts, true);
  const sha = (await repo.revparse([ref])).trim();
  return { sha, times: await timesFrom(repo, ref) };
}

/** The default branch's latest commits, newest first, with first-line messages (Requirement 34.1). */
export async function commitLog(opts: MirrorOptions & { limit: number }): Promise<{ sha: string; date: number; message: string }[]> {
  const { repo, ref } = await openMirror(opts, true);
  const limit = Math.max(1, Math.min(500, Math.floor(opts.limit)));
  const out = await repo.raw(["log", ref, "--first-parent", `--max-count=${limit}`, "--format=%H%x00%ct%x00%B%x1e"]);
  return out
    .split("\u001e")
    .map((rec) => rec.replace(/^\n+/, ""))
    .filter(Boolean)
    .map((rec) => {
      const [sha = "", ct = "0", body = ""] = rec.split("\u0000");
      return { sha: sha.trim(), date: Number(ct) * 1000, message: (body.split("\n")[0] ?? "").trim().slice(0, 200) };
    })
    .filter((c) => /^[0-9a-f]{40,64}$/.test(c.sha));
}

/**
 * Last-modified times up to a default-branch commit (Requirement 34.2), or null when the commit
 * isn't on the default branch. Fetches once if the mirror doesn't have the commit yet.
 */
export async function timesAt(opts: MirrorOptions & { sha: string }): Promise<Map<string, number> | null> {
  if (!/^[0-9a-f]{7,64}$/i.test(opts.sha)) return null;
  const { repo, ref, fetchNow } = await openMirror(opts, false);
  // git exits non-zero without a word for these, so read their output rather than their status.
  const full = () => repo.raw(["rev-parse", "--verify", "--quiet", `${opts.sha}^{commit}`]).then(
    (out) => out.trim(),
    () => "",
  );
  let sha = await full();
  if (!sha) {
    await fetchNow();
    sha = await full();
    if (!sha) return null;
  }
  const base = await repo.raw(["merge-base", sha, ref]).then(
    (out) => out.trim(),
    () => "",
  );
  if (base !== sha) return null;
  return timesFrom(repo, sha);
}

/* ---------------- Diff_View (Requirement 33) ---------------- */

export interface MirrorDiff {
  text: string;
  truncated: boolean;
  binary: boolean;
  /** The merge base (pull requests). */
  base?: string;
  /** The pull request's head, or the commit of a latest change. */
  head: string;
}

/**
 * Diff flags that keep git from running anything configured outside RepoRealm (external diff
 * tools, textconv filters) and from colouring the output. Paths are taken literally
 * (`--literal-pathspecs`), so a path is a file name, never a glob or pathspec magic.
 */
const DIFF_FLAGS = ["--no-color", "--no-ext-diff", "--no-textconv", "--no-renames"];

/**
 * Run git and keep at most DIFF_MAX_BYTES of its output, killing it once there is more, so a
 * huge generated file is never read whole. Killed after `timeoutMs` without output. The auth
 * header goes on the command (like simple-git's `config`) because blobs of the blobless mirror
 * are fetched lazily while git diffs.
 */
function gitCapped(repoDir: string, header: string, args: string[], timeoutMs: number): Promise<{ out: string; more: boolean }> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", ["-c", header, ...args], { cwd: repoDir, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
    const chunks: Buffer[] = [];
    let size = 0;
    let more = false;
    let timedOut = false;
    let err = "";
    let timer = setTimeout(() => ((timedOut = true), child.kill("SIGKILL")), timeoutMs);
    const bump = () => {
      clearTimeout(timer);
      timer = setTimeout(() => ((timedOut = true), child.kill("SIGKILL")), timeoutMs);
    };
    child.stdout.on("data", (b: Buffer) => {
      bump();
      if (more) return;
      if (size + b.length > DIFF_MAX_BYTES) {
        chunks.push(b.subarray(0, DIFF_MAX_BYTES - size));
        size = DIFF_MAX_BYTES;
        more = true;
        child.kill("SIGTERM");
        return;
      }
      chunks.push(b);
      size += b.length;
    });
    child.stderr.on("data", (b: Buffer) => {
      bump();
      if (err.length < 2000) err += b.toString("utf8");
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (timedOut && !more) return reject(new Error(`git ${args.find((a) => !a.startsWith("-"))} timeout after ${timeoutMs} ms without output`));
      if (code !== 0 && !more) return reject(new Error(`git ${args.find((a) => !a.startsWith("-"))} failed: ${err.trim().split("\n")[0]?.slice(0, 200) ?? ""}`));
      resolve({ out: Buffer.concat(chunks).toString("utf8"), more });
    });
  });
}

/** Capped output as a Diff_View: binary refused, cut at the line and byte caps; null when empty. */
function diffFrom(r: { out: string; more: boolean }, ids: { base?: string; head: string }): MirrorDiff | null {
  let out = r.out.replace(/^\n+/, "");
  // Cut at the byte cap mid-line: drop the partial line.
  if (r.more) out = out.slice(0, out.lastIndexOf("\n") + 1);
  if (!out.trim() && !r.more) return null;
  if (isBinaryDiff(out)) return { text: "", truncated: false, binary: true, ...ids };
  const c = capDiff(out);
  return { text: c.text, truncated: c.truncated || r.more, binary: false, ...ids };
}

function checkTarget(path: string, pr?: number): void {
  if (!isDiffPath(path)) throw new Error("invalid diff path");
  if (pr !== undefined && (!Number.isInteger(pr) || pr <= 0)) throw new Error("invalid pull request number");
}

/**
 * One file's diff in a pull request against its merge base with the default branch
 * (Requirement 33.1). Fetches the default branch and `refs/pull/<n>/head` into the mirror (as
 * `refs/rr/pr/<n>`) on demand. Null when the pull request doesn't change the file or GitHub
 * has no such pull request.
 */
export async function prDiff(opts: MirrorOptions & { pr: number; path: string }): Promise<MirrorDiff | null> {
  checkTarget(opts.path, opts.pr);
  const { repo, ref, repoDir, header, url } = await openMirror(opts, false);
  const prRef = `refs/rr/pr/${opts.pr}`;
  try {
    await repo.raw(["fetch", "--filter=blob:none", "--no-tags", "--progress", url, `+${ref}:${ref}`, `+refs/pull/${opts.pr}/head:${prRef}`]);
  } catch (err) {
    if (/couldn't find remote ref/i.test(String((err as Error).message))) return null;
    throw err;
  }
  const head = (await repo.raw(["rev-parse", "--verify", `${prRef}^{commit}`])).trim();
  const base = (await repo.raw(["merge-base", ref, prRef])).trim();
  const r = await gitCapped(repoDir, header, ["--literal-pathspecs", "diff", ...DIFF_FLAGS, base, head, "--", opts.path], opts.timeoutMs ?? GIT_TIMEOUT_MS);
  return diffFrom(r, { base, head });
}

/**
 * One file's latest default-branch change (Requirement 33.2): the newest first-parent commit of
 * the default branch that changed it, shown against its first parent. Null when no commit did.
 */
export async function latestDiff(opts: MirrorOptions & { path: string }): Promise<MirrorDiff | null> {
  checkTarget(opts.path);
  const { repo, ref, repoDir, header } = await openMirror(opts, true);
  const sha = (await repo.raw(["--literal-pathspecs", "log", "-1", "--first-parent", "--format=%H", ref, "--", opts.path])).trim();
  if (!/^[0-9a-f]{40,64}$/.test(sha)) return null;
  const r = await gitCapped(repoDir, header, ["--literal-pathspecs", "show", ...DIFF_FLAGS, "--diff-merges=first-parent", "--format=", sha, "--", opts.path], opts.timeoutMs ?? GIT_TIMEOUT_MS);
  return diffFrom(r, { head: sha });
}
