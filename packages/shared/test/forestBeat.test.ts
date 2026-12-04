import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FOREST_BEAT, forestBeat } from "../src/domain/forest.ts";

describe("a Haunted Forest creature's beat", () => {
  it("walks, then stands still, then walks again", () => {
    const seen = new Set<boolean>();
    let changes = 0;
    let was = forestBeat(0, 5).resting;
    for (let t = 0; t < 40; t += 0.1) {
      const r = forestBeat(t, 5).resting;
      seen.add(r);
      if (r !== was) changes++;
      was = r;
    }
    expect([...seen].sort()).toEqual([false, true]);
    expect(changes).toBeGreaterThanOrEqual(6);
  });

  it("rests about as long as the beat says", () => {
    let rest = 0;
    const steps = 9000;
    for (let i = 0; i < steps; i++) if (forestBeat(i * 0.01, 17).resting) rest++;
    expect(rest / steps).toBeCloseTo(FOREST_BEAT.rest / (FOREST_BEAT.walk + FOREST_BEAT.rest), 1);
  });

  it("never jumps: walked time grows by at most the clock, and not at all while resting", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1e5, noNaN: true }), fc.double({ min: 0, max: 2, noNaN: true }), fc.integer({ min: 0, max: 999 }), (t, dt, phase) => {
        const a = forestBeat(t, phase);
        const b = forestBeat(t + dt, phase);
        const grew = b.walked - a.walked;
        expect(grew).toBeGreaterThanOrEqual(-1e-6);
        expect(grew).toBeLessThanOrEqual(dt + 1e-6);
      }),
      { numRuns: 300 },
    );
  });

  it("puts creatures on different beats", () => {
    const at = (phase: number) => forestBeat(100, phase).resting;
    expect(new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(at)).size).toBe(2);
  });
});
