import { describe, expect, it } from "vitest";
import { DEMO_STEPS } from "@reporealm/shared";
import { placeBubble, TOUR, tourFor } from "../src/ui/tour.ts";

/** Requirement 62: the guided tour. */

describe("the tour's steps", () => {
  it("start with a welcome and end with what to do next", () => {
    expect(TOUR[0]!.target).toBeNull();
    expect(TOUR.at(-1)!.target).toBeNull();
  });

  it("play Demo_Realm moments only for a Guest there, and only real ones", () => {
    expect(tourFor(false).some((s) => s.demo !== undefined)).toBe(false);
    expect(tourFor(true).length).toBe(TOUR.length);
    for (const s of TOUR) if (s.demo !== undefined) expect(DEMO_STEPS[s.demo]).toBeDefined();
  });

  it("say something short on every step", () => {
    for (const s of TOUR) {
      expect(s.title.length).toBeLessThanOrEqual(40);
      expect(s.text.length).toBeLessThanOrEqual(170);
    }
  });
});

describe("the bubble", () => {
  const VW = 1200;
  const VH = 800;
  it("sits in the middle with no arrow when there is nothing to point at", () => {
    expect(placeBubble(null, VW, VH, 340, 160)).toEqual({ x: 430, y: 320, arrow: null, ax: 0 });
  });

  it("goes below a target near the top, arrow up at its middle", () => {
    const b = placeBubble({ x: 20, y: 20, w: 60, h: 60 }, VW, VH, 340, 160);
    expect(b.arrow).toBe("up");
    expect(b.y).toBeGreaterThan(80);
    expect(b.x + b.ax).toBeCloseTo(50, -1);
  });

  it("goes above a target near the bottom, arrow down, and stays on screen", () => {
    const b = placeBubble({ x: 1150, y: 720, w: 44, h: 60 }, VW, VH, 340, 160);
    expect(b.arrow).toBe("down");
    expect(b.y + 160).toBeLessThanOrEqual(720);
    expect(b.x + 340).toBeLessThanOrEqual(VW - 8);
    expect(b.ax).toBeLessThanOrEqual(340 - 18);
  });
});
