import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { toRepoPath } from "./git.ts";

const run = promisify(execFile);

export type Linter = "eslint" | "oxlint";

export const LINTABLE = /\.(c|m)?(j|t)sx?$/;

/** ESLint's JSON formatter: one entry per linted file, with its error count. */
export interface EslintJson {
  filePath: string;
  errorCount: number;
}

/** oxlint's JSON output: diagnostics only (files without problems aren't listed). */
export interface OxlintJson {
  diagnostics: { filename: string; severity: string }[];
}

/** Error counts per repository-relative file. Every linted file is listed, with 0 when clean. */
export function eslintCounts(json: EslintJson[], root: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const f of json) {
    const rel = toRepoPath(root, f.filePath, root);
    if (rel) m.set(rel, (m.get(rel) ?? 0) + (f.errorCount ?? 0));
  }
  return m;
}

export function oxlintCounts(json: OxlintJson, files: string[], root: string): Map<string, number> {
  const m = new Map<string, number>(files.map((f) => [f, 0]));
  for (const d of json.diagnostics ?? []) {
    if (d.severity !== "error") continue;
    const rel = toRepoPath(root, d.filename, root);
    if (rel) m.set(rel, (m.get(rel) ?? 0) + 1);
  }
  return m;
}

function bin(root: string, name: string): string | null {
  let dir = root;
  for (;;) {
    const b = join(dir, "node_modules", ".bin", name);
    if (existsSync(b)) return b;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

/** The project's linter: ESLint if installed, else oxlint. */
export function detectLinter(root: string): { linter: Linter; bin: string } | null {
  const eslint = bin(root, "eslint");
  if (eslint) return { linter: "eslint", bin: eslint };
  const ox = bin(root, "oxlint");
  if (ox) return { linter: "oxlint", bin: ox };
  return null;
}

/** Lint repository-relative files and count errors per file. */
export async function runLinter(root: string, files: string[], choice?: Linter): Promise<Map<string, number>> {
  const found = choice ? { linter: choice, bin: bin(root, choice) } : detectLinter(root);
  if (!found?.bin) throw new Error(choice ? `${choice} isn't installed in this project.` : "No linter found (install ESLint or oxlint).");
  if (files.length === 0) return new Map();
  const args = found.linter === "eslint" ? ["--format", "json", "--no-warn-ignored", ...files] : ["-f", "json", ...files];
  let stdout = "";
  try {
    stdout = (await run(found.bin, args, { cwd: root, maxBuffer: 256 * 1024 * 1024 })).stdout;
  } catch (err) {
    // Linters exit non-zero when they find errors; their JSON is still on stdout.
    stdout = (err as { stdout?: string }).stdout ?? "";
    if (!stdout.trim()) throw new Error(`${found.linter} failed: ${(err as Error).message}`);
  }
  const json = JSON.parse(stdout) as unknown;
  return found.linter === "eslint" ? eslintCounts(json as EslintJson[], root) : oxlintCounts(json as OxlintJson, files, root);
}
