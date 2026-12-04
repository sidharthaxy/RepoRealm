import { CONFIG } from "../config.ts";

/**
 * Halloween creatures (Requirement 43). What is kept per repository are facts from GitHub:
 * pull requests (draft, author, when they became ready, when they were last reviewed) and the
 * default branch's latest check suite. Creatures are derived from the facts and the time, never
 * stored. The reducers are pure, set state, never read the clock, and give the same facts for
 * every delivery order of the same events.
 */

export interface PullFact {
  number: number;
  title: string;
  url: string;
  /** GitHub login of who opened it ("" until a pull_request event said). */
  author: string;
  open: boolean;
  draft: boolean;
  /** When it was opened or last marked ready for review (epoch ms). */
  readyAt: number;
  /** When a review was last submitted (0 for never). */
  reviewedAt: number;
  /** GitHub `updated_at` of the latest pull_request event applied, and its content for ties. */
  updatedAt: number;
  version: string;
}

/** The default branch's latest check suite that succeeded or failed. */
export interface SuiteFact {
  id: number;
  /** GitHub `updated_at` (epoch ms). */
  at: number;
  failed: boolean;
}

export interface CreatureFacts {
  pulls: Record<number, PullFact>;
  suite?: SuiteFact;
}

export const EMPTY_CREATURES: CreatureFacts = { pulls: {} };

/** A pull request as a `pull_request` (or review) webhook, or the list of open ones, describes it. */
export interface PullFactEvent {
  number: number;
  title: string;
  url: string;
  author: string;
  open: boolean;
  draft: boolean;
  createdAt: number;
  updatedAt: number;
  /** This event marked it ready for review. */
  markedReady?: boolean;
}

/** A review submitted on a pull request. */
export interface ReviewEvent {
  number: number;
  submittedAt: number;
}

/** A completed check suite on the default branch. */
export interface SuiteEvent {
  id: number;
  at: number;
  conclusion: string;
}

/** Closed pull requests remembered, so a late event can't reopen one. */
const CLOSED_KEPT = 200;

const unknownPull = (number: number): PullFact => ({ number, title: "", url: "", author: "", open: false, draft: false, readyAt: 0, reviewedAt: 0, updatedAt: 0, version: "" });

function withPull(s: CreatureFacts, p: PullFact): CreatureFacts {
  const pulls = { ...s.pulls, [p.number]: p };
  const closed = Object.values(pulls).filter((x) => !x.open);
  if (closed.length > CLOSED_KEPT) {
    closed.sort((a, b) => b.updatedAt - a.updatedAt || b.number - a.number);
    for (const x of closed.slice(CLOSED_KEPT)) delete pulls[x.number];
  }
  return { ...s, pulls };
}

const same = (a: PullFact, b: PullFact) => JSON.stringify(a) === JSON.stringify(b);

/** Apply a pull request's state. Returns the same object when nothing changed. */
export function applyPullFact(s: CreatureFacts, e: PullFactEvent): CreatureFacts {
  const prev = s.pulls[e.number] ?? unknownPull(e.number);
  const title = e.title.slice(0, 300);
  const version = JSON.stringify([e.open, e.draft, title, e.url, e.author]);
  const newer = e.updatedAt > prev.updatedAt || (e.updatedAt === prev.updatedAt && version > prev.version);
  // Counts whatever the order: the latest time it was opened or marked ready.
  const readyAt = Math.max(prev.readyAt, e.createdAt, e.markedReady ? e.updatedAt : 0);
  const next: PullFact = newer ? { number: e.number, title, url: e.url, author: e.author, open: e.open, draft: e.draft, readyAt, reviewedAt: prev.reviewedAt, updatedAt: e.updatedAt, version } : { ...prev, readyAt };
  return s.pulls[e.number] && same(prev, next) ? s : withPull(s, next);
}

/** A review was submitted (Requirement 43.1). Known also for a pull request not heard of yet. */
export function applyReview(s: CreatureFacts, e: ReviewEvent): CreatureFacts {
  const prev = s.pulls[e.number] ?? unknownPull(e.number);
  if (e.submittedAt <= prev.reviewedAt) return s;
  return withPull(s, { ...prev, reviewedAt: e.submittedAt });
}

const FAILED: ReadonlySet<string> = new Set(["failure", "timed_out", "startup_failure"]);

/** A check suite completed on the default branch. Only success and failure say anything about main. */
export function applySuite(s: CreatureFacts, e: SuiteEvent): CreatureFacts {
  const failed = FAILED.has(e.conclusion);
  if (!failed && e.conclusion !== "success") return s;
  const prev = s.suite;
  if (prev) {
    // The later one counts; at the same moment the higher id, then a failure (so any order agrees).
    const newer = e.at !== prev.at ? e.at > prev.at : e.id !== prev.id ? e.id > prev.id : failed && !prev.failed;
    if (!newer) return s;
  }
  return { ...s, suite: { id: e.id, at: e.at, failed } };
}

/** A creature standing for a pull request. */
export interface PullCreature {
  pr: number;
  title: string;
  url: string;
}

export interface Creatures {
  horsemen: PullCreature[];
  mummies: PullCreature[];
  banshee: boolean;
}

export const NO_CREATURES: Creatures = { horsemen: [], mummies: [], banshee: false };

/** Who opens dependency update pull requests. */
export const DEPENDENCY_BOTS: ReadonlySet<string> = new Set(["dependabot[bot]", "renovate[bot]"]);

/** The creatures of a repository at a time (Requirement 43.1–43.3), by pull request number. */
export function creaturesAt(facts: CreatureFacts, now: number, config: { reviewPeriodMs: number } = CONFIG): Creatures {
  const open = Object.values(facts.pulls)
    .filter((p) => p.open)
    .sort((a, b) => a.number - b.number);
  const view = (p: PullFact): PullCreature => ({ pr: p.number, title: p.title, url: p.url });
  return {
    horsemen: open.filter((p) => !p.draft && p.reviewedAt < Math.max(1, p.readyAt) && now - p.readyAt >= config.reviewPeriodMs).map(view),
    mummies: open.filter((p) => DEPENDENCY_BOTS.has(p.author)).map(view),
    banshee: facts.suite?.failed ?? false,
  };
}
