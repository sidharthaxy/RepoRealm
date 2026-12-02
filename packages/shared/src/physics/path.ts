import { circleHitsGrid, isSolidTile, MOVE, type WalkGrid } from "./movement.ts";

type Pt = { x: number; y: number };

/**
 * A* on the tile grid with 8-way moves and no corner cutting. Returns waypoints at
 * tile centres from the tile after `start` to `goal`, or an empty list if unreachable.
 */
export function findPath(g: WalkGrid, sx: number, sy: number, gx: number, gy: number, maxNodes = 6000): Pt[] {
  const si = Math.floor(sx);
  const sj = Math.floor(sy);
  let gi = Math.floor(gx);
  let gj = Math.floor(gy);
  if (isSolidTile(g, gi, gj)) {
    const near = nearestFree(g, gi, gj);
    if (!near) return [];
    [gi, gj] = near;
  }
  if (si === gi && sj === gj) return [{ x: gx, y: gy }];
  const a = astar(g, si, sj, gi, gj, maxNodes);
  return a.reached ? a.tiles.map((k) => centre(g, k)) : [];
}

/**
 * The tiles A* walks from (si, sj) toward (gi, gj), excluding the start tile. When the goal
 * can't be reached, `tiles` leads to the reachable tile closest to it instead.
 */
function astar(g: WalkGrid, si: number, sj: number, gi: number, gj: number, maxNodes: number): { tiles: number[]; reached: boolean } {
  const W = g.w;
  const idx = (i: number, j: number) => j * W + i;
  const gScore = new Map<number, number>();
  const came = new Map<number, number>();
  const open: { k: number; f: number }[] = [];
  const h = (i: number, j: number) => {
    const dx = Math.abs(i - gi);
    const dy = Math.abs(j - gj);
    return Math.max(dx, dy) + 0.414 * Math.min(dx, dy);
  };
  const startK = idx(si, sj);
  gScore.set(startK, 0);
  open.push({ k: startK, f: h(si, sj) });
  const closed = new Set<number>();
  let expanded = 0;
  let closest = startK;
  let closestH = h(si, sj);
  const trace = (end: number) => {
    const out: number[] = [];
    let k = end;
    while (k !== startK) {
      out.push(k);
      k = came.get(k)!;
    }
    return out.reverse();
  };

  while (open.length > 0 && expanded < maxNodes) {
    let best = 0;
    for (let n = 1; n < open.length; n++) if (open[n]!.f < open[best]!.f) best = n;
    const cur = open.splice(best, 1)[0]!;
    if (closed.has(cur.k)) continue;
    closed.add(cur.k);
    expanded++;
    const ci = cur.k % W;
    const cj = Math.floor(cur.k / W);
    if (ci === gi && cj === gj) return { tiles: trace(cur.k), reached: true };
    const hc = h(ci, cj);
    if (hc < closestH) {
      closestH = hc;
      closest = cur.k;
    }
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        if (di === 0 && dj === 0) continue;
        const ni = ci + di;
        const nj = cj + dj;
        if (isSolidTile(g, ni, nj)) continue;
        if (di !== 0 && dj !== 0 && (isSolidTile(g, ci + di, cj) || isSolidTile(g, ci, cj + dj))) continue;
        const nk = idx(ni, nj);
        if (closed.has(nk)) continue;
        const cost = (gScore.get(cur.k) ?? 0) + (di !== 0 && dj !== 0 ? 1.414 : 1);
        if (cost < (gScore.get(nk) ?? Infinity)) {
          gScore.set(nk, cost);
          came.set(nk, cur.k);
          open.push({ k: nk, f: cost + h(ni, nj) });
        }
      }
  }
  return { tiles: trace(closest), reached: false };
}

function centre(g: WalkGrid, k: number): Pt {
  return { x: (k % g.w) + 0.5, y: Math.floor(k / g.w) + 0.5 };
}

function nearestFree(g: WalkGrid, i: number, j: number): [number, number] | null {
  for (let r = 1; r < 6; r++)
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        if (!isSolidTile(g, i + di, j + dj)) return [i + di, j + dj];
      }
  return null;
}

/** A little clearance beyond the body, so straightened routes don't graze corners. */
const CLEARANCE = 0.04;

/** Whether a character of radius `r` can walk the straight line from a to b without touching a solid tile. */
export function clearLine(g: WalkGrid, ax: number, ay: number, bx: number, by: number, r: number = MOVE.radius): boolean {
  const rr = r + CLEARANCE;
  const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.1));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    if (circleHitsGrid(g, ax + (bx - ax) * t, ay + (by - ay) * t, rr)) return false;
  }
  return true;
}

/**
 * Drop every waypoint the walker can skip: from each point, head for the farthest later
 * waypoint in a clear straight line. Open floor becomes one straight walk.
 */
export function smoothPath(g: WalkGrid, sx: number, sy: number, raw: Pt[], r: number = MOVE.radius): Pt[] {
  const out: Pt[] = [];
  let ax = sx;
  let ay = sy;
  let i = 0;
  while (i < raw.length) {
    let j = raw.length - 1;
    while (j > i && !clearLine(g, ax, ay, raw[j]!.x, raw[j]!.y, r)) j--;
    out.push(raw[j]!);
    ax = raw[j]!.x;
    ay = raw[j]!.y;
    i = j + 1;
  }
  return out;
}

export interface WalkPlan {
  /** Straightened waypoints after the start, ending at `end`. Empty when there is nowhere to go. */
  path: Pt[];
  /** Where the walk ends. */
  end: Pt;
  /** True when `end` is the point asked for; false when it is the nearest reachable stand-in. */
  exact: boolean;
}

/**
 * Plan a click-to-walk: a straightened route that ends exactly at (gx, gy) when a character
 * of radius `r` can stand there, at the centre of its tile when it can't quite, and at the
 * reachable tile nearest to it when the spot can't be reached at all (a wall, the void, a
 * roped-off floor).
 */
export function planWalk(g: WalkGrid, sx: number, sy: number, gx: number, gy: number, r: number = MOVE.radius, maxNodes = 6000): WalkPlan {
  const goalFree = !circleHitsGrid(g, gx, gy, r + CLEARANCE);
  if (goalFree && clearLine(g, sx, sy, gx, gy, r)) return { path: [{ x: gx, y: gy }], end: { x: gx, y: gy }, exact: true };
  const si = Math.floor(sx);
  const sj = Math.floor(sy);
  // A click past the edge of the Area aims at the nearest tile on its edge.
  const gi = Math.max(0, Math.min(g.w - 1, Math.floor(gx)));
  const gj = Math.max(0, Math.min(g.h - 1, Math.floor(gy)));
  const a = astar(g, si, sj, gi, gj, maxNodes);
  if (!a.reached && a.tiles.length === 0) return { path: [], end: { x: sx, y: sy }, exact: false };
  const raw = a.tiles.map((k) => centre(g, k));
  // Reaching the clicked tile counts, even when the body only fits at the tile's centre.
  const exact = a.reached && gi === Math.floor(gx) && gj === Math.floor(gy);
  const goalTile = raw.length > 0 ? raw[raw.length - 1]! : { x: si + 0.5, y: sj + 0.5 };
  const route = (end: Pt) => {
    const pts = raw.length === 0 ? [end] : [...raw.slice(0, -1), end];
    return smoothPath(g, sx, sy, pts, r);
  };
  if (exact && goalFree) {
    // The last leg into the clicked point must be clear too; near a wall corner it may not be.
    const path = route({ x: gx, y: gy });
    const prev = path.length > 1 ? path[path.length - 2]! : { x: sx, y: sy };
    if (clearLine(g, prev.x, prev.y, gx, gy, r)) return { path, end: { x: gx, y: gy }, exact };
  }
  return { path: route(goalTile), end: goalTile, exact };
}
