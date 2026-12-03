import type { Entity } from "@reporealm/shared";

/** The Will_o_Wisp's logic (Requirement 44.1), without drawing: what it leads to, and where it floats. */

interface Point {
  x: number;
  y: number;
}

/** Nearer than this (tiles) the Player has arrived and the Wisp goes out. */
export const WISP_ARRIVED = 2.2;

const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * What the Wisp leads to in this Area: the person whose Join_Card the Player accepted, else the
 * nearest thing the Player claimed. Null when there is none, or the Player stands beside it.
 */
export function wispTarget(entities: ReadonlyMap<string, Entity>, me: Point, claimed: readonly string[], friend: string | null): (Point & { id: string }) | null {
  const at = (id: string) => {
    const e = entities.get(id);
    return e ? { id, x: e.x, y: e.y } : null;
  };
  const person = friend ? at(friend) : null;
  if (person && far(person, me) > WISP_ARRIVED) return person;
  let best: (Point & { id: string }) | null = null;
  for (const id of claimed) {
    const e = at(id);
    if (e && (!best || far(e, me) < far(best, me))) best = e;
  }
  return best && far(best, me) > WISP_ARRIVED ? best : null;
}

/** Whether someone is still on a path (or it is empty: there is no way, so searching again won't help). */
export function nearPath(me: Point, path: readonly Point[]): boolean {
  return path.length === 0 || path.some((p) => far(p, me) < 1.8);
}

/** The point `lead` tiles ahead of `me` along a path (its end when the path is shorter), or null without a path. */
export function pointAhead(me: Point, path: readonly Point[], lead: number): Point | null {
  if (path.length === 0) return null;
  // Go on from the point of the path nearest to the Player, so it never leads them back.
  let k = 0;
  for (let i = 1; i < path.length; i++) if (far(path[i]!, me) < far(path[k]!, me)) k = i;
  let from: Point = me;
  let left = lead;
  for (let i = k; i < path.length; i++) {
    const to = path[i]!;
    const d = far(from, to);
    if (d >= left && d > 0) return { x: from.x + ((to.x - from.x) * left) / d, y: from.y + ((to.y - from.y) * left) / d };
    left -= d;
    from = to;
  }
  return { x: from.x, y: from.y };
}
