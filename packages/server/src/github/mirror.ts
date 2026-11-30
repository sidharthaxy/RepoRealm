import { mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { simpleGit } from "simple-git";

/**
 * A blobless bare clone per repository, used only for last-modified times: `git log`
 * walks commits and trees without downloading file contents. The installation token is
 * passed as a one-off HTTP header and never written to git config or logs.
 */

/** How far back to look. Files untouched for longer count as stale (Gravestones need 90 days). */
const HISTORY_DAYS = 400;
/**
 * Longest a git command may go without output before it is killed, so a stuck clone or fetch
 * can't stall a Realm's Event_Queue. Clone and fetch run with `--progress`, so a slow but
 * moving transfer keeps printing and isn't cut off.
 */
export const GIT_TIMEOUT_MS = 20_000;

export async function lastModifiedTimes(opts: { dir: string; fullName: string; branch: string; token: string; url?: string; timeoutMs?: number }): Promise<{ sha: string; times: Map<string, number> }> {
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
  const git = simpleGit({ config: [header], timeout });
  const ref = `refs/heads/${branch}`;
  if (!exists) await git.clone(url, repoDir, ["--bare", "--filter=blob:none", "--no-tags", "--single-branch", "--progress", `--branch=${branch}`]);
  const repo = simpleGit({ baseDir: repoDir, config: [header], timeout });
  if (exists) await repo.fetch(url, `+${ref}:${ref}`, { "--filter": "blob:none", "--no-tags": null, "--progress": null });
  const sha = (await repo.revparse([ref])).trim();
  const log = await repo.raw(["log", ref, `--since=${HISTORY_DAYS}.days`, "--format=%x00%ct", "--name-only", "--no-renames"]);
  const times = new Map<string, number>();
  let at = 0;
  for (const line of log.split("\n")) {
    if (line.startsWith("\u0000")) at = Number(line.slice(1)) * 1000;
    else if (line && !times.has(line)) times.set(line, at);
  }
  return { sha, times };
}
