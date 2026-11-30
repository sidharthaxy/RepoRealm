import { CONFIG } from "../config.ts";

/**
 * XP for finished work only (Requirement 10). Each kind of finished work maps to one award
 * with a unique event key; the ledger inserts an award only if its key is new, so a
 * repeated or replayed event never pays twice. Presence, movement, chat, and time have no
 * award kind at all.
 */

export type FinishedWork =
  /** A claimed Ghost banished by a Test_Run: to the claimant. */
  | { kind: "ghost"; repo: string; testId: string; runId: string; claimantId: string }
  /** Merge_Lich damage: 15 XP per point to whoever pushed the fix. */
  | { kind: "lich"; repo: string; pr: number; runId: string; playerId: string; amount: number }
  /** A Gremlin's issue closed by this Player. */
  | { kind: "gremlin"; repo: string; number: number; closedAt: number; playerId: string }
  /** A chest opened: once per Player per chest. `chestId` defaults to the Crypt's own chest (`chest:<repo>`). */
  | { kind: "chest"; repo: string; playerId: string; chestId?: string };

export interface XpAward {
  eventKey: string;
  playerId: string;
  amount: number;
  reason: string;
}

export function awardFor(w: FinishedWork): XpAward | null {
  switch (w.kind) {
    case "ghost":
      return { eventKey: `ghost:${w.repo}:${w.testId}:${w.runId}`, playerId: w.claimantId, amount: CONFIG.XP_GHOST, reason: "Ghost banished" };
    case "lich":
      if (w.amount <= 0) return null;
      return { eventKey: `lich:${w.repo}#${w.pr}:${w.runId}:${w.playerId}`, playerId: w.playerId, amount: CONFIG.XP_PER_DAMAGE * w.amount, reason: `${w.amount} damage to the Merge Lich` };
    case "gremlin":
      return { eventKey: `gremlin:${w.repo}#${w.number}:${w.closedAt}`, playerId: w.playerId, amount: CONFIG.XP_GREMLIN, reason: `Gremlin #${w.number} defeated` };
    case "chest":
      // `chest:<chestId>:<playerId>` in the design; the Crypt's own chest id is `chest:<repo>`, so its key stays `chest:<repo>:<playerId>`.
      return { eventKey: `${w.chestId ?? `chest:${w.repo}`}:${w.playerId}`, playerId: w.playerId, amount: CONFIG.XP_CHEST, reason: "Loot chest" };
  }
}

export interface Ledger {
  awards: Record<string, XpAward>;
}

export const EMPTY_LEDGER: Ledger = { awards: {} };

/** Insert-if-absent by event key. Returns only the awards that were new. */
export function recordAwards(ledger: Ledger, awards: readonly (XpAward | null)[]): { ledger: Ledger; added: XpAward[] } {
  const added: XpAward[] = [];
  let next: Record<string, XpAward> | null = null;
  for (const a of awards) {
    if (!a || a.eventKey in ledger.awards || (next && a.eventKey in next)) continue;
    next ??= { ...ledger.awards };
    next[a.eventKey] = a;
    added.push(a);
  }
  return next ? { ledger: { awards: next }, added } : { ledger, added };
}

export function totals(ledger: Ledger): Map<string, number> {
  const m = new Map<string, number>();
  for (const a of Object.values(ledger.awards)) m.set(a.playerId, (m.get(a.playerId) ?? 0) + a.amount);
  return m;
}

/** Level and progress pips from XP (5 pips per level). */
export const LEVEL_XP = 120;
export function levelOf(xp: number): { level: number; pips: number } {
  return { level: Math.floor(xp / LEVEL_XP) + 1, pips: Math.floor(((xp % LEVEL_XP) / LEVEL_XP) * 5) };
}
