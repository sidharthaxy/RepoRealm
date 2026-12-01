import type { PoolItem } from "../protocol.ts";
import { openPool, type PoolFacts } from "./forest.ts";

/**
 * Manual Alliances and their War_Rooms (Requirement 31). Pure: every fact is passed in.
 * An Alliance links two Guilds; it never grants repository access (Requirement 31.4).
 */

/** An active manual Alliance as the world sees it (`WorldDef.alliances`). */
export interface WorldAlliance {
  id: string;
  name: string;
  /** The two Guilds: the proposing Guild, then the Guild that accepted. */
  guilds: [string, string];
  /** The issue label its War_Room's Bounty_Board follows. */
  label?: string;
}

/** A proposal must be accepted within 7 days (Requirement 31.1). */
export const ALLIANCE_PROPOSAL_MS = 7 * 24 * 60 * 60_000;

/** Whether a proposal made at `createdAt` (epoch ms) is still open at `now`. */
export function proposalOpen(createdAt: number, now: number): boolean {
  return now - createdAt < ALLIANCE_PROPOSAL_MS;
}

/** Whether two Guilds already have an Alliance (or an open proposal) between them, in either order. */
export function pairTaken(pairs: readonly (readonly [string, string])[], a: string, b: string): boolean {
  return pairs.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
}

export interface ProposalFacts {
  /** Guilds the proposer leads (Guildmaster: maintainer of the GitHub team). */
  guildmasterOf: readonly string[];
  /** The proposer's primary Guild. */
  primary: string;
  /** The Guild asked. */
  target: string;
  /** The target exists and the proposer can see it (`canSeeGuild`). */
  targetVisible: boolean;
  /** Guild pairs with an active Alliance or an open proposal. */
  taken: readonly (readonly [string, string])[];
}

/**
 * Who proposes, or why not: the proposer's primary Guild when they lead it, else the first
 * Guild they lead that isn't the target. The target must be another Guild they can see, with
 * no Alliance or open proposal between the two yet.
 */
export function checkProposal(f: ProposalFacts): { ok: true; from: string } | { ok: false; reason: string } {
  const from = f.guildmasterOf.includes(f.primary) && f.primary !== f.target ? f.primary : f.guildmasterOf.find((g) => g !== f.target);
  if (!from) return { ok: false, reason: f.guildmasterOf.length ? "A Guild can't ally with itself." : "Only a Guildmaster can propose an Alliance." };
  if (!f.targetVisible) return { ok: false, reason: "There's no such Guild to ally with." };
  if (pairTaken(f.taken, from, f.target)) return { ok: false, reason: "Your Guild already has an Alliance, or an open proposal, with that Guild." };
  return { ok: true, from };
}

export interface WarRoomPoolFacts {
  alliance: WorldAlliance;
  /** Repositories of both Guilds. */
  repos: readonly string[];
  /** Repositories the viewer can read. */
  readable: ReadonlySet<string>;
  /** Used only when the Alliance has no label: both Guilds' Haunted Forest labels. */
  fallbackLabels: readonly string[];
  issues: PoolFacts["issues"];
}

/**
 * A War_Room's Bounty_Board (Requirement 31.3): open, unclaimed issues with the Alliance's
 * label in either Guild's repositories, only those the viewer can read. Roll_the_Dice picks
 * from exactly this list. Without a label it falls back to both Guilds' open labels.
 */
export function warRoomPool(f: WarRoomPoolFacts): PoolItem[] {
  const labels = f.alliance.label ? [f.alliance.label] : f.fallbackLabels;
  return openPool({ repos: f.repos, readable: f.readable, openLabels: labels, issues: f.issues, ghosts: [] });
}
