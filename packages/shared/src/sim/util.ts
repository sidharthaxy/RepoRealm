import type { CharacterEntity } from "../entities.ts";
import { moveCircle, type WalkGrid } from "../physics/movement.ts";
import type { Facing } from "../types.ts";

/** Turn a character to face along a world velocity (screen right = +i −j). */
export function faceVelocity(e: { view: "front" | "back"; flip: boolean }, vx: number, vy: number): void {
  const sx = vx - vy;
  const sy = (vx + vy) * 0.5;
  if (Math.abs(sx) + Math.abs(sy) < 0.05) return;
  e.view = sy < -0.05 ? "back" : sy > 0.05 ? "front" : e.view;
  if (Math.abs(sx) > 0.05) e.flip = sx < 0;
}

/** Screen direction of each grid facing: +j → down-left, −j → up-right, +i → down-right, −i → up-left. */
export function applySeatFacing(e: CharacterEntity, facing: Facing): void {
  e.view = facing === "+j" || facing === "+i" ? "front" : "back";
  e.flip = facing === "+j" || facing === "-i";
}

/** Walk a character one step along its path. */
export function stepAlong(grid: WalkGrid, e: CharacterEntity, dt: number, speed: number): void {
  const wp = e.path![0]!;
  const dx = wp.x - e.x;
  const dy = wp.y - e.y;
  const d = Math.hypot(dx, dy);
  if (d < 0.15) {
    e.path!.shift();
    return;
  }
  const r = moveCircle(grid, e.x, e.y, (dx / d) * speed * dt, (dy / d) * speed * dt);
  e.x = r.x;
  e.y = r.y;
  faceVelocity(e, dx, dy);
  e.pose = "walk";
}

/** "a > b > c" → "b › c". */
export function shortTest(testId: string): string {
  return testId.split(" > ").slice(1).join(" › ");
}

export function sizeOf(labels: string[]): "S" | "M" | "L" {
  const s = labels.find((l) => l.startsWith("size:"));
  return s === "size:L" ? "L" : s === "size:M" ? "M" : "S";
}

/** Nearest free tile centre to (x, y), searching outward. */
export function nearestFree(grid: WalkGrid, x: number, y: number): { x: number; y: number } {
  const i0 = Math.floor(x);
  const j0 = Math.floor(y);
  for (let r = 0; r < 8; r++)
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const i = i0 + di;
        const j = j0 + dj;
        if (i < 0 || j < 0 || i >= grid.w || j >= grid.h) continue;
        if (grid.solid[j * grid.w + i] === 0) return { x: i + 0.5, y: j + 0.5 };
      }
  return { x, y };
}
