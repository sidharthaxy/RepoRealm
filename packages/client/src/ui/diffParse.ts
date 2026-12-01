/**
 * A small unified-diff parser for the Diff_View panel (Requirement 33): files, their header
 * lines, and hunks with old and new line numbers. Read-only display; tolerant of truncated
 * input (a cut-off hunk just ends early).
 */

export type DiffLineKind = "add" | "del" | "ctx" | "note";

export interface DiffLine {
  kind: DiffLineKind;
  /** The line without its leading `+`, `-`, or space. */
  text: string;
  /** Line number in the old file (context and deletions). */
  old?: number;
  /** Line number in the new file (context and additions). */
  new?: number;
}

export interface DiffHunk {
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  /** The function or section git printed after the second `@@`. */
  section: string;
  lines: DiffLine[];
}

export interface DiffFileBlock {
  oldPath: string | null;
  newPath: string | null;
  /** `diff --git`, `index`, `new file mode`, … lines before the first hunk. */
  meta: string[];
  hunks: DiffHunk[];
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/;

function pathOf(line: string, prefix: string): string | null {
  const p = line.slice(4).replace(/\t.*$/, "");
  if (p === "/dev/null") return null;
  return p.startsWith(prefix) ? p.slice(prefix.length) : p;
}

export function parseUnifiedDiff(text: string): DiffFileBlock[] {
  const files: DiffFileBlock[] = [];
  let file: DiffFileBlock | null = null;
  let hunk: DiffHunk | null = null;
  let oldNo = 0;
  let newNo = 0;
  const lines = text.split("\n");
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  const newFile = (): DiffFileBlock => {
    const f: DiffFileBlock = { oldPath: null, newPath: null, meta: [], hunks: [] };
    files.push(f);
    hunk = null;
    return f;
  };
  for (const line of lines) {
    if (line.startsWith("diff --git ")) {
      file = newFile();
      file.meta.push(line);
      const m = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
      if (m) {
        file.oldPath = m[1]!;
        file.newPath = m[2]!;
      }
      continue;
    }
    const h = HUNK.exec(line);
    if (h) {
      file ??= newFile();
      hunk = { header: line, oldStart: Number(h[1]), oldLines: h[2] === undefined ? 1 : Number(h[2]), newStart: Number(h[3]), newLines: h[4] === undefined ? 1 : Number(h[4]), section: h[5] ?? "", lines: [] };
      file.hunks.push(hunk);
      oldNo = hunk.oldStart;
      newNo = hunk.newStart;
      continue;
    }
    if (!hunk) {
      file ??= newFile();
      if (line.startsWith("--- ")) file.oldPath = pathOf(line, "a/");
      else if (line.startsWith("+++ ")) file.newPath = pathOf(line, "b/");
      file.meta.push(line);
      continue;
    }
    const cur: DiffHunk = hunk;
    const c = line[0];
    if (c === "+") cur.lines.push({ kind: "add", text: line.slice(1), new: newNo++ });
    else if (c === "-") cur.lines.push({ kind: "del", text: line.slice(1), old: oldNo++ });
    else if (c === "\\") cur.lines.push({ kind: "note", text: line.slice(1).trim() });
    // A blank line inside a hunk is an empty context line whose space was stripped.
    else if (c === " " || line === "") cur.lines.push({ kind: "ctx", text: line.slice(1), old: oldNo++, new: newNo++ });
    else {
      // Anything else ends the hunk (and belongs to the file's header lines).
      hunk = null;
      file!.meta.push(line);
    }
  }
  return files;
}

/** A link to GitHub only when it is https (Requirement 33.3). */
export function safeGitHubUrl(url: string): string | undefined {
  return url.startsWith("https://") ? url : undefined;
}
