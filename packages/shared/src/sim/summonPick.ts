/**
 * Which enemy a summon is aimed at when the Player didn't name one: the closest, so Kiro works
 * where the Player stands instead of walking off to a far Room. Enemies in the Player's own Room
 * come first, then the rest by distance. Pure.
 */

export interface Point {
  x: number;
  y: number;
}

export interface RoomBox {
  id: string;
  i: number;
  j: number;
  w: number;
  d: number;
}

/** The Room a point stands in, or null in a corridor. */
export function roomAt(rooms: readonly RoomBox[], p: Point): string | null {
  const r = rooms.find((r) => p.x >= r.i && p.x < r.i + r.w && p.y >= r.j && p.y < r.j + r.d);
  return r ? r.id : null;
}

/** The candidates in summon order: same Room as the Player first, then nearest first. Stable for ties. */
export function summonOrder<T extends Point & { room?: string }>(candidates: readonly T[], me: Point, myRoom: string | null): T[] {
  return candidates
    .map((c, k) => ({ c, k, near: myRoom !== null && c.room === myRoom ? 0 : 1, d: Math.hypot(c.x - me.x, c.y - me.y) }))
    .sort((a, b) => a.near - b.near || a.d - b.d || a.k - b.k)
    .map((x) => x.c);
}
