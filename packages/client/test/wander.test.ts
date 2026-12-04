import { describe, expect, it } from "vitest";
import type { WalkGrid } from "@reporealm/shared";
import { clearWalk, newWander, stepWander, WANDER_STYLES, type Wander } from "../src/world/wander.ts";

/** A 12×12 room with walls all round and one wall tile at (8, 6). */
function room(): WalkGrid {
  const w = 12;
  const h = 12;
  const solid = new Array<number>(w * h).fill(0);
  for (let i = 0; i < w; i++) {
    solid[i] = 1;
    solid[(h - 1) * w + i] = 1;
  }
  for (let j = 0; j < h; j++) {
    solid[j * w] = 1;
    solid[j * w + w - 1] = 1;
  }
  solid[6 * w + 8] = 1;
  return { w, h, solid };
}

/** A repeatable random source. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const style = WANDER_STYLES.normal;
const anchor = { x: 6, y: 6 };

describe("creatures wandering around their spot", () => {
  it("walk, then stand still for a while, then walk again", () => {
    const g = room();
    const rand = seeded(7);
    const w: Wander = newWander(rand, style);
    let walking = 0;
    let resting = 0;
    let starts = 0;
    let was = false;
    for (let i = 0; i < 60 * 40; i++) {
      stepWander(w, 1 / 60, anchor, g, style, rand);
      const now = w.to !== null;
      if (now) walking++;
      else resting++;
      if (now && !was) starts++;
      was = now;
    }
    expect(starts).toBeGreaterThanOrEqual(3);
    expect(walking).toBeGreaterThan(0);
    expect(resting).toBeGreaterThan(walking * 0.5);
  });

  it("never leave their radius, never stand in a wall, and move no faster than the style", () => {
    const g = room();
    for (const seed of [1, 2, 3, 4, 5]) {
      const rand = seeded(seed);
      const w = newWander(rand, style);
      let last = { x: w.ox, y: w.oy };
      for (let i = 0; i < 60 * 30; i++) {
        stepWander(w, 1 / 60, anchor, g, style, rand);
        expect(Math.hypot(w.ox, w.oy)).toBeLessThanOrEqual(style.radius + 1e-9);
        expect(clearWalk(g, anchor.x + w.ox, anchor.y + w.oy, anchor.x + w.ox, anchor.y + w.oy)).toBe(true);
        expect(Math.hypot(w.ox - last.x, w.oy - last.y)).toBeLessThanOrEqual(style.speed / 60 + 1e-9);
        last = { x: w.ox, y: w.oy };
      }
    }
  });

  it("keep a big Lich closer to its post", () => {
    const g = room();
    const rand = seeded(9);
    const w = newWander(rand, style);
    for (let i = 0; i < 60 * 30; i++) {
      stepWander(w, 1 / 60, anchor, g, style, rand, 0.5);
      expect(Math.hypot(w.ox, w.oy)).toBeLessThanOrEqual(style.radius * 0.5 + 1e-9);
    }
  });

  it("go home when their spot moves somewhere they would be in a wall", () => {
    const g = room();
    const w: Wander = { ox: 2, oy: 0, to: null, rest: 5, flip: false };
    stepWander(w, 1 / 60, { x: 6, y: 6 }, g, style, seeded(1));
    expect([w.ox, w.oy]).toEqual([0, 0]);
  });
});
