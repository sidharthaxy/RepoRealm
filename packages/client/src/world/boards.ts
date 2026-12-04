import { BOARD_LINE_MAX } from "../forge/text.ts";
import { isoX, isoY } from "../forge/iso.ts";

/** Where a door's or Portal's name board hangs: centred on the lintel over the middle of its opening (Requirement 59). */
export function boardAt(z: { i: number; j: number; w: number; d: number }): { x: number; y: number } {
  const TOP = 50;
  // A door in a wall along j (one tile deep, two long), or one along i.
  const [i, j] = z.w <= z.d ? [z.i, z.j + z.d / 2] : [z.i + z.w / 2, z.j];
  return { x: Math.round(isoX(i, j)), y: Math.round(isoY(i, j, TOP)) };
}

/** The widest a board can be, in world pixels: Silkscreen 8 px is at most 7 px a character (W, M), plus the frame. */
export const BOARD_MAX_W = BOARD_LINE_MAX * 7 + 12;
/** The tallest a board can be: two lines. */
export const BOARD_MAX_H = 2 * 9 + 5;
