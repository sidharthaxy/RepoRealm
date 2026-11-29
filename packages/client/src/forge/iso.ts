import { A, type C } from "./color.ts";
import type { PixelBuffer } from "./pixel.ts";

/** 2:1 isometric projection. A floor tile is 32 × 16 art pixels. */
export const HW = 16;
export const HH = 8;

export function isoX(i: number, j: number): number {
  return (i - j) * HW;
}
export function isoY(i: number, j: number, z = 0): number {
  return (i + j) * HH - z;
}

/** Face ids: 0 = top, 1 = left (faces +j, south-west), 2 = right (faces +i, south-east). */
export type Face = 0 | 1 | 2;

/** Edge flags passed to shaders. */
export const EDGE = {
  /** Top face pixel with outside above it (silhouette). */
  TOP_SIL: 1,
  /** Top face pixel with a side face below it (front bevel). */
  TOP_FRONT: 2,
  /** Side face pixel at the vertical corner between left and right faces. */
  CORNER: 4,
  /** Side face pixel with outside below it. */
  BOTTOM: 8,
  /** Side face pixel at its outer vertical edge. */
  SIDE_OUTER: 16,
  /** Side face pixel directly under the top face. */
  UNDER_TOP: 32,
} as const;

export interface FaceSample {
  face: Face;
  /** World coordinates of the surface point. */
  i: number;
  j: number;
  z: number;
  /** Buffer pixel. */
  px: number;
  py: number;
  edge: number;
}

export type Shader = (s: FaceSample) => C;

export interface Box {
  i0: number;
  j0: number;
  i1: number;
  j1: number;
  z0: number;
  z1: number;
}

/**
 * Rasterise an axis-aligned box. (ox, oy) is where world (0, 0, 0) lands in the buffer.
 * `faces` is a bitmask: 1 = top, 2 = left, 4 = right.
 */
export function drawBox(buf: PixelBuffer, ox: number, oy: number, box: Box, shader: Shader, faces = 7): void {
  const xMin = Math.floor(ox + isoX(box.i0, box.j1));
  const xMax = Math.ceil(ox + isoX(box.i1, box.j0));
  const yMin = Math.floor(oy + isoY(box.i0, box.j0, box.z1));
  const yMax = Math.ceil(oy + isoY(box.i1, box.j1, box.z0));
  const bw = xMax - xMin + 2;
  const bh = yMax - yMin + 2;
  if (bw <= 0 || bh <= 0) return;
  const fid = new Int8Array(bw * bh).fill(-1);
  const wi = new Float32Array(bw * bh);
  const wj = new Float32Array(bw * bh);
  const wz = new Float32Array(bw * bh);
  const eps = 1e-6;

  for (let py = yMin; py <= yMax; py++) {
    for (let px = xMin; px <= xMax; px++) {
      const sx = px + 0.5 - ox;
      const sy = py + 0.5 - oy;
      const k = (py - yMin) * bw + (px - xMin);
      if (faces & 1) {
        const a = (sy + box.z1) / HH;
        const b = sx / HW;
        const ti = (a + b) / 2;
        const tj = (a - b) / 2;
        if (ti >= box.i0 - eps && ti < box.i1 && tj >= box.j0 - eps && tj < box.j1) {
          fid[k] = 0;
          wi[k] = ti;
          wj[k] = tj;
          wz[k] = box.z1;
          continue;
        }
      }
      if (faces & 2) {
        const ti = sx / HW + box.j1;
        const tz = (ti + box.j1) * HH - sy;
        if (ti >= box.i0 - eps && ti < box.i1 && tz >= box.z0 && tz < box.z1 + eps) {
          fid[k] = 1;
          wi[k] = ti;
          wj[k] = box.j1;
          wz[k] = tz;
          continue;
        }
      }
      if (faces & 4) {
        const tj = box.i1 - sx / HW;
        const tz = (box.i1 + tj) * HH - sy;
        if (tj >= box.j0 - eps && tj < box.j1 && tz >= box.z0 && tz < box.z1 + eps) {
          fid[k] = 2;
          wi[k] = box.i1;
          wj[k] = tj;
          wz[k] = tz;
        }
      }
    }
  }

  const at = (x: number, y: number) => {
    const xx = x - xMin;
    const yy = y - yMin;
    if (xx < 0 || yy < 0 || xx >= bw || yy >= bh) return -1;
    return fid[yy * bw + xx]!;
  };

  for (let py = yMin; py <= yMax; py++) {
    for (let px = xMin; px <= xMax; px++) {
      const k = (py - yMin) * bw + (px - xMin);
      const f = fid[k]!;
      if (f < 0) continue;
      let edge = 0;
      const above = at(px, py - 1);
      const below = at(px, py + 1);
      if (f === 0) {
        if (above < 0) edge |= EDGE.TOP_SIL;
        if (below > 0) edge |= EDGE.TOP_FRONT;
      } else {
        if (below < 0) edge |= EDGE.BOTTOM;
        if (above === 0) edge |= EDGE.UNDER_TOP;
        if (f === 1 && at(px + 1, py) === 2) edge |= EDGE.CORNER;
        if (f === 2 && at(px - 1, py) === 1) edge |= EDGE.CORNER;
        if (f === 1 && at(px - 1, py) < 0) edge |= EDGE.SIDE_OUTER;
        if (f === 2 && at(px + 1, py) < 0) edge |= EDGE.SIDE_OUTER;
      }
      const c = shader({ face: f as Face, i: wi[k]!, j: wj[k]!, z: wz[k]!, px, py, edge });
      if (A(c) > 0) buf.set(px, py, c);
    }
  }
}

export interface CylSample {
  /** 0 = top, 1 = side. */
  face: 0 | 1;
  /** Horizontal position across the cylinder, −1 (left) to 1 (right). */
  u: number;
  /** Height in art pixels from the cylinder base. */
  z: number;
  /** For the top: normalised position inside the ellipse. */
  tx: number;
  ty: number;
  edge: number;
  px: number;
  py: number;
}

/**
 * Rasterise a vertical cylinder of world radius r centred on (ci, cj), from height z0
 * to z1. The top ellipse is face 0 (tx, ty in −1..1); the front surface is face 1.
 */
export function drawCylinder(
  buf: PixelBuffer,
  ox: number,
  oy: number,
  ci: number,
  cj: number,
  r: number,
  z0: number,
  z1: number,
  shader: (s: CylSample) => C,
): void {
  const cx = ox + isoX(ci, cj);
  const cy = oy + isoY(ci, cj, 0);
  const rx = r * HW * Math.SQRT2;
  const ry = r * HH * Math.SQRT2;
  const xMin = Math.floor(cx - rx);
  const xMax = Math.ceil(cx + rx);
  const yMin = Math.floor(cy - z1 - ry);
  const yMax = Math.ceil(cy - z0 + ry);
  for (let py = yMin; py <= yMax; py++) {
    for (let px = xMin; px <= xMax; px++) {
      const sx = px + 0.5 - cx;
      const u = sx / rx;
      if (u <= -1 || u >= 1) continue;
      const sy = py + 0.5 - cy;
      const half = ry * Math.sqrt(1 - u * u);
      const ty = (sy + z1) / ry;
      if (u * u + ty * ty <= 1) {
        const rim = u * u + ty * ty > 0.7 ? 1 : 0;
        shaderWrite(buf, px, py, shader({ face: 0, u, z: z1 - z0, tx: u, ty, edge: rim, px, py }));
        continue;
      }
      if (sy > -z1 + half && sy <= -z0 + half) {
        const z = half - sy - z0;
        const edge = sy > -z0 + half - 1 ? EDGE.BOTTOM : 0;
        shaderWrite(buf, px, py, shader({ face: 1, u, z, tx: 0, ty: 0, edge, px, py }));
      }
    }
  }
}

function shaderWrite(buf: PixelBuffer, x: number, y: number, c: C): void {
  if (A(c) > 0) buf.set(x, y, c);
}
