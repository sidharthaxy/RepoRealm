import { isSolidTile, type WalkGrid } from "./movement.ts";

/**
 * A* on the tile grid with 8-way moves and no corner cutting. Returns waypoints at
 * tile centres from the tile after `start` to `goal`, or an empty list if unreachable.
 */
export function findPath(g: WalkGrid, sx: number, sy: number, gx: number, gy: number, maxNodes = 6000): { x: number; y: number }[] {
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

  while (open.length > 0 && expanded < maxNodes) {
    let best = 0;
    for (let n = 1; n < open.length; n++) if (open[n]!.f < open[best]!.f) best = n;
    const cur = open.splice(best, 1)[0]!;
    if (closed.has(cur.k)) continue;
    closed.add(cur.k);
    expanded++;
    const ci = cur.k % W;
    const cj = Math.floor(cur.k / W);
    if (ci === gi && cj === gj) {
      const out: { x: number; y: number }[] = [];
      let k = cur.k;
      while (k !== startK) {
        out.push({ x: (k % W) + 0.5, y: Math.floor(k / W) + 0.5 });
        k = came.get(k)!;
      }
      out.reverse();
      return out;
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
  return [];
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
