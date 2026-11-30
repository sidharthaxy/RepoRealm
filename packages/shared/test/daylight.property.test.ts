import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { daylightAt, describeSky, formatHour, lightIsBurning, skyAlphas, type DayPhase } from "../src/domain/daylight.ts";

/**
 * Property 11: Daylight is consistent and monotonic.
 * Validates: Requirements 20.3, 20.5, 20.9
 */

const PHASES: DayPhase[] = ["night", "dawn", "day", "dusk"];
const hour = fc.double({ min: -48, max: 48, noNaN: true, noDefaultInfinity: true });

describe("Property 11: daylight", () => {
  it("sun is in [0, 1]; weights are non-negative, sum to 1, and at most two are non-zero", () => {
    fc.assert(
      fc.property(hour, (h) => {
        const d = daylightAt(h);
        expect(d.sun).toBeGreaterThanOrEqual(0);
        expect(d.sun).toBeLessThanOrEqual(1);
        const w = PHASES.map((p) => d.weights[p]);
        for (const v of w) expect(v).toBeGreaterThanOrEqual(0);
        expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
        expect(w.filter((v) => v > 0).length).toBeLessThanOrEqual(2);
        expect(d.hour).toBeGreaterThanOrEqual(0);
        expect(d.hour).toBeLessThan(24);
      }),
    );
  });

  it("repeats every 24 hours", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 24, maxExcluded: true, noNaN: true }), fc.integer({ min: -3, max: 3 }), (h, k) => {
        const a = daylightAt(h);
        const b = daylightAt(h + 24 * k);
        expect(b.sun).toBeCloseTo(a.sun, 9);
        expect(b.phase).toBe(a.phase);
        for (const p of PHASES) expect(b.weights[p]).toBeCloseTo(a.weights[p], 9);
      }),
    );
  });

  it("a light that burns at sun s burns at every darker s' < s", () => {
    fc.assert(
      fc.property(fc.string(), fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (key, a, b) => {
        const [lo, hi] = a < b ? [a, b] : [b, a];
        if (lightIsBurning(hi, key)) expect(lightIsBurning(lo, key)).toBe(true);
      }),
    );
  });

  it("every light burns at night and none burns in full daylight", () => {
    fc.assert(
      fc.property(fc.string(), (key) => {
        expect(lightIsBurning(daylightAt(23).sun, key)).toBe(true);
        expect(lightIsBurning(daylightAt(12).sun, key)).toBe(false);
      }),
    );
  });

  it("skyAlphas over the night glass reproduces the keyframe weights exactly", () => {
    fc.assert(
      fc.property(hour, (h) => {
        const { weights } = daylightAt(h);
        const a = skyAlphas(weights);
        // Composite: start from the baked night glass, then draw dawn, day, dusk in order.
        let mix: Record<DayPhase, number> = { night: 1, dawn: 0, day: 0, dusk: 0 };
        for (const k of ["dawn", "day", "dusk"] as const) {
          const t = a[k];
          const next: Record<DayPhase, number> = { night: mix.night * (1 - t), dawn: mix.dawn * (1 - t), day: mix.day * (1 - t), dusk: mix.dusk * (1 - t) };
          next[k] += t;
          mix = next;
        }
        for (const p of PHASES) expect(mix[p]).toBeCloseTo(weights[p], 9);
      }),
    );
  });
});

describe("daylight examples", () => {
  it("names the phase in the window text", () => {
    expect(describeSky(23)).toMatch(/^Night, 23:00\./);
    expect(describeSky(12.5)).toMatch(/^Day, 12:30\./);
    expect(describeSky(6.5)).toMatch(/^Dawn, 06:30\./);
    expect(describeSky(18.5)).toMatch(/^Dusk, 18:30\./);
  });

  it("formats hours on a 24-hour clock and wraps", () => {
    expect(formatHour(0)).toBe("00:00");
    expect(formatHour(25.75)).toBe("01:45");
    expect(formatHour(-0.5)).toBe("23:30");
  });

  it("is dark at midnight and bright at noon", () => {
    expect(daylightAt(0).sun).toBe(0);
    expect(daylightAt(12).sun).toBe(1);
    expect(daylightAt(12).phase).toBe("day");
  });
});
