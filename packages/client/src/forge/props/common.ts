import { pick, type C, type Ramp } from "../color.ts";
import { EDGE, HH, HW, isoX, isoY, type FaceSample, type Shader } from "../iso.ts";
import { hash3 } from "../noise.ts";
import { P } from "../palette.ts";
import { PixelBuffer } from "../pixel.ts";

/** A generated sprite: the buffer and where world point (prop.i, prop.j, 0) falls in it. */
export interface Art {
  buf: PixelBuffer;
  ax: number;
  ay: number;
}

/** A buffer big enough for a footprint of w × d tiles and `h` pixels of height. */
export function canvas(w: number, d: number, h: number, m = 3): { buf: PixelBuffer; ox: number; oy: number } {
  const bw = Math.ceil((w + d) * HW) + m * 2;
  const bh = Math.ceil((w + d) * HH) + h + m * 2;
  return { buf: new PixelBuffer(bw, bh), ox: d * HW + m, oy: h + m };
}

export const FACE_LIGHT = [1, 0, -1] as const;

/** A plain shaded material for boxes: top light, left mid, right dark, with bevels. */
export function solid(r: Ramp, base: number, tex?: (s: FaceSample) => number): Shader {
  return (s) => {
    let idx = base + FACE_LIGHT[s.face];
    if (s.edge & EDGE.TOP_FRONT) idx += 0.8;
    if (s.edge & EDGE.CORNER) idx += 0.6;
    if (s.edge & EDGE.BOTTOM) idx -= 1;
    if (tex) idx += tex(s);
    return pick(r, idx);
  };
}

/** Finish a sprite: ink outline around the silhouette. */
export function finish(b: { buf: PixelBuffer; ox: number; oy: number }, outline = true): Art {
  if (outline) b.buf.outline(P.ink);
  return { buf: b.buf, ax: b.ox, ay: b.oy };
}

/** Screen position of a world point inside a prop canvas. */
export function at(b: { ox: number; oy: number }, i: number, j: number, z = 0): [number, number] {
  return [b.ox + isoX(i, j), b.oy + isoY(i, j, z)];
}

/** Grain noise helper used by wooden props. */
export function grain(s: FaceSample, seed = 0): number {
  return hash3(s.px, s.py, seed) < 0.06 ? -0.7 : 0;
}

/** Rasterise a flat quad on a vertical plane of constant j (faces +j) or constant i (faces +i). */
export function planeQuad(
  buf: PixelBuffer,
  ox: number,
  oy: number,
  plane: { axis: "i" | "j"; at: number; u0: number; u1: number; z0: number; z1: number },
  fn: (lx: number, lz: number, w: number, h: number) => C,
): void {
  const w = (plane.u1 - plane.u0) * HW;
  const h = plane.z1 - plane.z0;
  const corners: [number, number][] = [];
  for (const u of [plane.u0, plane.u1])
    for (const z of [plane.z0, plane.z1]) {
      const wi = plane.axis === "j" ? u : plane.at;
      const wj = plane.axis === "j" ? plane.at : u;
      corners.push([isoX(wi, wj), isoY(wi, wj, z)]);
    }
  const x0 = Math.floor(ox + Math.min(...corners.map((c) => c[0])));
  const x1 = Math.ceil(ox + Math.max(...corners.map((c) => c[0])));
  const y0 = Math.floor(oy + Math.min(...corners.map((c) => c[1])));
  const y1 = Math.ceil(oy + Math.max(...corners.map((c) => c[1])));
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const sx = px + 0.5 - ox;
      const sy = py + 0.5 - oy;
      let u: number;
      let z: number;
      if (plane.axis === "j") {
        u = sx / HW + plane.at;
        z = (u + plane.at) * HH - sy;
      } else {
        // Along +j the screen moves left, so u increases as x decreases.
        u = plane.at - sx / HW;
        z = (plane.at + u) * HH - sy;
      }
      if (u < plane.u0 || u >= plane.u1 || z < plane.z0 || z >= plane.z1) continue;
      // For i-planes, local x runs from the far end (u1) toward the near end so art reads left → right.
      const lx = plane.axis === "j" ? (u - plane.u0) * HW : (plane.u1 - u) * HW;
      const c = fn(lx, z - plane.z0, w, h);
      if (c) buf.set(px, py, c);
    }
  }
}
