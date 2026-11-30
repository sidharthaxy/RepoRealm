import { newerRun, type FileRun } from "./ghosts.ts";

/**
 * The Merge_Lich reducer for one repository (Requirement 8). Pure and state-setting.
 * A Lich is active exactly while its pull request is open against the default branch and
 * has failing tests: HP is the failing count of the latest Test_Run for the PR (or, with no
 * Test_Runs yet, the number of failed check runs). HP is never negative and max HP is never
 * below HP. Reaching 0 HP while open defeats it; closing or merging first dismisses it.
 */

export type LichStatus = "none" | "active" | "defeated" | "dismissed";

export interface PrRec {
  number: number;
  title: string;
  state: "open" | "closed" | "merged";
  /** Whether the PR targets the repository's default branch. */
  toDefault: boolean;
  headSha: string;
  url: string;
  /** GitHub `updated_at` of the last applied pull_request event (0 when only runs are known). */
  updatedAt: number;
  version: string;
  lastRun?: FileRun;
  /** Failing Test_IDs of the latest run; null until a Test_Run arrives. */
  failing: string[] | null;
  /** Failed check runs from the latest check suite (used only without Test_Runs). */
  fallbackChecks?: number;
  hp: number;
  maxHp: number;
  status: LichStatus;
}

export interface LichState {
  prs: Record<number, PrRec>;
}

export interface PrEvent {
  number: number;
  title: string;
  state: "open" | "closed" | "merged";
  toDefault: boolean;
  headSha: string;
  url: string;
  updatedAt: number;
}

export interface PrRunEvent {
  prNumber: number;
  runId: string;
  runAt: number;
  failing: string[];
  /** The Player whose push this was (damage XP goes to them). */
  by?: string;
}

export interface CheckSuiteEvent {
  prNumbers: number[];
  failed: number;
}

export interface LichChanges {
  summoned: PrRec[];
  damaged: { pr: number; amount: number; by?: string; runId: string; hp: number; maxHp: number }[];
  defeated: PrRec[];
  dismissed: PrRec[];
}

export const EMPTY_LICHES: LichState = { prs: {} };

const none = (): LichChanges => ({ summoned: [], damaged: [], defeated: [], dismissed: [] });

function hpOf(r: Pick<PrRec, "failing" | "fallbackChecks">): number {
  return Math.max(0, r.failing ? r.failing.length : (r.fallbackChecks ?? 0));
}

/** Recompute HP and status after an update, and record the transition. */
function settle(prev: PrRec | undefined, next: PrRec, changes: LichChanges, damage?: { amount: number; by?: string; runId: string }): PrRec {
  const hp = hpOf(next);
  const live = next.state === "open" && next.toDefault && hp > 0;
  const was = prev?.status ?? "none";
  let status: LichStatus = was;
  if (live) status = "active";
  else if (was === "active") status = next.state === "open" && next.toDefault && hp === 0 ? "defeated" : "dismissed";
  const maxHp = status === "active" && was !== "active" ? hp : Math.max(prev?.maxHp ?? 0, hp);
  const out: PrRec = { ...next, hp, maxHp: Math.max(maxHp, hp), status };
  if (status === "active" && was !== "active") changes.summoned.push(out);
  if (damage && damage.amount > 0 && was === "active") changes.damaged.push({ pr: out.number, amount: damage.amount, by: damage.by, runId: damage.runId, hp, maxHp: out.maxHp });
  if (status === "defeated" && was === "active") changes.defeated.push(out);
  if (status === "dismissed" && was === "active") changes.dismissed.push(out);
  return out;
}

function placeholder(number: number): PrRec {
  return { number, title: `Pull request #${number}`, state: "open", toDefault: true, headSha: "", url: "", updatedAt: 0, version: "", failing: null, hp: 0, maxHp: 0, status: "none" };
}

export function applyPrEvent(state: LichState, e: PrEvent): { state: LichState; changes: LichChanges } {
  const changes = none();
  const prev = state.prs[e.number];
  const version = JSON.stringify([e.state, e.title, e.toDefault, e.headSha, e.url]);
  if (prev && (e.updatedAt < prev.updatedAt || (e.updatedAt === prev.updatedAt && version <= prev.version))) return { state, changes };
  const base = prev ?? placeholder(e.number);
  const next = settle(prev, { ...base, number: e.number, title: e.title.slice(0, 300), state: e.state, toDefault: e.toDefault, headSha: e.headSha, url: e.url, updatedAt: e.updatedAt, version }, changes);
  return { state: { prs: { ...state.prs, [e.number]: next } }, changes };
}

/**
 * Apply a Test_Run for a pull request. Only pull requests already known from GitHub take
 * runs: a run alone never creates one (the host refuses runs for unknown pull requests).
 */
export function applyPrRun(state: LichState, run: PrRunEvent): { state: LichState; changes: LichChanges } {
  const changes = none();
  const prev = state.prs[run.prNumber];
  const at: FileRun = { runAt: run.runAt, runId: run.runId };
  if (!prev || !newerRun(at, prev.lastRun)) return { state, changes };
  const base = prev;
  const failing = [...new Set(run.failing)].sort();
  const before = base.failing ?? null;
  // Damage: tests that failed before and pass now (Requirement 8.2).
  const amount = before ? before.filter((t) => !failing.includes(t)).length : Math.max(0, (base.fallbackChecks ?? 0) - failing.length);
  const next = settle(prev, { ...base, lastRun: at, failing }, changes, { amount, by: run.by, runId: run.runId });
  return { state: { prs: { ...state.prs, [run.prNumber]: next } }, changes };
}

/**
 * Whether a pull request is known from GitHub and can take Test_Runs: open, against the
 * default branch, with a head commit (check suites alone don't name one).
 */
export function acceptsPrRuns(state: LichState, prNumber: number): PrRec | null {
  const pr = state.prs[prNumber];
  return pr && pr.state === "open" && pr.toDefault && pr.headSha ? pr : null;
}

/** Failed check runs count only for pull requests without Test_Runs (Requirement 8.6). */
export function applyCheckSuite(state: LichState, e: CheckSuiteEvent): { state: LichState; changes: LichChanges } {
  const changes = none();
  let prs: Record<number, PrRec> | null = null;
  for (const n of [...new Set(e.prNumbers)].sort((a, b) => a - b)) {
    const prev = state.prs[n];
    if (prev?.failing || prev?.fallbackChecks === e.failed) continue;
    const base = prev ?? placeholder(n);
    prs ??= { ...state.prs };
    prs[n] = settle(prev, { ...base, fallbackChecks: Math.max(0, e.failed) }, changes);
  }
  return prs ? { state: { prs }, changes } : { state, changes };
}

export function activeLiches(state: LichState): PrRec[] {
  return Object.values(state.prs)
    .filter((p) => p.status === "active")
    .sort((a, b) => a.number - b.number);
}
