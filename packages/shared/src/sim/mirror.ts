import type { Entity } from "../entities.ts";
import type { AreaDelta, AreaSnapshot } from "../protocol.ts";

/** A Client's copy of one Area, rebuilt from a snapshot and kept current by deltas. */
export interface Mirror {
  areaId: string;
  seq: number;
  entities: Map<string, Entity>;
  vaultOpen: boolean;
}

export function mirrorFromSnapshot(s: AreaSnapshot): Mirror {
  return { areaId: s.areaId, seq: s.seq, entities: new Map(s.entities.map((e) => [e.id, { ...e }])), vaultOpen: s.vaultOpen };
}

/**
 * Apply a delta. Returns "gap" (and changes nothing) when a delta is missing, so the
 * Client can ask for a fresh snapshot; "stale" for a delta it has already seen.
 */
export function applyDelta(m: Mirror, d: AreaDelta, onUpsert?: (prev: Entity | undefined, next: Entity) => void): "ok" | "gap" | "stale" {
  if (d.seq <= m.seq) return "stale";
  if (d.seq !== m.seq + 1) return "gap";
  m.seq = d.seq;
  for (const id of d.removes) m.entities.delete(id);
  for (const e of d.upserts) {
    const prev = m.entities.get(e.id);
    const next = { ...e };
    onUpsert?.(prev, next);
    m.entities.set(e.id, next);
  }
  for (const [id, x, y, view, flip, pose] of d.positions) {
    const e = m.entities.get(id) as (Entity & { view?: string; flip?: boolean; pose?: string }) | undefined;
    if (!e) continue;
    e.x = x;
    e.y = y;
    if ("view" in e) e.view = view ? "back" : "front";
    if ("flip" in e) e.flip = !!flip;
    if ("pose" in e && pose) (e as { pose: string }).pose = pose;
  }
  if (d.vaultOpen !== undefined) m.vaultOpen = d.vaultOpen;
  return "ok";
}
