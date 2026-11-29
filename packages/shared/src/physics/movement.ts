/**
 * Shared character movement on the tile grid: a circle sliding against solid tiles.
 * Used by the client for prediction and by the server as the authority, so both
 * agree on every step. Pure: no clock, no randomness.
 */

export interface WalkGrid {
  w: number;
  h: number;
  solid: ArrayLike<number>;
}

export const MOVE = {
  radius: 0.3,
  speed: 4.2,
  accelSeconds: 0.08,
} as const;

export function isSolidTile(g: WalkGrid, i: number, j: number): boolean {
  if (i < 0 || j < 0 || i >= g.w || j >= g.h) return true;
  return g.solid[j * g.w + i] === 1;
}

export function circleHitsGrid(g: WalkGrid, x: number, y: number, r: number): boolean {
  const i0 = Math.floor(x - r);
  const i1 = Math.floor(x + r);
  const j0 = Math.floor(y - r);
  const j1 = Math.floor(y + r);
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      if (!isSolidTile(g, i, j)) continue;
      const nx = Math.max(i, Math.min(x, i + 1));
      const ny = Math.max(j, Math.min(y, j + 1));
      const dx = x - nx;
      const dy = y - ny;
      if (dx * dx + dy * dy < r * r) return true;
    }
  }
  return false;
}

/** Move a circle by (dx, dy), sliding along walls. Sub-steps keep fast moves from tunnelling. */
export function moveCircle(g: WalkGrid, x: number, y: number, dx: number, dy: number, r: number = MOVE.radius): { x: number; y: number; blocked: boolean } {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 0.1));
  const sx = dx / steps;
  const sy = dy / steps;
  let blocked = false;
  for (let s = 0; s < steps; s++) {
    if (!circleHitsGrid(g, x + sx, y, r)) x += sx;
    else blocked = true;
    if (!circleHitsGrid(g, x, y + sy, r)) y += sy;
    else blocked = true;
  }
  return { x, y, blocked };
}

/** Ease a velocity toward its target (smooth starts and stops). */
export function easeVelocity(v: number, target: number, dt: number): number {
  const k = 1 - Math.exp(-dt / MOVE.accelSeconds);
  return v + (target - v) * k;
}

/**
 * Convert screen-direction input (WASD: up, down, left, right on screen) into a
 * world direction on the isometric grid, normalised to length 1 or 0.
 */
export function screenInputToWorld(left: boolean, right: boolean, up: boolean, down: boolean): { x: number; y: number } {
  let x = 0;
  let y = 0;
  if (up) {
    x -= 1;
    y -= 1;
  }
  if (down) {
    x += 1;
    y += 1;
  }
  if (left) {
    x -= 1;
    y += 1;
  }
  if (right) {
    x += 1;
    y -= 1;
  }
  const len = Math.hypot(x, y);
  return len === 0 ? { x: 0, y: 0 } : { x: x / len, y: y / len };
}
