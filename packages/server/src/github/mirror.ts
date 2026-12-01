import { mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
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
async function openMirror(opts: MirrorOptions, fetch: boolean): Promise<{ repo: SimpleGit; ref: string; fetchNow: () => Promise<void> }> {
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
  return { repo, ref, fetchNow };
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
