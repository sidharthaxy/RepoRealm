import { hashString } from "../hash.ts";
import type { PoolItem } from "../protocol.ts";

/**
 * The Haunted Forest's Open_Pool (Requirement 14). Pure: every fact is passed in.
 * An item is an open, unclaimed issue with one of the Guild's open labels, or an
 * unclaimed Ghost, in one of the Guild's repositories that the viewer can read.
 */

export interface PoolFacts {
  /** The Guild's repositories. */
  repos: readonly string[];
  /** Repositories the viewer can read. */
  readable: ReadonlySet<string>;
  openLabels: readonly string[];
  issues: readonly { repo: string; number: number; title: string; state: "open" | "closed"; labels: readonly string[]; claimantId?: string }[];
  ghosts: readonly { repo: string; testId: string; claimantId?: string }[];
}

export function sizeFromLabels(labels: readonly string[]): "S" | "M" | "L" {
  for (const l of labels) {
    const m = l.match(/^size:\s*([SML])$/i);
    if (m) return m[1]!.toUpperCase() as "S" | "M" | "L";
  }
  return "S";
}

function shortTest(testId: string): string {
  const parts = testId.split(" > ");
  return parts.length > 2 ? parts.slice(1).join(" › ") : (parts.at(-1) ?? testId);
}

export function openPool(f: PoolFacts): PoolItem[] {
  const repos = new Set(f.repos);
  const labels = new Set(f.openLabels.map((l) => l.toLowerCase()));
  const ok = (repo: string) => repos.has(repo) && f.readable.has(repo);
  const out: PoolItem[] = [];
  for (const i of f.issues) {
    if (!ok(i.repo) || i.state !== "open" || i.claimantId) continue;
    if (!i.labels.some((l) => labels.has(l.toLowerCase()))) continue;
    out.push({ itemKey: `issue:${i.repo}#${i.number}`, title: `#${i.number} ${i.title}`, repo: i.repo, size: sizeFromLabels(i.labels), source: "issue", ref: String(i.number), labels: [...i.labels] });
  }
  for (const g of f.ghosts) {
    if (!ok(g.repo) || g.claimantId) continue;
    out.push({ itemKey: `ghost:${g.repo}:${g.testId}`, title: `Ghost: ${shortTest(g.testId)}`, repo: g.repo, size: "S", source: "ghost", ref: g.testId, labels: [] });
  }
  return out.sort((a, b) => (a.itemKey < b.itemKey ? -1 : a.itemKey > b.itemKey ? 1 : 0));
}

/**
 * Which pool items roam the Forest now: at most `max`, chosen by a hash of the Guild, the
 * epoch (`CONFIG.forestEpochMs`, 10 minutes), and the item, so everyone sees the same Creatures and they change
 * slowly. During a Blood_Moon_Hunt every item appears (`all`).
 */
export function forestCreatures(pool: readonly PoolItem[], guildId: string, epoch: number, max: number, all = false): PoolItem[] {
  const byKey = (a: PoolItem, b: PoolItem) => (a.itemKey < b.itemKey ? -1 : a.itemKey > b.itemKey ? 1 : 0);
  if (all || pool.length <= max) return [...pool].sort(byKey);
  return [...pool]
    .map((p) => ({ p, h: hashString(`${guildId}|${epoch}|${p.itemKey}`) }))
    .sort((a, b) => a.h - b.h || (a.p.itemKey < b.p.itemKey ? -1 : 1))
    .slice(0, max)
    .map((x) => x.p)
    .sort(byKey);
}

/** A Forest creature's beat: it walks for `walk` seconds, then stands still for `rest` seconds. */
export const FOREST_BEAT = { walk: 5.5, rest: 3.5 } as const;

/**
 * Where a Forest creature is in its beat at time `t` (seconds), offset by its own `phase`: whether
 * it is standing still, and how many seconds it has walked in all (so its path never jumps).
 */
export function forestBeat(t: number, phase: number, beat: { walk: number; rest: number } = FOREST_BEAT): { resting: boolean; walked: number } {
  const cycle = beat.walk + beat.rest;
  // Golden-ratio steps spread the creatures' beats evenly over the cycle.
  const c = Math.max(0, t + ((phase * 0.6180339887) % 1) * cycle);
  const n = Math.floor(c / cycle);
  const into = c - n * cycle;
  return { resting: into >= beat.walk, walked: n * beat.walk + Math.min(into, beat.walk) };
}
