import { describe, expect, it } from "vitest";
import { DRAG_PX, isDrag, PINCH_STEP, wheelAction } from "../src/ui/viewControls.ts";

/** Requirement 61: looking around without zooming by accident. */

describe("a press", () => {
  it("is a click until it moves further than a few pixels", () => {
    const at = { x: 100, y: 100 };
    expect(isDrag(at, { clientX: 100 + DRAG_PX, clientY: 100 })).toBe(false);
    expect(isDrag(at, { clientX: 104, clientY: 104 + DRAG_PX })).toBe(true);
  });
});

describe("a wheel or trackpad gesture", () => {
  it("moves the view the way two fingers move, and never zooms", () => {
    for (const [dx, dy] of [[0, 30], [12, -5], [-80, 0], [0, 400]] as const) {
      const w = wheelAction({ deltaX: dx, deltaY: dy, deltaMode: 0, ctrlKey: false }, 0);
      expect(w.zoom).toBeUndefined();
      expect(w.pan).toEqual({ x: -dx || 0, y: -dy || 0 });
    }
  });

  it("counts a mouse wheel's lines as pixels", () => {
    expect(wheelAction({ deltaX: 0, deltaY: 3, deltaMode: 1, ctrlKey: false }, 0).pan).toEqual({ x: 0, y: -48 });
  });

  it("zooms one step per pinch, in or out, and only after enough movement", () => {
    let pinch = 0;
    const steps: number[] = [];
    for (let k = 0; k < 10; k++) {
      const w = wheelAction({ deltaX: 0, deltaY: -10, deltaMode: 0, ctrlKey: true }, pinch);
      pinch = w.pinch;
      expect(w.pan).toBeUndefined();
      if (w.zoom) steps.push(w.zoom);
    }
    expect(steps).toEqual(Array(Math.floor(100 / PINCH_STEP)).fill(1));
    expect(wheelAction({ deltaX: 0, deltaY: PINCH_STEP, deltaMode: 0, ctrlKey: true }, 0).zoom).toBe(-1);
  });
});
