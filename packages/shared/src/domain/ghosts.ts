/**
 * The Ghost reducer for one repository (Requirement 6). Pure and state-setting: it takes the
 * state and an event and returns the new state with what changed. It never reads the clock
 * (claims take `now`) and never awards XP.
 */

export interface GhostRec {
  testId: string;
  testFile: string;
  message: string;
  claimantId?: string;
  /** Epoch ms of the claim or of the claimant's latest activity on it. */
  claimedAt?: number;
}

/** The latest run applied to a test file. Runs are ordered by `runAt`, then `runId`. */
export interface FileRun {
  runAt: number;
  runId: string;
}

export interface GhostState {
  files: Record<string, FileRun>;
  ghosts: Record<string, GhostRec>;
}

export interface TestRunEvent {
  runId: string;
  runAt: number;
  testFiles: string[];
  results: { testId: string; testFile: string; status: "pass" | "fail" | "skip"; failureMessage?: string }[];
}

export interface GhostChanges {
  risen: GhostRec[];
  banished: GhostRec[];
  /** Still failing, with a new message (the Claim is kept). */
  updated: GhostRec[];
  appliedFiles: string[];
  /** Files skipped because a newer run already covered them. */
  skippedFiles: string[];
}

export const EMPTY_GHOSTS: GhostState = { files: {}, ghosts: {} };

const MAX_MESSAGE = 2000;

export function newerRun(a: FileRun, b: FileRun | undefined): boolean {
  if (!b) return true;
  if (a.runAt !== b.runAt) return a.runAt > b.runAt;
  return a.runId > b.runId;
}

/** How far a client's `runAt` may lag behind, or run ahead of, the Server's clock. */
export const RUN_AT_WINDOW = { pastMs: 10 * 60_000, futureMs: 60_000 } as const;

/**
 * The `runAt` the Server applies for a run a client stamped `runAt`: clamped to
 * [now − 10 min, now + 1 min], so a skewed or hostile clock can't pin a file's state far
 * into the future. Runs inside the window keep their order (Property 1); the reducers still
 * take `runAt` as input and the host decides it.
 */
export function clampRunAt(runAt: number, now: number): number {
  return Math.min(now + RUN_AT_WINDOW.futureMs, Math.max(now - RUN_AT_WINDOW.pastMs, runAt));
}

function noChanges(): GhostChanges {
  return { risen: [], banished: [], updated: [], appliedFiles: [], skippedFiles: [] };
}

/**
 * Apply a Test_Run. For each test file it covers, if the run is newer than the last one
 * applied to that file, that file's Ghosts become exactly the run's failing tests.
 */
export function applyTestRun(state: GhostState, run: TestRunEvent): { state: GhostState; changes: GhostChanges } {
  const changes = noChanges();
  const files = new Set<string>(run.testFiles);
  for (const r of run.results) files.add(r.testFile);
  const at: FileRun = { runAt: run.runAt, runId: run.runId };

  // The failing tests of this run, per file. A test listed twice fails if any entry fails.
  const failing = new Map<string, Map<string, string>>();
  for (const r of run.results) {
    let m = failing.get(r.testFile);
    if (!m) failing.set(r.testFile, (m = new Map()));
    if (r.status === "fail") m.set(r.testId, (m.get(r.testId) ?? (r.failureMessage || "Test failed")).slice(0, MAX_MESSAGE));
  }

  const nextFiles = { ...state.files };
  const nextGhosts = { ...state.ghosts };
  for (const file of [...files].sort()) {
    if (!newerRun(at, state.files[file])) {
      changes.skippedFiles.push(file);
      continue;
    }
    nextFiles[file] = at;
    changes.appliedFiles.push(file);
    const now = failing.get(file) ?? new Map<string, string>();
    for (const g of Object.values(state.ghosts)) {
      if (g.testFile !== file || now.has(g.testId)) continue;
      delete nextGhosts[g.testId];
      changes.banished.push(g);
    }
    for (const [testId, message] of [...now].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      const prev = state.ghosts[testId];
      if (!prev) {
        const g: GhostRec = { testId, testFile: file, message };
        nextGhosts[testId] = g;
        changes.risen.push(g);
      } else if (prev.message !== message) {
        const g: GhostRec = { ...prev, message };
        nextGhosts[testId] = g;
        changes.updated.push(g);
      }
    }
  }
  if (changes.appliedFiles.length === 0) return { state, changes };
  return { state: { files: nextFiles, ghosts: nextGhosts }, changes };
}

/** A test file left the default branch: its Ghosts go with it (Requirement 6.7). */
export function applyFileDeleted(state: GhostState, testFile: string): { state: GhostState; changes: GhostChanges } {
  const changes = noChanges();
  const ghosts = { ...state.ghosts };
  for (const g of Object.values(state.ghosts)) {
    if (g.testFile !== testFile) continue;
    delete ghosts[g.testId];
    changes.banished.push(g);
  }
  if (changes.banished.length === 0 && !(testFile in state.files)) return { state, changes };
  const files = { ...state.files };
  delete files[testFile];
  return { state: { files, ghosts }, changes };
}

export type ClaimResult = { ok: true; state: GhostState; ghost: GhostRec } | { ok: false; reason: "missing" | "taken" };

/** Claim a Ghost. Re-claiming your own Ghost refreshes the Claim. */
export function claimGhost(state: GhostState, testId: string, playerId: string, now: number): ClaimResult {
  const g = state.ghosts[testId];
  if (!g) return { ok: false, reason: "missing" };
  if (g.claimantId && g.claimantId !== playerId) return { ok: false, reason: "taken" };
  const ghost: GhostRec = { ...g, claimantId: playerId, claimedAt: now };
  return { ok: true, ghost, state: { files: state.files, ghosts: { ...state.ghosts, [testId]: ghost } } };
}

/** Release a Claim; only its holder can. */
export function releaseGhost(state: GhostState, testId: string, playerId: string): { state: GhostState; released: GhostRec | null } {
  const g = state.ghosts[testId];
  if (!g || g.claimantId !== playerId) return { state, released: null };
  const ghost: GhostRec = { testId: g.testId, testFile: g.testFile, message: g.message };
  return { state: { files: state.files, ghosts: { ...state.ghosts, [testId]: ghost } }, released: ghost };
}

/** The claimant ran tests on these files: their Claims there count as active again. */
export function touchClaims(state: GhostState, playerId: string, files: readonly string[], now: number): GhostState {
  const set = new Set(files);
  let ghosts: Record<string, GhostRec> | null = null;
  for (const g of Object.values(state.ghosts)) {
    if (g.claimantId !== playerId || !set.has(g.testFile) || g.claimedAt === now) continue;
    ghosts ??= { ...state.ghosts };
    ghosts[g.testId] = { ...g, claimedAt: now };
  }
  return ghosts ? { files: state.files, ghosts } : state;
}

/** Drop Claims with no activity for `timeoutMs` (Requirement 10.1). */
export function expireClaims(state: GhostState, now: number, timeoutMs: number): { state: GhostState; expired: GhostRec[] } {
  const expired: GhostRec[] = [];
  const ghosts = { ...state.ghosts };
  for (const g of Object.values(state.ghosts)) {
    if (!g.claimantId || (g.claimedAt ?? 0) + timeoutMs > now) continue;
    const ghost: GhostRec = { testId: g.testId, testFile: g.testFile, message: g.message };
    ghosts[g.testId] = ghost;
    expired.push(g);
  }
  if (expired.length === 0) return { state, expired };
  return { state: { files: state.files, ghosts }, expired };
}
