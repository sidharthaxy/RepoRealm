import { toWire, type Entity } from "../entities.ts";
import type { AreaDelta, PositionTuple } from "../protocol.ts";
import type { RealmSim } from "./realm.ts";

/** What a delta carries for one Area, before per-connection sequence numbers are added. */
export interface AreaChanges {
  upserts: Entity[];
  removes: string[];
  positions: PositionTuple[];
  vaultOpen?: boolean;
}

const round = (v: number) => Math.round(v * 1000) / 1000;

function stableFields(e: Entity): string {
  const w = toWire(e) as unknown as Record<string, unknown>;
  const { x: _x, y: _y, view: _v, flip: _f, pose: _p, ...rest } = w;
  void _x;
  void _y;
  void _v;
  void _f;
  void _p;
  return JSON.stringify(rest);
}

/**
 * Diffs each Area against what was last sent. Entities whose non-positional fields changed
 * are upserted in full; moving ones go into compact position tuples. Used by the Server's
 * Broadcaster and by the offline demo, so both speak the same deltas.
 */
export class AreaDiffer {
  private sent = new Map<string, { fields: Map<string, string>; pos: Map<string, string>; vaultOpen: boolean }>();

  /** Forget an Area (it unloaded, or a fresh snapshot replaced everything). */
  reset(areaId: string, sim: RealmSim): void {
    const a = sim.areas.get(areaId);
    const fields = new Map<string, string>();
    const pos = new Map<string, string>();
    if (a) for (const e of a.entities.values()) {
      fields.set(e.id, stableFields(e));
      pos.set(e.id, posKey(e));
    }
    this.sent.set(areaId, { fields, pos, vaultOpen: sim.vaultOpenIn(areaId) });
  }

  diff(areaId: string, sim: RealmSim): AreaChanges {
    const a = sim.areas.get(areaId);
    let s = this.sent.get(areaId);
    if (!s) {
      s = { fields: new Map(), pos: new Map(), vaultOpen: sim.vaultOpenIn(areaId) };
      this.sent.set(areaId, s);
    }
    const out: AreaChanges = { upserts: [], removes: [], positions: [] };
    const seen = new Set<string>();
    if (a)
      for (const e of a.entities.values()) {
        seen.add(e.id);
        const f = stableFields(e);
        if (s.fields.get(e.id) !== f) {
          out.upserts.push(toWire(e));
          s.fields.set(e.id, f);
          s.pos.set(e.id, posKey(e));
          continue;
        }
        const pk = posKey(e);
        if (s.pos.get(e.id) !== pk) {
          s.pos.set(e.id, pk);
          out.positions.push(tuple(e));
        }
      }
    for (const id of [...s.fields.keys()])
      if (!seen.has(id)) {
        s.fields.delete(id);
        s.pos.delete(id);
        out.removes.push(id);
      }
    const open = sim.vaultOpenIn(areaId);
    if (s.vaultOpen !== open) {
      s.vaultOpen = open;
      out.vaultOpen = open;
    }
    return out;
  }
}

function posKey(e: Entity): string {
  const t = tuple(e);
  return `${t[1]},${t[2]},${t[3]},${t[4]},${t[5]}`;
}

function tuple(e: Entity): PositionTuple {
  const view = "view" in e && e.view === "back" ? 1 : 0;
  const flip = "flip" in e && e.flip ? 1 : 0;
  const pose = "pose" in e ? e.pose : "";
  return [e.id, round(e.x), round(e.y), view, flip, pose];
}

export function isEmpty(c: AreaChanges): boolean {
  return c.upserts.length === 0 && c.removes.length === 0 && c.positions.length === 0 && c.vaultOpen === undefined;
}

export function toDelta(c: AreaChanges, seq: number, serverTime: number, ackInput: number): AreaDelta {
  return { seq, serverTime, ackInput, upserts: c.upserts, removes: c.removes, positions: c.positions, vaultOpen: c.vaultOpen };
}
