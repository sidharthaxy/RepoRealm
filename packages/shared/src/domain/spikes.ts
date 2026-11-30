import { newerRun, type FileRun } from "./ghosts.ts";

/**
 * The Spike_Trap reducer for one repository (Requirement 9.1). Pure and state-setting.
 * A file has Spike_Traps exactly while its latest lint run reports errors.
 */

export interface LintFileRec extends FileRun {
  filePath: string;
  errorCount: number;
}

export interface SpikeState {
  files: Record<string, LintFileRec>;
}

export interface LintRunEvent {
  runId: string;
  runAt: number;
  files: { path: string; errorCount: number }[];
}

export interface SpikeChanges {
  /** Files whose error count changed (including to and from 0). */
  changed: LintFileRec[];
  skippedFiles: string[];
}

export const EMPTY_SPIKES: SpikeState = { files: {} };

/** At most this many traps per file. */
export const MAX_TRAPS_PER_FILE = 3;

export function trapsFor(errorCount: number): number {
  return Math.min(MAX_TRAPS_PER_FILE, Math.max(0, errorCount));
}

export function applyLintRun(state: SpikeState, run: LintRunEvent): { state: SpikeState; changes: SpikeChanges } {
  const changes: SpikeChanges = { changed: [], skippedFiles: [] };
  const at: FileRun = { runAt: run.runAt, runId: run.runId };
  // If a file is listed twice, its largest count wins (deterministic for one run).
  const counts = new Map<string, number>();
  for (const f of run.files) counts.set(f.path, Math.max(counts.get(f.path) ?? 0, f.errorCount));
  const files = { ...state.files };
  let applied = false;
  for (const [path, errorCount] of [...counts].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const prev = state.files[path];
    if (!newerRun(at, prev)) {
      changes.skippedFiles.push(path);
      continue;
    }
    applied = true;
    const rec: LintFileRec = { filePath: path, errorCount, runAt: run.runAt, runId: run.runId };
    files[path] = rec;
    if ((prev?.errorCount ?? 0) !== errorCount) changes.changed.push(rec);
  }
  return applied ? { state: { files }, changes } : { state, changes };
}

/** Files that currently have Spike_Traps. */
export function spikyFiles(state: SpikeState): LintFileRec[] {
  return Object.values(state.files)
    .filter((f) => f.errorCount > 0)
    .sort((a, b) => (a.filePath < b.filePath ? -1 : a.filePath > b.filePath ? 1 : 0));
}
