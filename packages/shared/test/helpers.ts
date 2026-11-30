import { isSolidTile, type WalkGrid } from "../src/physics/movement.ts";

/** Tiles reachable from (x, y) with the same moves `findPath` allows: 8-way, no corner cutting. */
export function reachableFrom(g: WalkGrid, x: number, y: number): Set<number> {
  const si = Math.floor(x);
  const sj = Math.floor(y);
  const seen = new Set<number>();
  if (isSolidTile(g, si, sj)) return seen;
  const queue: [number, number][] = [[si, sj]];
  seen.add(sj * g.w + si);
  while (queue.length > 0) {
    const [ci, cj] = queue.pop()!;
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        if (di === 0 && dj === 0) continue;
        const ni = ci + di;
        const nj = cj + dj;
        if (isSolidTile(g, ni, nj)) continue;
        if (di !== 0 && dj !== 0 && (isSolidTile(g, ci + di, cj) || isSolidTile(g, ci, cj + dj))) continue;
        const k = nj * g.w + ni;
        if (seen.has(k)) continue;
        seen.add(k);
        queue.push([ni, nj]);
      }
  }
  return seen;
}

export function tileFree(g: WalkGrid, x: number, y: number): boolean {
  return !isSolidTile(g, Math.floor(x), Math.floor(y));
}
