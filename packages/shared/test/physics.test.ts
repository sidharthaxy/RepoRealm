import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { circleHitsGrid, moveCircle, screenInputToWorld, type WalkGrid } from "../src/physics/movement.ts";
import { findPath } from "../src/physics/path.ts";

/** Build a grid from rows of "." (free) and "#" (solid). */
function grid(rows: string[]): WalkGrid {
  const h = rows.length;
  const w = rows[0]!.length;
  const solid = rows.flatMap((r) => [...r].map((c) => (c === "#" ? 1 : 0)));
  return { w, h, solid };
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

describe("moveCircle", () => {
  it("moves freely in open space", () => {
    const r = moveCircle(ROOM, 2, 2, 1, 0.5);
    expect(r.x).toBeCloseTo(3, 9);
    expect(r.y).toBeCloseTo(2.5, 9);
    expect(r.blocked).toBe(false);
  });

  it("stops at a wall and slides along it", () => {
    // Walking diagonally into the top wall: y is held, x keeps going.
    const r = moveCircle(ROOM, 2, 1.5, 1, -2);
    expect(r.blocked).toBe(true);
    expect(r.y).toBeGreaterThanOrEqual(1.3 - 1e-9);
    expect(r.x).toBeCloseTo(3, 9);
  });

  it("never tunnels through a one-tile wall, even when moving fast", () => {
    const r = moveCircle(ROOM, 3.5, 3.5, 5, 0);
    expect(r.x).toBeLessThanOrEqual(4 - 0.3 + 1e-9);
  });

  it("never ends inside a wall, from any free start and any move", () => {
    fc.assert(
      fc.property(fc.double({ min: 1.3, max: 8.7, noNaN: true }), fc.double({ min: 1.3, max: 5.7, noNaN: true }), fc.double({ min: -6, max: 6, noNaN: true }), fc.double({ min: -6, max: 6, noNaN: true }), (x, y, dx, dy) => {
        fc.pre(!circleHitsGrid(ROOM, x, y, 0.3));
        const r = moveCircle(ROOM, x, y, dx, dy);
        expect(circleHitsGrid(ROOM, r.x, r.y, 0.3)).toBe(false);
      }),
    );
  });
});

describe("findPath", () => {
  it("routes around an obstacle with tile-centre waypoints", () => {
    const path = findPath(ROOM, 2.5, 3.5, 7.5, 3.5);
    expect(path.length).toBeGreaterThan(0);
    expect(path.at(-1)).toEqual({ x: 7.5, y: 3.5 });
    for (const p of path) expect(ROOM.solid[Math.floor(p.y) * ROOM.w + Math.floor(p.x)]).toBe(0);
    // Consecutive waypoints are neighbours.
    let prev = { x: 2.5, y: 3.5 };
    for (const p of path) {
      expect(Math.max(Math.abs(p.x - prev.x), Math.abs(p.y - prev.y))).toBeLessThanOrEqual(1);
      prev = p;
    }
  });

  it("does not cut corners of solid tiles", () => {
    const g = grid(["####", "#.##", "##.#", "####"]);
    expect(findPath(g, 1.5, 1.5, 2.5, 2.5)).toEqual([]);
  });

  it("returns an empty list when the goal is walled off", () => {
    const g = grid(["#######", "#..#..#", "#..#..#", "#######"]);
    expect(findPath(g, 1.5, 1.5, 5.5, 1.5)).toEqual([]);
  });

  it("aims for the nearest free tile when the goal is solid", () => {
    const path = findPath(ROOM, 2.5, 2.5, 4.5, 3.5);
    expect(path.length).toBeGreaterThan(0);
    const end = path.at(-1)!;
    expect(ROOM.solid[Math.floor(end.y) * ROOM.w + Math.floor(end.x)]).toBe(0);
  });

  it("returns the goal itself when already on its tile", () => {
    expect(findPath(ROOM, 2.2, 2.2, 2.8, 2.6)).toEqual([{ x: 2.8, y: 2.6 }]);
  });
});

describe("screenInputToWorld", () => {
  const s = Math.SQRT1_2;
  const near = (v: { x: number; y: number }, x: number, y: number) => {
    expect(v.x).toBeCloseTo(x, 12);
    expect(v.y).toBeCloseTo(y, 12);
  };
  it("maps screen directions onto the isometric grid", () => {
    near(screenInputToWorld(false, false, true, false), -s, -s);
    near(screenInputToWorld(false, false, false, true), s, s);
    near(screenInputToWorld(true, false, false, false), -s, s);
    near(screenInputToWorld(false, true, false, false), s, -s);
  });

  it("is unit length or zero for any key combination", () => {
    for (let m = 0; m < 16; m++) {
      const v = screenInputToWorld(!!(m & 1), !!(m & 2), !!(m & 4), !!(m & 8));
      const len = Math.hypot(v.x, v.y);
      expect(len === 0 || Math.abs(len - 1) < 1e-12).toBe(true);
    }
    expect(screenInputToWorld(true, true, false, false)).toEqual({ x: 0, y: 0 });
  });

  it("up and right together walks straight along -j", () => {
    near(screenInputToWorld(false, true, true, false), 0, -1);
  });
});
