/**
 * The Gremlin reducer for one repository (Requirement 7). Pure and state-setting. A Gremlin
 * exists exactly while the latest known state of its issue is open; events are ordered by
 * GitHub's `updated_at`, so reordered or repeated webhooks end in the same state.
 */

/** An issue's GitHub milestone. */
export interface IssueMilestone {
  title: string;
  /** Epoch ms of its due date; null when it has none. */
  dueOn: number | null;
}

export interface IssueRec {
  number: number;
  title: string;
  state: "open" | "closed";
  labels: string[];
  /** Where the issue says it lives: an `area:<path>` label, else the first path in its body, else "". */
  roomHint: string;
  url: string;
  /** Epoch ms of GitHub's `updated_at` for the state stored here. */
  updatedAt: number;
  /** A canonical form of the applied event, so equal `updated_at` values still order deterministically. */
  version: string;
  /** GitHub logins it is assigned to, sorted (Almanac milestone items, Requirement 36.4); absent when none. */
  assignees?: string[];
  /** Absent when the issue has no milestone. */
  milestone?: IssueMilestone;
  /** GitHub login of whoever closed it (for XP). */
  closedBy?: string;
  closedAt?: number;
  claimantId?: string;
  claimedAt?: number;
}

export interface GremlinState {
  issues: Record<number, IssueRec>;
}

export interface IssueEvent {
  number: number;
  title: string;
  state: "open" | "closed";
  labels: string[];
  body: string;
  url: string;
  updatedAt: number;
  closedBy?: string;
  closedAt?: number;
  /** GitHub logins it is assigned to. */
  assignees?: string[];
  milestone?: IssueMilestone | null;
}

export interface GremlinChanges {
  /** Issues that became open (a Gremlin appears). */
  opened: IssueRec[];
  /** Issues that closed (the Gremlin is defeated), with the record before closing. */
  closed: IssueRec[];
  /** Still open, with a new title, labels, or Room. */
  updated: IssueRec[];
}

export const EMPTY_GREMLINS: GremlinState = { issues: {} };

/** `area:src/lib` → `src/lib`; else the first repository-looking path in the body. */
export function roomHintOf(labels: readonly string[], body: string): string {
  for (const l of labels) {
    const m = l.match(/^area:\s*(.+)$/i);
    if (m) return clean(m[1]!);
  }
  const m = (body ?? "").match(/(?:^|[\s`(])((?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+)/);
  return m ? clean(m[1]!) : "";
}

function clean(p: string): string {
  return p.trim().replace(/^\.?\/+/, "").replace(/\/+$/, "").slice(0, 300);
}

const assigneesOf = (e: IssueEvent): string[] => [...new Set(e.assignees ?? [])].sort();

function versionOf(e: IssueEvent): string {
  const base = JSON.stringify([e.state, e.title, [...e.labels].sort(), e.body, e.url, e.closedBy ?? "", e.closedAt ?? 0]);
  // Assignees and a milestone extend the form only when present: an issue without them keeps the
  // version it always had, and one with them sorts after its stored version from before they
  // were kept, so the next import with the same `updated_at` fills them in.
  const assignees = assigneesOf(e);
  if (!assignees.length && !e.milestone) return base;
  return `${base}|${JSON.stringify([assignees, e.milestone ? [e.milestone.title, e.milestone.dueOn] : null])}`;
}

/** Whether event `e` replaces stored `r`: later `updated_at`, or the same with a greater canonical form. */
function newer(updatedAt: number, version: string, r: IssueRec | undefined): boolean {
  if (!r) return true;
  if (updatedAt !== r.updatedAt) return updatedAt > r.updatedAt;
  return version > r.version;
}

export function applyIssueEvent(state: GremlinState, e: IssueEvent): { state: GremlinState; changes: GremlinChanges } {
  const changes: GremlinChanges = { opened: [], closed: [], updated: [] };
  const prev = state.issues[e.number];
  const version = versionOf(e);
  if (!newer(e.updatedAt, version, prev)) return { state, changes };
  const labels = [...new Set(e.labels)].sort();
  const assignees = assigneesOf(e);
  const rec: IssueRec = {
    number: e.number,
    title: e.title.slice(0, 300),
    state: e.state,
    labels,
    roomHint: roomHintOf(labels, e.body),
    url: e.url,
    updatedAt: e.updatedAt,
    version,
    ...(assignees.length ? { assignees } : {}),
    ...(e.milestone ? { milestone: { title: e.milestone.title.slice(0, 300), dueOn: e.milestone.dueOn } } : {}),
    ...(e.state === "closed" && e.closedBy ? { closedBy: e.closedBy } : {}),
    ...(e.state === "closed" && e.closedAt !== undefined ? { closedAt: e.closedAt } : {}),
    // A Claim survives edits while the issue stays open.
    ...(e.state === "open" && prev?.state === "open" && prev.claimantId ? { claimantId: prev.claimantId, claimedAt: prev.claimedAt } : {}),
  };
  const wasOpen = prev?.state === "open";
  if (e.state === "open" && !wasOpen) changes.opened.push(rec);
  else if (e.state === "closed" && wasOpen) changes.closed.push(prev!);
  else if (e.state === "open" && wasOpen && (prev!.title !== rec.title || prev!.roomHint !== rec.roomHint || prev!.labels.join() !== rec.labels.join())) changes.updated.push(rec);
  return { state: { issues: { ...state.issues, [e.number]: rec } }, changes };
}

export function openIssues(state: GremlinState): IssueRec[] {
  return Object.values(state.issues)
    .filter((i) => i.state === "open")
    .sort((a, b) => a.number - b.number);
}

export type GremlinClaim = { ok: true; state: GremlinState } | { ok: false; reason: "missing" | "taken" };

export function claimIssue(state: GremlinState, number: number, playerId: string, now: number): GremlinClaim {
  const r = state.issues[number];
  if (!r || r.state !== "open") return { ok: false, reason: "missing" };
  if (r.claimantId && r.claimantId !== playerId) return { ok: false, reason: "taken" };
  return { ok: true, state: { issues: { ...state.issues, [number]: { ...r, claimantId: playerId, claimedAt: now } } } };
}

export function releaseIssue(state: GremlinState, number: number, playerId: string): GremlinState {
  const r = state.issues[number];
  if (!r || r.claimantId !== playerId) return state;
  const { claimantId: _c, claimedAt: _t, ...rest } = r;
  void _c;
  void _t;
  return { issues: { ...state.issues, [number]: rest } };
}

export function expireIssueClaims(state: GremlinState, now: number, timeoutMs: number): GremlinState {
  let issues: Record<number, IssueRec> | null = null;
  for (const r of Object.values(state.issues)) {
    if (!r.claimantId || (r.claimedAt ?? 0) + timeoutMs > now) continue;
    issues ??= { ...state.issues };
    const { claimantId: _c, claimedAt: _t, ...rest } = r;
    void _c;
    void _t;
    issues[r.number] = rest;
  }
  return issues ? { issues } : state;
}
