import { hash3 } from "@reporealm/shared";

export { hash3 };

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Smooth value noise in [0, 1). Deterministic. */
export function vnoise(x: number, y: number, seed = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const tx = smooth(x - xi);
  const ty = smooth(y - yi);
  const a = hash3(xi, yi, seed);
  const b = hash3(xi + 1, yi, seed);
  const c = hash3(xi, yi + 1, seed);
  const d = hash3(xi + 1, yi + 1, seed);
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
}

/** Two octaves of value noise. */
export function fbm(x: number, y: number, seed = 0): number {
  return vnoise(x, y, seed) * 0.65 + vnoise(x * 2.3, y * 2.3, seed + 17) * 0.35;
}
