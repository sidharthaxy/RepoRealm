import { execFile } from "node:child_process";
import { realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await run("git", args, { cwd, maxBuffer: 64 * 1024 * 1024 });
  return stdout.trim();
}

export async function repoRoot(cwd: string): Promise<string> {
  try {
    return await git(cwd, ["rev-parse", "--show-toplevel"]);
  } catch {
    throw new Error("Not inside a git repository.");
  }
}

export async function headSha(root: string): Promise<string> {
  return git(root, ["rev-parse", "HEAD"]);
}

/** `owner/name` from `github.com:owner/name.git` or `https://github.com/owner/name(.git)`. */
export function parseRemote(url: string): string | null {
  const m = url.trim().match(/github\.com[:/]+([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/);
  return m ? `${m[1]}/${m[2]}` : null;
}

/** The GitHub repository: `.reporealm.json` `{ "repo": "owner/name" }`, else the `origin` remote. */
export async function repoName(root: string): Promise<string> {
  try {
    const cfg = JSON.parse(await readFile(join(root, ".reporealm.json"), "utf8")) as { repo?: unknown };
    if (typeof cfg.repo === "string" && cfg.repo.includes("/")) return cfg.repo;
  } catch {
    // no config file
  }
  let url = "";
  try {
    url = await git(root, ["remote", "get-url", "origin"]);
  } catch {
    // no origin
  }
  const name = parseRemote(url);
  if (!name) throw new Error("Can't tell which GitHub repository this is. Add .reporealm.json with { \"repo\": \"owner/name\" }.");
  return name;
}

export async function trackedFiles(root: string): Promise<string[]> {
  const out = await git(root, ["ls-files", "-z"]);
  return out.split("\0").filter(Boolean);
}

/** A repository-relative POSIX path, or null for a path outside the repository. */
export function toRepoPath(root: string, file: string, cwd = process.cwd()): string | null {
  const abs = isAbsolute(file) ? file : resolve(cwd, file);
  const inside = (r: string, f: string) => {
    const rel = relative(r, f);
    return !rel || rel.startsWith("..") || isAbsolute(rel) ? null : rel.split(sep).join("/");
  };
  // Symlinked folders (macOS /var → /private/var) make the same file look outside; compare real paths too.
  return inside(root, abs) ?? inside(real(root), real(abs));
}

/** The real path of `p`, resolving symlinks in its deepest existing ancestor (the file may be gone). */
function real(p: string): string {
  let head = p;
  const tail: string[] = [];
  for (;;) {
    try {
      return join(realpathSync(head), ...tail.reverse());
    } catch {
      const up = dirname(head);
      if (up === head) return p;
      tail.push(basename(head));
      head = up;
    }
  }
}
