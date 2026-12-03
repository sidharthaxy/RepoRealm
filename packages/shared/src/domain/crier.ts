import type { Creatures } from "./creatures.ts";
import type { GhostChanges } from "./ghosts.ts";
import type { GremlinChanges } from "./gremlins.ts";
import type { LichChanges } from "./lich.ts";

/**
 * The Town_Crier's digest (Requirement 46): what happened in a Guild's Crypts in the last 24
 * hours, as counts. The news it is made from names a repository, a kind, and a time, never a
 * person, so a digest can't say who did what or when anyone was here (Property 20). Pure.
 */

export const CRIER_KINDS = ["ghost-risen", "ghost-banished", "gremlin-opened", "gremlin-closed", "lich-summoned", "lich-defeated"] as const;
export type CrierKind = (typeof CRIER_KINDS)[number];

export interface CrierEvent {
  repo: string;
  kind: CrierKind;
  /** Epoch ms. */
  at: number;
}

export interface Digest {
  ghostsRisen: number;
  ghostsBanished: number;
  gremlinsOpened: number;
  gremlinsClosed: number;
  lichesSummoned: number;
  lichesDefeated: number;
  /** Here now. */
  horsemen: number;
  mummies: number;
  banshees: number;
}

const FIELD: Record<CrierKind, keyof Digest> = {
  "ghost-risen": "ghostsRisen",
  "ghost-banished": "ghostsBanished",
  "gremlin-opened": "gremlinsOpened",
  "gremlin-closed": "gremlinsClosed",
  "lich-summoned": "lichesSummoned",
  "lich-defeated": "lichesDefeated",
};

/** Whether news at `at` is within the last `windowMs` at `now`. */
export const inCrierWindow = (at: number, now: number, windowMs: number): boolean => at > now - windowMs && at <= now;

/**
 * The digest over some repositories (a Guild's, as far as its reader can read them): counts of
 * the events in the window ending at `now`, and the creatures present now.
 */
export function digest(input: { events: readonly CrierEvent[]; repos: readonly string[]; creatures: (repo: string) => Creatures; now: number; windowMs: number }): Digest {
  const out: Digest = { ghostsRisen: 0, ghostsBanished: 0, gremlinsOpened: 0, gremlinsClosed: 0, lichesSummoned: 0, lichesDefeated: 0, horsemen: 0, mummies: 0, banshees: 0 };
  const repos = new Set(input.repos);
  for (const e of input.events) if (repos.has(e.repo) && inCrierWindow(e.at, input.now, input.windowMs)) out[FIELD[e.kind]]++;
  for (const r of repos) {
    const c = input.creatures(r);
    out.horsemen += c.horsemen.length;
    out.mummies += c.mummies.length;
    out.banshees += c.banshee ? 1 : 0;
  }
  return out;
}

/** Whether a digest has nothing to say. */
export const quietDigest = (d: Digest): boolean => Object.values(d).every((n) => n === 0);

/* ---------------- News, from what the reducers changed ---------------- */

const news = (repo: string, kind: CrierKind, n: number, at: number): CrierEvent[] => Array.from({ length: n }, () => ({ repo, kind, at }));

export function ghostNews(repo: string, c: Pick<GhostChanges, "risen" | "banished">, at: number): CrierEvent[] {
  return [...news(repo, "ghost-risen", c.risen.length, at), ...news(repo, "ghost-banished", c.banished.length, at)];
}

/** An issue's news is as old as the issue event, so issues imported on load aren't today's. */
export function gremlinNews(repo: string, c: Pick<GremlinChanges, "opened" | "closed">, at: number): CrierEvent[] {
  return [...c.opened.map((i): CrierEvent => ({ repo, kind: "gremlin-opened", at: Math.min(at, i.updatedAt) })), ...news(repo, "gremlin-closed", c.closed.length, at)];
}

export function lichNews(repo: string, c: Pick<LichChanges, "summoned" | "defeated">, at: number): CrierEvent[] {
  return [...news(repo, "lich-summoned", c.summoned.length, at), ...news(repo, "lich-defeated", c.defeated.length, at)];
}
