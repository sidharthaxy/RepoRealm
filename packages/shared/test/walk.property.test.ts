import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isSolidTile, MOVE, type WalkGrid } from "../src/physics/movement.ts";
import { clearLine, findPath, planWalk, smoothPath } from "../src/physics/path.ts";

/**
 * Click-to-walk routes (planWalk): straight where the floor is open, never through a wall,
 * ending where you clicked, or at the reachable spot nearest to it.
 */

function grid(rows: string[]): WalkGrid {
  const h = rows.length;
  const w = rows[0]!.length;
  return { w, h, solid: rows.flatMap((r) => [...r].map((c) => (c === "#" ? 1 : 0))) };
}

const ROOM = grid([
  "##########",
  "#........#",
  "#........#",
  "#...##...#",
  "#...##...#",
  "#........#",
  "##########",
]);

/** A walled room: the right half is cut off by a solid column. */
const SPLIT = grid([
  "#########",
  "#...#...#",
  "#...#...#",
  "#...#...#",
  "#########",
]);

/** Tiles reachable from (si, sj) with the same moves as A*: 8-way, no corner cutting. */
function reachable(g: WalkGrid, si: number, sj: number): Set<number> {
  const seen = new Set([sj * g.w + si]);
  const queue = [[si, sj]];
  while (queue.length) {
    const [ci, cj] = queue.pop()!;
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const ni = ci! + di;
        const nj = cj! + dj;
        if ((di === 0 && dj === 0) || isSolidTile(g, ni, nj)) continue;
        if (di !== 0 && dj !== 0 && (isSolidTile(g, ci! + di, cj!) || isSolidTile(g, ci!, cj! + dj))) continue;
        const k = nj * g.w + ni;
        if (!seen.has(k)) {
          seen.add(k);
          queue.push([ni, nj]);
        }
      }
  }
  return seen;
}

const octile = (ai: number, aj: number, bi: number, bj: number) => {
  const dx = Math.abs(ai - bi);
  const dy = Math.abs(aj - bj);
  return Math.max(dx, dy) + 0.414 * Math.min(dx, dy);
};

/** A random room: border walls and scattered interior solids. */
const arbRoom = fc
  .record({ w: fc.integer({ min: 5, max: 12 }), h: fc.integer({ min: 5, max: 12 }), seed: fc.array(fc.boolean(), { minLength: 144, maxLength: 144 }), density: fc.integer({ min: 0, max: 3 }) })
  .map(({ w, h, seed, density }) => {
    const solid: number[] = [];
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const border = i === 0 || j === 0 || i === w - 1 || j === h - 1;
        const k = j * 12 + i;
        // density 0 = open floor; higher = more interior walls.
        const wall = density > 0 && seed[k]! && (seed[(k * 7 + 3) % 144]! || density > 1) && (seed[(k * 13 + 5) % 144]! || density > 2);
        solid.push(border || wall ? 1 : 0);
      }
    return { w, h, solid } as WalkGrid;
  });

describe("planWalk", () => {
  it("walks straight to the click across open floor", () => {
    const p = planWalk(ROOM, 1.5, 1.5, 7.2, 1.8);
    expect(p.exact).toBe(true);
    expect(p.path).toEqual([{ x: 7.2, y: 1.8 }]);
  });

  it("goes around an obstacle in a few straight legs and ends exactly at the click", () => {
    const p = planWalk(ROOM, 2.5, 3.5, 7.3, 3.6);
    expect(p.exact).toBe(true);
    expect(p.end).toEqual({ x: 7.3, y: 3.6 });
    expect(p.path.length).toBeLessThanOrEqual(3);
    expect(p.path.at(-1)).toEqual({ x: 7.3, y: 3.6 });
  });

  it("stops at the nearest reachable tile when the click is walled off", () => {
    const p = planWalk(SPLIT, 1.5, 2.5, 6.5, 2.5);
    expect(p.exact).toBe(false);
    expect(p.end).toEqual({ x: 3.5, y: 2.5 });
  });

  it("aims at the edge of the Area when the click is past it", () => {
    const p = planWalk(ROOM, 2.5, 2.5, 40, 2.5);
    expect(p.exact).toBe(false);
    expect(p.end).toEqual({ x: 8.5, y: 2.5 });
  });

  it("never routes through a wall, and ends on the click or the reachable tile nearest it", () => {
    fc.assert(
      fc.property(arbRoom, fc.nat(), fc.double({ min: -2, max: 14, noNaN: true }), fc.double({ min: -2, max: 14, noNaN: true }), (g, pick, gx, gy) => {
        const free: number[] = [];
        for (let k = 0; k < g.w * g.h; k++) if (!g.solid[k]) free.push(k);
        fc.pre(free.length > 0);
        const sk = free[pick % free.length]!;
        const si = sk % g.w;
        const sj = Math.floor(sk / g.w);
        const sx = si + 0.5;
        const sy = sj + 0.5;
        const plan = planWalk(g, sx, sy, gx, gy);

        // Every leg is walkable for the character's body.
        let ax = sx;
        let ay = sy;
        for (const p of plan.path) {
          expect(clearLine(g, ax, ay, p.x, p.y, MOVE.radius)).toBe(true);
          ax = p.x;
          ay = p.y;
        }
        // The route ends where the plan says.
        if (plan.path.length > 0) expect(plan.path.at(-1)).toEqual(plan.end);

        const reach = reachable(g, si, sj);
        const ei = Math.floor(plan.end.x);
        const ej = Math.floor(plan.end.y);
        expect(reach.has(ej * g.w + ei)).toBe(true);
        const gi = Math.max(0, Math.min(g.w - 1, Math.floor(gx)));
        const gj = Math.max(0, Math.min(g.h - 1, Math.floor(gy)));
        if (plan.exact) {
          expect([ei, ej]).toEqual([Math.floor(gx), Math.floor(gy)]);
        } else {
          // Nothing reachable is closer to the clicked tile than where the walk ends.
          let best = Infinity;
          for (const k of reach) best = Math.min(best, octile(k % g.w, Math.floor(k / g.w), gi, gj));
          expect(octile(ei, ej, gi, gj)).toBeCloseTo(best, 6);
          expect(reach.has(gj * g.w + gi) && gi === Math.floor(gx) && gj === Math.floor(gy)).toBe(false);
        }
      }),
      { numRuns: 400 },
    );
  });
});

describe("smoothPath", () => {
  it("keeps a subsequence of the tile route that is never longer and ends at the same place", () => {
    fc.assert(
      fc.property(arbRoom, fc.nat(), fc.nat(), (g, a, b) => {
        const free: number[] = [];
        for (let k = 0; k < g.w * g.h; k++) if (!g.solid[k]) free.push(k);
        fc.pre(free.length > 1);
        const s = free[a % free.length]!;
        const t = free[b % free.length]!;
        const sx = (s % g.w) + 0.5;
        const sy = Math.floor(s / g.w) + 0.5;
        const raw = findPath(g, sx, sy, (t % g.w) + 0.5, Math.floor(t / g.w) + 0.5);
        fc.pre(raw.length > 0);
        const smooth = smoothPath(g, sx, sy, raw);
        const len = (pts: { x: number; y: number }[]) => pts.reduce((acc, p, k) => acc + Math.hypot(p.x - (k ? pts[k - 1]!.x : sx), p.y - (k ? pts[k - 1]!.y : sy)), 0);
        expect(smooth.at(-1)).toEqual(raw.at(-1));
        expect(len(smooth)).toBeLessThanOrEqual(len(raw) + 1e-9);
        let from = 0;
        for (const p of smooth) {
          const at = raw.findIndex((q, k) => k >= from && q.x === p.x && q.y === p.y);
          expect(at).toBeGreaterThanOrEqual(from);
          from = at + 1;
        }
      }),
      { numRuns: 300 },
    );
  });
});
