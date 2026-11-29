import type { Facing } from "@reporealm/shared";
import { pick, type C, type Ramp } from "../color.ts";
import { drawBox, drawCylinder, EDGE, HH, HW, isoX, isoY, type FaceSample } from "../iso.ts";
import { hash3, vnoise } from "../noise.ts";
import { P } from "../palette.ts";
import { PixelBuffer } from "../pixel.ts";
import { canvas, finish, solid, type Art, FACE_LIGHT } from "./common.ts";

const frac = (v: number) => v - Math.floor(v);

const SPOOKY: Ramp = [P.leaf[0]!, P.teal[0]!, P.teal[1]!, P.leaf[2]!, P.teal[2]!, P.leaf[4]!, P.teal[3]!];

/** Draw a leafy blob with clumped texture and top-left light. */
function leafBlob(buf: PixelBuffer, cx: number, cy: number, r: number, ramp: Ramp, bias: number, seed: number, gcx: number, gcy: number, gr: number): void {
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
    for (let x = Math.floor(cx - r * 1.08); x <= Math.ceil(cx + r * 1.08); x++) {
      const dx = (x + 0.5 - cx) / (r * 1.08);
      const dy = (y + 0.5 - cy) / r;
      const d = dx * dx + dy * dy;
      // Ragged edge.
      const edgeN = hash3(Math.floor(x / 2), Math.floor(y / 2), seed);
      if (d > 1 - (edgeN > 0.6 ? 0 : 0.12)) continue;
      const local = -(dx + dy) * 0.7;
      const global = -((x - gcx) / gr + (y - gcy) / gr) * 0.9;
      const clump = hash3(Math.floor((x + (y % 2)) / 3), Math.floor(y / 3), seed + 1);
      let idx = 2.6 + bias + local * 0.9 + global * 0.8 + (clump - 0.5) * 1.1;
      const cxm = (x % 3) + (y % 3);
      if (cxm === 0 && clump > 0.55) idx += 1;
      if (d > 0.8) idx -= 0.7;
      buf.set(x, y, pick(ramp, idx));
    }
}

export function tree(variant: number): Art {
  const b = canvas(1.9, 1.9, 82, 2);
  const ramp = variant === 2 ? P.autumn : variant === 3 ? SPOOKY : P.leaf;
  const [tx, ty] = [b.ox + isoX(0.5, 0.5), b.oy + isoY(0.5, 0.5)];
  // Trunk and roots.
  drawCylinder(b.buf, b.ox, b.oy, 0.5, 0.5, 0.13, 0, 24, (s) => {
    if (s.face === 0) return pick(P.wood, 2);
    let idx = 2.2 - s.u * 1.2;
    if (vnoise(s.u * 4, s.z * 0.5, 3) > 0.65) idx -= 0.8;
    return pick(P.wood, idx);
  });
  b.buf.rect(tx - 6, ty - 1, 3, 1, pick(P.wood, 1));
  b.buf.rect(tx + 4, ty - 1, 3, 1, pick(P.wood, 1));
  const seed = 31 + variant * 7;
  const cy = ty - 46;
  const blobs: [number, number, number, number][] = [
    [0, -6, 14, -0.6],
    [-12, 2, 11, -0.8],
    [12, 2, 11, -1],
    [-7, -14, 11, 0],
    [8, -13, 11, -0.2],
    [0, 8, 12, -0.4],
    [-14, -6, 9, -0.2],
    [14, -5, 9, -0.6],
    [-6, 4, 11, 0.2],
    [6, -2, 11, 0.1],
    [0, -18, 9, 0.5],
  ];
  for (const [x, y, r, bias] of blobs) leafBlob(b.buf, tx + x, cy + y, r, ramp, bias, seed, tx - 4, cy - 10, 22);
  if (variant !== 3) {
    for (let k = 0; k < 6; k++) {
      const fx = tx + Math.floor(hash3(k, 1, seed) * 30) - 15;
      const fy = cy + Math.floor(hash3(k, 2, seed) * 22) - 12;
      if (b.buf.opaque(fx, fy)) b.buf.set(fx, fy, variant === 2 ? pick(P.gold, 4) : pick(P.crimson, 3));
    }
  }
  return finish(b);
}

export function pine(variant: number): Art {
  const b = canvas(1.6, 1.6, 84, 2);
  const [tx, ty] = [b.ox + isoX(0.5, 0.5), b.oy + isoY(0.5, 0.5)];
  drawCylinder(b.buf, b.ox, b.oy, 0.5, 0.5, 0.09, 0, 14, (s) => pick(P.wood, s.face === 0 ? 2 : 2 - s.u));
  const ramp: Ramp = variant % 2 === 0 ? [P.teal[0]!, P.leaf[1]!, P.leaf[2]!, P.leaf[3]!, P.teal[2]!, P.leaf[4]!] : SPOOKY;
  const tiers: [number, number, number][] = [
    [ty - 10, 34, 22],
    [ty - 26, 28, 20],
    [ty - 40, 22, 18],
    [ty - 53, 15, 16],
  ];
  tiers.forEach(([bottom, width, height], k) => {
    for (let y = bottom - height; y <= bottom; y++) {
      const t = (y - (bottom - height)) / height;
      const zig = (Math.floor((tx * 3 + y) / 2) % 2) * 1.5;
      const half = (width / 2) * t + (y > bottom - 3 ? zig : 0);
      for (let x = Math.floor(tx - half); x <= Math.ceil(tx + half); x++) {
        const dx = (x + 0.5 - tx) / Math.max(1, half);
        const jag = y === bottom && hash3(x, k, 5) > 0.5;
        if (jag) continue;
        let idx = 3 - dx * 1.3 - t * 0.6 + k * 0.2;
        if (hash3(x, y, 9 + k) > 0.86) idx += 0.8;
        if (Math.floor((x - tx + y * 0.7) / 3) % 3 === 0 && t > 0.3) idx -= 0.6;
        b.buf.set(x, y, pick(ramp, idx));
      }
    }
  });
  return finish(b);
}

export function deadTree(variant: number): Art {
  const b = canvas(1.8, 1.8, 76, 2);
  const [tx, ty] = [b.ox + isoX(0.5, 0.5), b.oy + isoY(0.5, 0.5)];
  const bark: Ramp = [P.iron[0]!, P.dirt[1]!, P.dirt[2]!, P.iron[3]!, P.bone[1]!];
  drawCylinder(b.buf, b.ox, b.oy, 0.5, 0.5, 0.14, 0, 30, (s) => pick(bark, s.face === 0 ? 1 : 2.4 - s.u * 1.3 + (vnoise(s.u * 3, s.z * 0.3, 2) > 0.7 ? -1 : 0)));
  const branch = (x: number, y: number, ang: number, len: number, thick: number, depth: number) => {
    const ex = x + Math.cos(ang) * len;
    const ey = y + Math.sin(ang) * len;
    for (let t = 0; t <= 1; t += 1 / Math.max(2, len)) {
      const px = x + (ex - x) * t;
      const py = y + (ey - y) * t;
      for (let k = 0; k < thick; k++) b.buf.set(px + k, py, pick(bark, 2.6 - k * 0.8));
    }
    if (depth > 0) {
      const s = 31 + depth * 7 + variant;
      branch(ex, ey, ang - 0.5 - hash3(depth, 1, s) * 0.3, len * 0.66, Math.max(1, thick - 1), depth - 1);
      branch(ex, ey, ang + 0.45 + hash3(depth, 2, s) * 0.3, len * 0.62, Math.max(1, thick - 1), depth - 1);
    }
  };
  branch(tx - 1, ty - 28, -Math.PI / 2 - 0.15, 14, 3, 3);
  branch(tx, ty - 20, -Math.PI / 2 + 0.9, 9, 2, 2);
  branch(tx - 1, ty - 16, -Math.PI / 2 - 1.0, 8, 2, 2);
  return finish(b);
}

export function bush(variant: number): Art {
  const b = canvas(1.2, 1.2, 22, 2);
  const [tx, ty] = [b.ox + isoX(0.5, 0.5), b.oy + isoY(0.5, 0.5)];
  const ramp = variant === 2 ? SPOOKY : P.leaf;
  leafBlob(b.buf, tx - 5, ty - 6, 7, ramp, -0.4, 61 + variant, tx - 3, ty - 10, 10);
  leafBlob(b.buf, tx + 5, ty - 6, 7, ramp, -0.6, 62 + variant, tx - 3, ty - 10, 10);
  leafBlob(b.buf, tx, ty - 11, 7, ramp, 0.2, 63 + variant, tx - 3, ty - 10, 10);
  if (variant === 1)
    for (let k = 0; k < 5; k++) b.buf.set(tx - 6 + Math.floor(hash3(k, 3, 8) * 12), ty - 13 + Math.floor(hash3(k, 4, 8) * 9), pick(P.crimson, 4));
  return finish(b);
}

export function rock(variant: number): Art {
  const b = canvas(1, 1, 18);
  const [tx, ty] = [b.ox + isoX(0.5, 0.5), b.oy + isoY(0.5, 0.5)];
  const w = 18 + variant * 3;
  const h = 10 + variant * 2;
  for (let y = ty - h; y <= ty + 2; y++)
    for (let x = tx - w / 2; x <= tx + w / 2; x++) {
      const dx = (x + 0.5 - tx) / (w / 2);
      const dy = (y + 0.5 - (ty - h / 2 + 1)) / (h / 2 + 2);
      if (dx * dx + dy * dy * (dy > 0 ? 2.2 : 1) > 1) continue;
      let idx = 3 - dx * 0.8 - dy * 1.2;
      const facet = Math.floor((x - tx) / 5 + (y - ty) / 4);
      idx += (hash3(facet, variant, 4) - 0.5) * 0.8;
      let c: C = pick(P.coldStone, idx + 0.6);
      if (dy < -0.4 && hash3(Math.floor(x), Math.floor(y), 5) > 0.45) c = pick(P.moss, 2.4 - dy);
      b.buf.set(x, y, c);
    }
  return finish(b);
}

export function mushroom(variant: number): Art {
  const b = canvas(1, 1, 18);
  const [tx, ty] = [b.ox + isoX(0.5, 0.5), b.oy + isoY(0.5, 0.5)];
  const caps: Ramp = variant === 2 ? P.soulfire : variant === 1 ? P.violet : P.crimson;
  const shrooms: [number, number, number][] = [
    [-4, 0, 1],
    [3, 1, 0.7],
    [0, 3, 0.55],
  ];
  for (const [dx, dy, s] of shrooms) {
    const x = tx + dx;
    const y = ty + dy;
    const sh = Math.round(6 * s) + 2;
    b.buf.rect(x - 1, y - sh, 2, sh, pick(P.paper, 4));
    b.buf.set(x, y - sh, pick(P.paper, 2));
    const cw = Math.round(10 * s) + 2;
    const ch = Math.round(5 * s) + 2;
    b.buf.ellipse(x - cw / 2, y - sh - ch + 1, cw, ch, pick(caps, 2.4));
    b.buf.ellipse(x - cw / 2 + 1, y - sh - ch + 1, cw - 3, ch - 2, pick(caps, 3.4));
    if (variant === 0) {
      b.buf.set(x - 2, y - sh - ch + 2, pick(P.paper, 4));
      b.buf.set(x + 1, y - sh - ch + 3, pick(P.paper, 4));
    }
  }
  return finish(b);
}

/**
 * One pumpkin standing at (cx, bottom). `carved` adds a jack-o'-lantern face that glows
 * when `lit` and reads as dark hollows when not.
 */
function drawPumpkin(buf: PixelBuffer, cx: number, bottom: number, scale: number, carved: boolean, lit: boolean): void {
  const w = Math.max(6, Math.round(14 * scale));
  const h = Math.max(5, Math.round(10 * scale));
  const x0 = cx - w / 2;
  const y0 = bottom - h + 1;
  for (let y = Math.floor(y0); y < y0 + h; y++)
    for (let x = Math.floor(x0); x < x0 + w; x++) {
      const dx = (x + 0.5 - cx) / (w / 2);
      const dy = (y + 0.5 - (y0 + h / 2)) / (h / 2);
      if (dx * dx + dy * dy > 1) continue;
      const rib = Math.abs(Math.sin(dx * Math.PI * 1.5)) < 0.18;
      const idx = 3 - dx * 0.9 - dy * 0.6 + (rib ? -1 : 0);
      buf.set(x, y, pick(P.pumpkin, idx));
    }
  // Curly stem.
  buf.rect(Math.round(cx) - 1, Math.round(y0) - 2, 2, 3, pick(P.leaf, 2));
  buf.set(Math.round(cx) + 1, Math.round(y0) - 2, pick(P.leaf, 4));
  buf.set(Math.round(cx) + 2, Math.round(y0) - 3, pick(P.leaf, 3));
  if (!carved) return;
  const face = lit ? pick(P.fire, 4) : pick(P.pumpkin, 0);
  const inner = lit ? pick(P.fire, 5) : P.ink;
  const fy = y0 + h / 2;
  const s = scale;
  const ex = 3.2 * s;
  // Triangle eyes.
  for (const side of [-1, 1]) {
    const c = cx + side * ex;
    buf.poly(
      [
        [c - 1.8 * s, fy - 0.6 * s],
        [c + 1.8 * s, fy - 0.6 * s],
        [c, fy - 3.4 * s],
      ],
      face,
    );
  }
  // Jagged grin with two teeth.
  const mw = Math.round(9 * s);
  const mx = Math.round(cx - mw / 2);
  const my = Math.round(fy + 1 * s);
  buf.rect(mx, my, mw, Math.max(2, Math.round(2 * s)), face);
  buf.set(mx - 1, my - 1, face);
  buf.set(mx + mw, my - 1, face);
  buf.set(mx + Math.round(mw * 0.3), my, pick(P.pumpkin, 2));
  buf.set(mx + Math.round(mw * 0.7), my + Math.max(1, Math.round(2 * s)) - 1, pick(P.pumpkin, 2));
  if (lit) buf.set(Math.round(cx - ex), Math.round(fy - 1.4 * s), inner);
}

export function pumpkin(variant: number, lit = true, baseZ = 0): Art {
  const b = canvas(1, 1, 22 + baseZ);
  const [tx, ty0] = [b.ox + isoX(0.5, 0.5), b.oy + isoY(0.5, 0.5)];
  const ty = ty0 - baseZ;
  switch (variant) {
    case 3:
      drawPumpkin(b.buf, tx, ty, baseZ > 0 ? 0.75 : 0.95, true, lit);
      break;
    case 4:
      drawPumpkin(b.buf, tx, ty, 1.35, true, lit);
      break;
    case 5:
      drawPumpkin(b.buf, tx + 5, ty - 1, 0.95, false, lit);
      drawPumpkin(b.buf, tx - 5, ty, 0.8, false, lit);
      drawPumpkin(b.buf, tx + 1, ty - 7, 0.85, true, lit);
      drawPumpkin(b.buf, tx + 1, ty + 2, 1.05, false, lit);
      break;
    default:
      drawPumpkin(b.buf, tx, ty, 0.7 + (variant % 3) * 0.18, false, lit);
  }
  return finish(b);
}

/** A witch's broom leaning against a wall (or a hut). */
export function broom(): Art {
  const b = canvas(1, 1, 44);
  const [bx, by] = [b.ox + isoX(0.55, 0.65), b.oy + isoY(0.55, 0.65)];
  // Handle leaning back toward the wall.
  const tx = bx + 7;
  const ty = by - 38;
  b.buf.line(bx, by - 8, tx, ty, pick(P.wood, 2));
  b.buf.line(bx + 1, by - 8, tx + 1, ty, pick(P.wood, 4));
  // Bristles: a fan of straw, bound with twine.
  for (let k = -4; k <= 4; k++) b.buf.line(bx + 0.5, by - 8, bx + k * 1.1, by, pick(P.thatch, 3 + (k % 2 === 0 ? 1 : 0) - Math.abs(k) * 0.15));
  b.buf.hline(bx - 2, bx + 3, by - 7, pick(P.crimson, 3));
  b.buf.hline(bx - 2, bx + 3, by - 6, pick(P.crimson, 1));
  return finish(b);
}

export function fence(facing: Facing, variant: number): Art {
  const b = canvas(1.2, 1.2, 20);
  const alongI = facing === "+j";
  const post = (u: number) =>
    drawBox(b.buf, b.ox, b.oy, alongI ? { i0: u, j0: 0.44, i1: u + 0.12, j1: 0.56, z0: 0, z1: 15 } : { i0: 0.44, j0: u, i1: 0.56, j1: u + 0.12, z0: 0, z1: 15 }, solid(P.wood, 2.6));
  post(0.02);
  if (variant !== 1) {
    for (const z of [5, 10])
      drawBox(b.buf, b.ox, b.oy, alongI ? { i0: 0.05, j0: 0.47, i1: 1.0, j1: 0.53, z0: z, z1: z + 2 } : { i0: 0.47, j0: 0.05, i1: 0.53, j1: 1.0, z0: z, z1: z + 2 }, solid(P.wood, 3));
  }
  return finish(b);
}

export function hut(variant: number, lit = true): Art {
  const b = canvas(3.6, 3.6, 66, 3);
  const plasterRamp = variant === 1 ? P.plaster : P.plaster;
  const walls = (s: FaceSample) => {
    if (s.face === 0) return pick(P.darkWood, 2);
    const u = s.face === 1 ? s.i : s.j;
    const lo = FACE_LIGHT[s.face];
    if (s.z < 5) return pick(P.warmStone, 2.6 + lo + (Math.floor(s.z) % 3 === 0 ? -1 : 0));
    const post = frac(u / 1.3) < 0.1 || s.edge & EDGE.CORNER;
    const beam = s.z < 7 || s.z > 23 || Math.abs(s.z - 15) < 1;
    if (post || beam) return pick(P.darkWood, 2.4 + lo);
    // Door on the left face, window on the right face.
    if (s.face === 1 && Math.abs(s.i - 1.5) < 0.42 && s.z < 19) {
      if (Math.abs(s.i - 1.5) > 0.36 || s.z > 18) return pick(P.darkWood, 1);
      return pick(P.wood, 2.6 + (frac(s.i * 8) < 0.2 ? -1 : 0));
    }
    if (s.face === 2 && Math.abs(s.j - 1.5) < 0.34 && s.z > 9 && s.z < 19) {
      if (Math.abs(s.j - 1.5) > 0.28 || s.z < 10 || s.z > 18) return pick(P.darkWood, 1.6);
      if (Math.abs(s.j - 1.5) < 0.04 || Math.abs(s.z - 14) < 0.6) return pick(P.darkWood, 2);
      if (!lit) return pick(P.glass, 2 + (s.z > 14 ? 0.8 : 0) + (s.j < 1.4 && s.z > 15 ? 1 : 0));
      return pick(P.fire, 3.6 + (s.z > 14 ? 0.6 : 0));
    }
    let idx = 2.8 + lo + (vnoise(u * 6, s.z * 0.2, 4) > 0.7 ? -0.7 : 0);
    if (s.z > 21) idx -= 0.8;
    return pick(plasterRamp, idx);
  };
  drawBox(b.buf, b.ox, b.oy, { i0: 0.25, j0: 0.25, i1: 2.75, j1: 2.75, z0: 0, z1: 26 }, walls, 6);
  // Hip roof.
  const o = 0.42;
  const zE = 24;
  const zR = 52;
  const p = (i: number, j: number, z: number): [number, number] => [b.ox + isoX(i, j), b.oy + isoY(i, j, z)];
  const e0 = p(-o + 0.25, -o + 0.25, zE);
  const e1 = p(2.75 + o, -o + 0.25, zE);
  const e2 = p(2.75 + o, 2.75 + o, zE);
  const e3 = p(-o + 0.25, 2.75 + o, zE);
  const r0 = p(1.05, 1.5, zR);
  const r1 = p(1.95, 1.5, zR);
  const roofRamp = variant === 2 ? P.dirt : P.thatch;
  const shade = (pts: [number, number][], base: number, eaveA: [number, number], eaveB: [number, number]) => {
    const tmp = new PixelBuffer(b.buf.w, b.buf.h);
    tmp.poly(pts, 0xffffffff);
    for (let y = 0; y < tmp.h; y++)
      for (let x = 0; x < tmp.w; x++) {
        if (!tmp.get(x, y)) continue;
        const t = (x - eaveA[0]) / (eaveB[0] - eaveA[0] || 1);
        const eaveY = eaveA[1] + (eaveB[1] - eaveA[1]) * t;
        const dist = eaveY - y;
        const row = Math.floor(dist / 3);
        let idx = base + (row % 2 === 0 ? 0.4 : 0) + (dist < 2 ? -1.2 : 0);
        if (hash3(x, row, 7 + variant) > 0.82) idx -= 0.8;
        if (hash3(Math.floor(x / 2), row, 9) > 0.9) idx += 0.8;
        b.buf.set(x, y, pick(roofRamp, idx));
      }
  };
  shade([e0, e1, r1, r0], 2, e0, e1);
  shade([e0, r0, e3], 2.2, e0, e3);
  shade([e1, e2, r1], 2.2, e1, e2);
  shade([e3, e2, r1, r0], 3.6, e3, e2);
  shade([e1, e2, r1], 2.4, e1, e2);
  // Ridge highlight.
  b.buf.line(r0[0], r0[1], r1[0], r1[1], pick(roofRamp, 5));
  // Little chimney.
  drawBox(b.buf, b.ox, b.oy, { i0: 1.9, j0: 0.9, i1: 2.25, j1: 1.25, z0: 40, z1: 58 }, solid(P.warmStone, 2.6));
  return finish(b);
}

export function lantern(lit = true): Art {
  const b = canvas(1, 1, 40);
  drawBox(b.buf, b.ox, b.oy, { i0: 0.44, j0: 0.44, i1: 0.56, j1: 0.56, z0: 0, z1: 32 }, solid(P.wood, 2.2));
  drawBox(b.buf, b.ox, b.oy, { i0: 0.47, j0: 0.47, i1: 0.95, j1: 0.53, z0: 30, z1: 32 }, solid(P.wood, 2.6));
  drawBox(b.buf, b.ox, b.oy, { i0: 0.78, j0: 0.42, i1: 0.94, j1: 0.58, z0: 20, z1: 28 }, (s) => {
    if (s.face === 0) return pick(P.iron, 3);
    const u = s.face === 1 ? s.i : s.j;
    if (s.z < 21 || s.z > 26.5 || s.edge & EDGE.CORNER) return pick(P.iron, 2.6);
    void u;
    if (!lit) return pick(P.glass, 2.4 + (s.face === 1 ? 0.8 : 0));
    return pick(P.fire, 3.8 + (s.face === 1 ? 0.6 : 0));
  });
  return finish(b);
}

export function log(facing: Facing): Art {
  const b = canvas(1.1, 1.1, 12);
  const alongI = facing === "+j";
  const box = alongI ? { i0: 0.05, j0: 0.32, i1: 0.95, j1: 0.68, z0: 0, z1: 6 } : { i0: 0.32, j0: 0.05, i1: 0.68, j1: 0.95, z0: 0, z1: 6 };
  drawBox(b.buf, b.ox, b.oy, box, (s) => {
    const endFace = alongI ? s.face === 2 : s.face === 1;
    if (endFace) {
      const u = alongI ? s.j : s.i;
      const d = Math.hypot((u - 0.5) * 2.8, (s.z - 3) / 3);
      return pick(d > 0.8 ? P.wood : P.thatch, d > 0.8 ? 1.6 : 3 - d * 1.5);
    }
    let idx = 2.4 + FACE_LIGHT[s.face];
    if (vnoise(s.i * 12 + s.j * 12, s.z * 0.6, 3) > 0.66) idx -= 0.8;
    return pick(P.wood, idx);
  });
  return finish(b);
}

export function campfire(withPot: boolean): Art {
  const b = canvas(1, 1, 40);
  const [tx, ty] = [b.ox + isoX(0.5, 0.5), b.oy + isoY(0.5, 0.5)];
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2;
    const si = 0.5 + Math.cos(a) * 0.36;
    const sj = 0.5 + Math.sin(a) * 0.36;
    drawBox(b.buf, b.ox, b.oy, { i0: si - 0.07, j0: sj - 0.07, i1: si + 0.07, j1: sj + 0.07, z0: 0, z1: 3 + (k % 2) }, solid(P.coldStone, 3.4));
  }
  b.buf.line(tx - 6, ty - 1, tx + 5, ty - 4, pick(P.wood, 2));
  b.buf.line(tx - 6, ty - 2, tx + 5, ty - 5, pick(P.wood, 3));
  b.buf.line(tx - 5, ty - 4, tx + 6, ty - 1, pick(P.darkWood, 2));
  b.buf.line(tx - 5, ty - 5, tx + 6, ty - 2, pick(P.darkWood, 3));
  for (let k = 0; k < 7; k++) b.buf.set(tx - 4 + Math.floor(hash3(k, 1, 2) * 8), ty - 3 + Math.floor(hash3(k, 2, 2) * 3), pick(P.fire, 2 + (k % 2)));
  if (withPot) {
    const top: [number, number] = [tx, ty - 34];
    b.buf.line(tx - 11, ty + 1, top[0], top[1], pick(P.wood, 2));
    b.buf.line(tx + 11, ty + 1, top[0], top[1], pick(P.wood, 2));
    b.buf.line(tx + 2, ty + 5, top[0], top[1], pick(P.wood, 3));
    b.buf.vline(tx, top[1], ty - 20, pick(P.iron, 2));
    b.buf.ellipse(tx - 5, ty - 21, 10, 8, pick(P.iron, 1));
    b.buf.ellipse(tx - 4, ty - 21, 7, 5, pick(P.iron, 2));
    b.buf.rect(tx - 4, ty - 21, 8, 1, pick(P.iron, 4));
  }
  return finish(b);
}
