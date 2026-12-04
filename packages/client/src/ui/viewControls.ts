/**
 * Looking around the world (Requirement 61): what a press, a drag, and a wheel or trackpad
 * gesture mean. Pure, so it can be tested without a browser.
 */

/** A press that moves further than this (CSS pixels) is a drag, not a click. */
export const DRAG_PX = 6;

export const isDrag = (start: { x: number; y: number }, now: { clientX: number; clientY: number }): boolean => Math.hypot(now.clientX - start.x, now.clientY - start.y) > DRAG_PX;

/** How much pinch (summed wheel delta with Ctrl, which is what a trackpad pinch sends) makes one zoom step. */
export const PINCH_STEP = 40;

/**
 * A wheel event: a pinch (Ctrl held) zooms one step per PINCH_STEP of movement; anything else
 * (two fingers on a trackpad, a mouse wheel) moves the view the way the fingers move the page.
 */
export function wheelAction(e: { deltaX: number; deltaY: number; deltaMode: number; ctrlKey: boolean }, pinch: number): { pinch: number; zoom?: 1 | -1; pan?: { x: number; y: number } } {
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
  if (e.ctrlKey) {
    const sum = pinch + e.deltaY * unit;
    if (Math.abs(sum) < PINCH_STEP) return { pinch: sum };
    return { pinch: 0, zoom: sum < 0 ? 1 : -1 };
  }
  return { pinch: 0, pan: { x: -e.deltaX * unit || 0, y: -e.deltaY * unit || 0 } };
}
