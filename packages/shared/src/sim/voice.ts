import { CONFIG } from "../config.ts";
import type { VoicePeer } from "../protocol.ts";

/**
 * Proximity voice pairing (Requirement 25.1), pure and deterministic: who talks to whom and
 * how loud. Nothing here is stored; the simulation recomputes it from where people stand now.
 */

/** Someone in voice: signed in, joined, not in a Sealed_Chamber. */
export interface VoiceParticipant {
  id: string;
  name: string;
  /** Who may hear each other at all: the same Area and Room (chat channel), or the same Table. */
  group: string;
  /** Seated at a Table: everyone there hears each other at full volume, whatever the distance. */
  table: boolean;
  x: number;
  y: number;
}

export interface VoiceOptions {
  radius: number;
  dropRadius: number;
  maxPeers: number;
}

const DEFAULTS: VoiceOptions = { radius: CONFIG.voiceRadius, dropRadius: CONFIG.voiceDropRadius, maxPeers: CONFIG.voiceMaxPeers };

/** Full volume this close (tiles). */
const NEAR = 1.5;
/** The quietest a peer gets before they drop. */
const FLOOR = 0.1;

/**
 * Volume for a peer `d` tiles away: 1 at a Table or within 1.5 tiles, falling linearly to 0.1 at
 * `radius` (and staying there in the hysteresis band), in steps of 0.05 so small steps don't
 * count as changes.
 */
export function voiceGain(d: number, table: boolean, radius: number = CONFIG.voiceRadius): number {
  if (table || !(d > NEAR)) return 1;
  const g = 1 - ((1 - FLOOR) * (d - NEAR)) / Math.max(0.001, radius - NEAR);
  return Math.round(Math.max(FLOOR, Math.min(1, g)) * 20) / 20;
}

/**
 * Each participant's peers. A pair is linked only when each is among the other's `maxPeers`
 * nearest (so links are symmetric and both ends set up the same call). A new pair needs to be
 * within `radius`; a linked pair stays linked out to `dropRadius` (hysteresis), so people at
 * the edge don't flicker in and out. Ties break by id, so the result never depends on order.
 */
export function selectVoicePeers(people: readonly VoiceParticipant[], prev: ReadonlyMap<string, ReadonlyMap<string, unknown>>, opts: VoiceOptions = DEFAULTS): Map<string, VoicePeer[]> {
  const groups = new Map<string, VoiceParticipant[]>();
  for (const p of people) {
    const g = groups.get(p.group);
    if (g) g.push(p);
    else groups.set(p.group, [p]);
  }
  const choice = new Map<string, Set<string>>();
  const dist = (a: VoiceParticipant, b: VoiceParticipant) => (a.table && b.table ? 0 : Math.hypot(a.x - b.x, a.y - b.y));
  for (const g of groups.values())
    for (const a of g) {
      const was = prev.get(a.id);
      const near = g
        .filter((b) => b.id !== a.id)
        .map((b) => ({ b, d: dist(a, b) }))
        .filter(({ b, d }) => d <= (was?.has(b.id) ? opts.dropRadius : opts.radius))
        .sort((x, y) => x.d - y.d || (x.b.id < y.b.id ? -1 : x.b.id > y.b.id ? 1 : 0))
        .slice(0, opts.maxPeers);
      choice.set(a.id, new Set(near.map(({ b }) => b.id)));
    }
  const byId = new Map(people.map((p) => [p.id, p]));
  const out = new Map<string, VoicePeer[]>();
  for (const a of people) {
    const peers: VoicePeer[] = [];
    for (const bid of choice.get(a.id) ?? []) {
      if (!choice.get(bid)?.has(a.id)) continue;
      const b = byId.get(bid)!;
      peers.push({ id: b.id, name: b.name, gain: voiceGain(dist(a, b), a.table && b.table, opts.radius) });
    }
    peers.sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
    out.set(a.id, peers);
  }
  return out;
}

/** Whether a peer list differs from the last one sent: someone joined or left, or a volume step changed. */
export function voicePeersChanged(before: readonly VoicePeer[], after: readonly VoicePeer[]): boolean {
  if (before.length !== after.length) return true;
  return before.some((p, k) => p.id !== after[k]!.id || p.gain !== after[k]!.gain || p.name !== after[k]!.name);
}
