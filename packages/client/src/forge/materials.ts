import type { FloorKind, Theme } from "@reporealm/shared";
import { mix, pick, type C, type Ramp } from "./color.ts";
import { EDGE, type FaceSample } from "./iso.ts";
import { fbm, hash3, vnoise } from "./noise.ts";
import { P } from "./palette.ts";

const frac = (v: number) => v - Math.floor(v);

/* ---------------- Floors ---------------- */

/** Warm or cold flagstones laid in staggered rows of half-tile stones. */
export function flagstones(i: number, j: number, px: number, py: number, r: Ramp, base: number, seed: number, opts: { moss?: boolean; cracks?: boolean } = {}): C {
  const S = 0.5;
  const row = Math.floor(j / S);
  const off = row & 1 ? S * 0.5 : 0;
  const u = (i + off) / S;
  const col = Math.floor(u);
  const lu = u - col;
  const lv = j / S - row;
  const h = hash3(col, row, seed);
  if (lu < 0.12 || lv < 0.12) return pick(r, base - 2);
  let idx = base + (h < 0.22 ? -1 : h > 0.84 ? 1 : 0);
  if (lu < 0.25) idx += 1;
  else if (lv < 0.25 && h > 0.3) idx += 1;
  if (lu > 0.88 || lv > 0.88) idx -= 1;
  const n = hash3(px, py, seed + 5);
  if (n < 0.07) idx -= 1;
  else if (n > 0.975) idx += 1;
  if (opts.cracks && h > 0.9) {
    const cr = Math.abs(lu - 0.25 - lv * 0.55);
    if (cr < 0.05 && lv > 0.25) idx = base - 2;
  }
  let c = pick(r, idx);
  if (opts.moss) {
    const m = fbm(i * 0.9, j * 0.9, seed + 31);
    if (m > 0.62 && hash3(px, py, seed + 9) < (m - 0.62) * 5) c = pick(P.moss, 2 + (n > 0.5 ? 1 : 0));
  }
  return c;
}

/** Wooden planks along the i axis (or j when `alongJ`). */
function planks(i: number, j: number, px: number, py: number, r: Ramp, base: number, seed: number, alongJ = false): C {
  const a = alongJ ? j : i;
  const b = alongJ ? i : j;
  const PW = 0.25;
  const row = Math.floor(b / PW);
  const lv = b / PW - row;
  if (lv < 0.25) return pick(r, base - 2);
  const len = 1.5 + hash3(row, 3, seed) * 0.75;
  const off = hash3(row, 0, seed) * len;
  const seg = Math.floor((a + off) / len);
  const lu = (a + off) / len - seg;
  const ends = lu * len;
  if (ends < 0.07) return pick(r, base - 2);
  let idx = base + (hash3(seg, row, seed + 1) < 0.3 ? -1 : hash3(seg, row, seed + 2) > 0.85 ? 1 : 0);
  if (lv < 0.5) idx += 1;
  const grain = vnoise(a * 9, row * 5.3 + lv * 2, seed + 4);
  if (grain > 0.72) idx -= 1;
  if (ends > 0.12 && ends < 0.2 && lv > 0.5 && lv < 0.75) return pick(P.iron, 1);
  if (hash3(px, py, seed + 8) < 0.04) idx -= 1;
  return pick(r, idx);
}

export function grass(i: number, j: number, px: number, py: number, seed: number): C {
  const n = fbm(i * 0.7, j * 0.7, seed);
  let idx = 2 + n * 2.4;
  if (vnoise(i * 3.1, j * 3.1, seed + 3) > 0.74) idx -= 1;
  const h = hash3(px, py, seed + 7);
  if (h < 0.1) idx += 1;
  else if (h > 0.92) idx -= 1;
  return pick(P.grass, idx);
}

export function dirt(i: number, j: number, px: number, py: number, seed: number): C {
  const n = fbm(i * 1.6, j * 1.6, seed + 40);
  let idx = 2.2 + n * 1.6;
  const h = hash3(px, py, seed + 41);
  if (h > 0.985) idx = 5;
  else if (h < 0.06) idx -= 1;
  return pick(P.dirt, idx);
}

export interface FloorCtx {
  kindAt: (i: number, j: number) => FloorKind;
  seed: number;
}

export function floorColor(kind: FloorKind, s: FaceSample, ctx: FloorCtx): C {
  const { i, j, px, py } = s;
  switch (kind) {
    case "stone":
      return flagstones(i, j, px, py, P.warmStone, 3, ctx.seed);
    case "wood":
      return planks(i, j, px, py, P.wood, 3, ctx.seed, true);
    case "hallwood":
      return planks(i, j, px, py, P.wood, 2, ctx.seed + 9, false);
    case "crypt":
      return flagstones(i, j, px, py, P.coldStone, 3, ctx.seed, { moss: true, cracks: true });
    case "grass":
      return grass(i, j, px, py, ctx.seed);
    case "dirt": {
      // Ragged edges where dirt meets grass.
      const ti = Math.floor(i);
      const tj = Math.floor(j);
      const fi = i - ti;
      const fj = j - tj;
      const nearGrass =
        (fi < 0.3 && ctx.kindAt(ti - 1, tj) === "grass") ||
        (fi > 0.7 && ctx.kindAt(ti + 1, tj) === "grass") ||
        (fj < 0.3 && ctx.kindAt(ti, tj - 1) === "grass") ||
        (fj > 0.7 && ctx.kindAt(ti, tj + 1) === "grass");
      if (nearGrass && vnoise(i * 6, j * 6, ctx.seed + 50) > 0.55) return grass(i, j, px, py, ctx.seed);
      return dirt(i, j, px, py, ctx.seed);
    }
    default:
      return 0;
  }
}

/* ---------------- Foundation slab ---------------- */

export function foundationColor(theme: Theme, s: FaceSample, depth: number): C {
  const u = s.face === 1 ? s.i : s.j;
  const zz = -s.z;
  const t = Math.min(1, Math.max(0, zz / depth));
  if (theme === "forest") {
    if (s.edge & EDGE.UNDER_TOP || zz < 1.5) return pick(P.grass, 3);
    if (zz < 3 && hash3(Math.floor(u * 16), 1, 3) < 0.6) return pick(P.grass, 2);
    const n = vnoise(u * 10, zz * 0.4, 7);
    let idx = 2.6 - t * 2 + (n - 0.5);
    if (s.face === 2) idx -= 0.7;
    if (hash3(Math.floor(u * 16), Math.floor(zz), 11) > 0.93) idx = 0;
    return pick(P.dirt, idx);
  }
  const r = theme === "crypt" ? P.coldStone : P.warmStone;
  const rowH = 5;
  const row = Math.floor(zz / rowH);
  const off = row & 1 ? 0.25 : 0;
  const bu = (u + off) / 0.5;
  let idx = (theme === "crypt" ? 2.4 : 2.2) - t * 1.8;
  if (s.face === 2) idx -= 0.8;
  if (zz % rowH < 1 || frac(bu) < 0.125) idx -= 1;
  else if (hash3(Math.floor(bu), row, 21) > 0.75) idx += 0.5;
  if (s.edge & EDGE.UNDER_TOP) idx += 1.4;
  if (s.edge & EDGE.CORNER) idx += 0.8;
  if (s.edge & EDGE.BOTTOM) idx = 0;
  return pick(r, idx);
}

/* ---------------- Walls ---------------- */

export type WallStyle = "tavern" | "hall" | "crypt" | "warroom";

/**
 * Colour of a wall face pixel. `u` runs along the wall in tiles, `z` is height in pixels.
 * `lo` is the face light offset (0 for the brighter face, −1 for the darker one).
 */
export function wallFaceColor(style: WallStyle, u: number, z: number, height: number, px: number, py: number, lo: number, edge: number): C {
  if (style === "crypt") {
    const rowH = 7;
    const row = Math.floor(z / rowH);
    const off = row & 1 ? 0.375 : 0;
    const bu = (u + off) / 0.75;
    const col = Math.floor(bu);
    const h = hash3(col, row, 77);
    let idx = 3 + lo + (h < 0.25 ? -1 : h > 0.85 ? 0.6 : 0);
    if (z % rowH < 1 || frac(bu) < 1 / 12) idx = 1 + lo;
    else if (z % rowH < 2) idx += 0.6;
    if (hash3(px, py, 78) < 0.05) idx -= 1;
    if (edge & EDGE.CORNER) idx += 1;
    if (edge & EDGE.UNDER_TOP) idx += 1;
    if (z < 6 && fbm(u * 3, z * 0.3, 79) > 0.55) return pick(P.moss, 1 + (hash3(px, py, 80) > 0.5 ? 1 : 0));
    return pick(P.coldStone, idx);
  }
  if (style === "warroom") {
    // A map room: a cold stone plinth, dark oak panelling, and a carved rail near the top.
    if (z < 8) {
      const row = Math.floor(z / 4);
      const bu = (u + (row & 1 ? 0.3 : 0)) / 0.6;
      let idx = 2.4 + lo + (hash3(Math.floor(bu), row, 91) < 0.3 ? -0.8 : 0);
      if (z % 4 < 1 || frac(bu) < 0.1) idx = 1 + lo;
      return pick(P.coldStone, idx);
    }
    const pl = frac(u * 1.5);
    let idx = 2 + lo;
    if (pl < 0.07) idx = 0.6 + lo;
    else if (pl < 0.14) idx += 1;
    else if (pl > 0.93) idx -= 0.6;
    if (z < 10) idx = 3 + lo;
    if (z > height - 14 && z < height - 10) idx = 3.4 + lo;
    if (z > height - 3) idx = 2.6 + lo;
    if (vnoise(u * 14, z * 0.15, 92) > 0.72) idx -= 0.5;
    if (hash3(px, py, 93) < 0.04) idx -= 1;
    if (edge & EDGE.CORNER) idx += 1;
    return pick(P.darkWood, idx);
  }
  if (style === "hall") {
    if (z < 18) {
      // Wood wainscot with vertical panels.
      const pu = u * 4;
      const pl = frac(pu);
      let idx = 2 + lo;
      if (pl < 0.12) idx = 0 + lo;
      else if (pl < 0.25) idx += 1;
      if (z > 15) idx = 3 + lo;
      if (z < 1.5) idx = 0;
      if (vnoise(u * 20, z * 0.2, 5) > 0.75) idx -= 0.5;
      return pick(P.wood, idx);
    }
    const rowH = 8;
    const zz = z - 18;
    const row = Math.floor(zz / rowH);
    const off = row & 1 ? 0.4 : 0;
    const bu = (u + off) / 0.8;
    const h = hash3(Math.floor(bu), row, 31);
    let idx = 3 + lo + (h < 0.3 ? -1 : h > 0.8 ? 0.6 : 0);
    if (zz % rowH < 1 || frac(bu) < 1 / 13) idx = 1.4 + lo;
    else if (zz % rowH < 2) idx += 0.7;
    if (hash3(px, py, 33) < 0.05) idx -= 1;
    if (edge & EDGE.CORNER) idx += 1;
    if (z > height - 5) idx = 2 + lo + (z > height - 2 ? 1 : 0);
    return pick(P.warmStone, idx);
  }
  // Tavern: stone base, plaster with timber frame above.
  const split = 24;
  if (z < split) {
    const rowH = 6;
    const row = Math.floor(z / rowH);
    const off = row & 1 ? 0.25 : 0;
    const bu = (u + off) / 0.5;
    const h = hash3(Math.floor(bu), row, 41);
    let idx = 2.6 + lo + (h < 0.3 ? -1 : h > 0.8 ? 0.7 : 0);
    if (z % rowH < 1 || frac(bu) < 0.125) idx = 0.8 + lo;
    else if (z % rowH < 2) idx += 0.7;
    if (hash3(px, py, 42) < 0.05) idx -= 1;
    if (edge & EDGE.CORNER) idx += 1;
    return pick(P.warmStone, idx);
  }
  // Timber beams.
  const beamU = frac(u / 2);
  const isPost = beamU < 0.11;
  const isSill = z < split + 4;
  const isTop = z > height - 6;
  // Diagonal braces in every other bay.
  const bay = Math.floor(u / 2);
  const bu = beamU * 2 * 16;
  const bz = z - split - 4;
  const braceH = height - split - 10;
  const isBrace = bay % 2 === 0 && bz > 0 && bz < braceH && Math.abs(bu - (bz / braceH) * 30) < 2.2;
  if (isPost || isSill || isTop || isBrace) {
    let idx = 2 + lo;
    if (isSill && z > split + 2.5) idx += 1;
    if (isTop && z > height - 1.5) idx += 1;
    if (isPost && beamU < 0.03) idx += 1;
    if (vnoise(u * 16, z * 0.25, 9) > 0.7) idx -= 1;
    return pick(P.darkWood, idx + 1);
  }
  let idx = 2.6 + lo;
  const n = fbm(u * 5, z * 0.12, 51);
  if (n > 0.66) idx -= 1;
  if (hash3(px, py, 52) < 0.04) idx -= 1;
  // Shadow under the top beam.
  if (z > height - 8) idx -= 1;
  return pick(P.plaster, idx);
}

/** The top cap of a wall. */
export function wallTopColor(style: WallStyle, i: number, j: number, px: number, py: number, edge: number): C {
  if (style === "crypt") {
    let idx = 1.6 + (vnoise(i * 4, j * 4, 61) - 0.5) * 1.4;
    if (hash3(px, py, 62) < 0.08) idx -= 1;
    if (edge & EDGE.TOP_FRONT) idx = 3.4;
    if (edge & EDGE.TOP_SIL) idx = 2.6;
    return pick(P.coldStone, idx);
  }
  if (style === "warroom") {
    let idx = 2.4;
    if (edge & EDGE.TOP_FRONT) idx = 3.6;
    if (hash3(px, py, 64) < 0.07) idx -= 1;
    return pick(P.darkWood, idx);
  }
  if (style === "hall") {
    let idx = 2.2;
    if (edge & EDGE.TOP_FRONT) idx = 4;
    if (hash3(px, py, 63) < 0.07) idx -= 1;
    return pick(P.warmStone, idx);
  }
  let idx = 2;
  if (edge & EDGE.TOP_FRONT) idx = 3.5;
  return pick(P.darkWood, idx);
}

export function themeWallStyle(theme: Theme): WallStyle {
  return theme === "crypt" ? "crypt" : theme === "hall" ? "hall" : theme === "warroom" ? "warroom" : "tavern";
}

export { mix };
