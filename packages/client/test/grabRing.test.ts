import { describe, expect, it } from "vitest";
import { grabRing, heroRing } from "../src/forge/fx.ts";

/** Requirement 61.5: your character, picked up to drag, stands in a bigger green ring that pulses. */
describe("the grab ring", () => {
  it("is wider than the everyday ring and centred under the feet", () => {
    const [g, h] = [grabRing(0), heroRing()];
    expect(g.buf.w).toBeGreaterThan(h.buf.w);
    expect([g.ax, g.ay]).toEqual([g.buf.w / 2, g.buf.h / 2]);
  });

  it("pulses: its two frames differ, and frames repeat", () => {
    const pixels = (f: number) => Array.from(grabRing(f).buf.data).filter(Boolean).length;
    expect(pixels(1)).toBeGreaterThan(pixels(0));
    expect(pixels(2)).toBe(pixels(0));
  });
});
