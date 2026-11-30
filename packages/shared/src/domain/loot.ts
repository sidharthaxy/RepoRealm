import { CONFIG } from "../config.ts";
import { roomIdForFile } from "../layout/crypt.ts";

/**
 * Loot_Buffs and Loot_Chests (Requirement 30). A commit on the default branch whose check
 * suites all passed gives its author a 30-minute Loot_Buff and leaves a Loot_Chest for 24
 * hours in the Room with the most changed files. Granted at most once per commit SHA,
 * however often or in whatever order the event arrives. Pure: `at` is passed in.
 */

export interface LootGrant {
  repo: string;
  sha: string;
  /** The author's Player, when the commit's GitHub login matches one. */
  playerId?: string;
  /** Room id ("" is the Lobby). */
  room: string;
  /** `chest:<repo>:<sha7>`. */
  chestId: string;
  /** Epoch ms. */
  at: number;
  buffUntil: number;
  chestUntil: number;
}

export interface LootState {
  /** By commit SHA. */
  grants: Record<string, LootGrant>;
}

export const EMPTY_LOOT: LootState = { grants: {} };

export interface GreenPushEvent {
  repo: string;
  sha: string;
  /** The author's Player id, if any. */
  authorId?: string;
  changedFiles: readonly string[];
  /** The Crypt's Room ids. */
  rooms: readonly string[];
  at: number;
}

export function lootChestId(repo: string, sha: string): string {
  return `chest:${repo}:${sha.slice(0, 7)}`;
}

/** The deepest existing Room for a file (the Lobby, "", when none matches). */
function roomOf(rooms: ReadonlySet<string>, file: string): string {
  let dir = roomIdForFile(file);
  while (dir !== "" && !rooms.has(dir)) dir = dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : "";
  return dir;
}

/** The Room with the most changed files; ties go to the first Room id in sort order. */
export function busiestRoom(rooms: readonly string[], changedFiles: readonly string[]): string {
  const ids = new Set(rooms);
  const counts = new Map<string, number>();
  for (const f of new Set(changedFiles)) {
    const r = roomOf(ids, f);
    counts.set(r, (counts.get(r) ?? 0) + 1);
  }
  let best = "";
  let n = 0;
  for (const [r, c] of [...counts].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (c > n) {
      best = r;
      n = c;
    }
  }
  return best;
}

export function applyGreenPush(state: LootState, ev: GreenPushEvent): { state: LootState; changes: { granted: LootGrant | null } } {
  if (!ev.sha || ev.sha in state.grants) return { state, changes: { granted: null } };
  const grant: LootGrant = {
    repo: ev.repo,
    sha: ev.sha,
    ...(ev.authorId ? { playerId: ev.authorId } : {}),
    room: busiestRoom(ev.rooms, ev.changedFiles),
    chestId: lootChestId(ev.repo, ev.sha),
    at: ev.at,
    buffUntil: ev.at + CONFIG.lootBuffMs,
    chestUntil: ev.at + CONFIG.lootChestMs,
  };
  return { state: { grants: { ...state.grants, [ev.sha]: grant } }, changes: { granted: grant } };
}

/** One leaderboard row: XP from finished work only, nothing about presence (Requirement 29.3). */
export interface LeaderboardEntry {
  id: string;
  name: string;
  xp: number;
  rank: number;
}

/** Rank opted-in people by XP (ties by name), top `CONFIG.leaderboardSize`. */
export function rankLeaderboard(people: readonly { id: string; name: string; xp: number }[]): LeaderboardEntry[] {
  return [...people]
    .sort((a, b) => b.xp - a.xp || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1))
    .slice(0, CONFIG.leaderboardSize)
    .map((p, k) => ({ id: p.id, name: p.name, xp: p.xp, rank: k + 1 }));
}
