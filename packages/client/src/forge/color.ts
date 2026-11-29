/** Colours are packed as little-endian RGBA (the byte order of ImageData). */
export type C = number;

export function rgba(r: number, g: number, b: number, a = 255): C {
  return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

export function hex(h: string, a = 255): C {
  const n = parseInt(h.slice(1), 16);
  return rgba((n >> 16) & 255, (n >> 8) & 255, n & 255, a);
}

export const R = (c: C) => c & 255;
export const G = (c: C) => (c >>> 8) & 255;
export const B = (c: C) => (c >>> 16) & 255;
export const A = (c: C) => c >>> 24;

export function mix(c1: C, c2: C, t: number): C {
  const u = 1 - t;
  return rgba(
    Math.round(R(c1) * u + R(c2) * t),
    Math.round(G(c1) * u + G(c2) * t),
    Math.round(B(c1) * u + B(c2) * t),
    Math.round(A(c1) * u + A(c2) * t),
  );
}

export function scale(c: C, f: number): C {
  return rgba(Math.min(255, Math.round(R(c) * f)), Math.min(255, Math.round(G(c) * f)), Math.min(255, Math.round(B(c) * f)), A(c));
}

export function alpha(c: C, a: number): C {
  return ((c & 0x00ffffff) | (Math.round(a) << 24)) >>> 0;
}

export function toHex(c: C): string {
  return `#${[R(c), G(c), B(c)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

export type Ramp = C[];

export function ramp(...hexes: string[]): Ramp {
  return hexes.map((h) => hex(h));
}

/** Pick from a ramp with clamping. */
export function pick(r: Ramp, idx: number): C {
  const k = Math.max(0, Math.min(r.length - 1, Math.round(idx)));
  return r[k]!;
}

/** Build a 5-step ramp around a base colour (used for Guild colours and portals). */
export function rampFrom(base: string): Ramp {
  const c = hex(base);
  return [scale(c, 0.35), scale(c, 0.58), scale(c, 0.8), c, mix(c, hex("#fff6d8"), 0.35), mix(c, hex("#fff6d8"), 0.65)];
}
