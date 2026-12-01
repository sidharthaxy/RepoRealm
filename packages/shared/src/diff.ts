/**
 * Diff_View limits and helpers (Requirement 33), shared by the Server's GitHub port, the
 * simulation's demo diffs, and the Client. Pure: no I/O.
 */

/** The most lines a Diff_View shows (Requirement 33.5). */
export const DIFF_MAX_LINES = 2000;
/** The most bytes (UTF-8) a Diff_View shows (Requirement 33.5). */
export const DIFF_MAX_BYTES = 256 * 1024;
/** The most changed files listed for one pull request. */
export const PULL_FILES_MAX = 300;
/** The longest repository path a Diff_View accepts. */
export const DIFF_PATH_MAX = 300;

/**
 * A repository-relative file path that is safe to hand to git after `--`: no leading `/`,
 * `-`, or `:` (pathspec magic), no `.` or `..` segments, no empty segments, no backslashes,
 * no control characters, at most DIFF_PATH_MAX characters.
 */
export function isDiffPath(path: string): boolean {
  if (typeof path !== "string" || path.length === 0 || path.length > DIFF_PATH_MAX) return false;
  if (path.startsWith("-") || path.startsWith("/") || path.startsWith(":")) return false;
  if (path.includes("\\") || /\p{Cc}/u.test(path)) return false;
  return path.split("/").every((s) => s !== "" && s !== "." && s !== "..");
}

function utf8Length(s: string): number {
  let n = 0;
  for (let k = 0; k < s.length; k++) {
    const c = s.charCodeAt(k);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && k + 1 < s.length) {
      n += 4;
      k++;
    } else n += 3;
  }
  return n;
}

/** Cut a unified diff at DIFF_MAX_LINES lines and DIFF_MAX_BYTES bytes, on a line boundary. */
export function capDiff(text: string, limits: { lines?: number; bytes?: number } = {}): { text: string; truncated: boolean } {
  const maxLines = limits.lines ?? DIFF_MAX_LINES;
  const maxBytes = limits.bytes ?? DIFF_MAX_BYTES;
  const lines = text.split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  const kept: string[] = [];
  let bytes = 0;
  for (const line of lines) {
    const size = utf8Length(line) + 1;
    if (kept.length >= maxLines || bytes + size > maxBytes) return { text: kept.length ? kept.join("\n") + "\n" : "", truncated: true };
    kept.push(line);
    bytes += size;
  }
  return { text: kept.length ? kept.join("\n") + "\n" : "", truncated: false };
}

/** Whether git described the change as binary instead of showing lines. */
export function isBinaryDiff(text: string): boolean {
  return /^Binary files .* differ$/m.test(text) || /^GIT binary patch$/m.test(text);
}

/** Added and deleted line counts of a unified diff (headers excluded). */
export function diffStat(text: string): { additions: number; deletions: number } {
  let additions = 0;
  let deletions = 0;
  let inHunk = false;
  for (const line of text.split("\n")) {
    if (line.startsWith("@@")) inHunk = true;
    else if (line.startsWith("diff --git ")) inHunk = false;
    else if (inHunk && line.startsWith("+")) additions++;
    else if (inHunk && line.startsWith("-")) deletions++;
  }
  return { additions, deletions };
}
