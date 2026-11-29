import type { Facing } from "@reporealm/shared";
import { pick, type Ramp } from "../color.ts";
import { drawBox, drawCylinder, EDGE, HH, HW, type FaceSample } from "../iso.ts";
import { hash3, vnoise } from "../noise.ts";
import { P } from "../palette.ts";
import { canvas, finish, planeQuad, solid, type Art, FACE_LIGHT } from "./common.ts";

const frac = (v: number) => v - Math.floor(v);

/** Remove outline pixels along connected sides so table and counter segments join cleanly. */
function eraseSeams(b: { buf: import("../pixel.ts").PixelBuffer; ox: number; oy: number }, connect: number, zTop: number): void {
  const { buf, ox, oy } = b;
  for (let py = 0; py < buf.h; py++)
    for (let px = 0; px < buf.w; px++) {
      if (buf.get(px, py) !== P.ink) continue;
      const a = (py + 0.5 - oy + zTop) / HH;
      const c = (px + 0.5 - ox) / HW;
      const wi = (a + c) / 2;
      const wj = (a - c) / 2;
      if ((connect & 2 && wi >= 0.9) || (connect & 8 && wj >= 0.9) || (connect & 1 && wi <= 0.1) || (connect & 4 && wj <= 0.1)) buf.put(px, py, 0);
    }
}

function woodTop(r: Ramp, base: number) {
  return (s: FaceSample) => {
    if (s.face !== 0) {
      let idx = base + FACE_LIGHT[s.face];
      if (s.edge & EDGE.UNDER_TOP) idx -= 0.6;
      if (s.edge & EDGE.BOTTOM) idx -= 1;
      return pick(r, idx);
    }
    const lv = frac(s.j * 4);
    let idx = base + 1;
    if (lv < 0.25) idx -= 1.4;
    else if (lv < 0.5) idx += 0.5;
    if (vnoise(s.i * 10, Math.floor(s.j * 4) * 3.1, 5) > 0.7) idx -= 0.6;
    if (s.edge & EDGE.TOP_FRONT) idx += 0.8;
    return pick(r, idx);
  };
}

export function table(connect: number, variant: number): Art {
  const b = canvas(1, 1, 14);
  const r = variant === 1 ? P.darkWood : P.wood;
  const base = variant === 1 ? 2.6 : 2.8;
  const ins = 0.05;
  const a0 = connect & 1 ? -0.03 : ins;
  const a1 = connect & 2 ? 1.03 : 1 - ins;
  const b0 = connect & 4 ? -0.03 : ins;
  const b1 = connect & 8 ? 1.03 : 1 - ins;
  const L = 0.13;
  const legs: [number, number][] = [];
  if (!(connect & 2) && !(connect & 4)) legs.push([a1 - L - 0.05, b0 + 0.05]);
  if (!(connect & 1) && !(connect & 8)) legs.push([a0 + 0.05, b1 - L - 0.05]);
  if (!(connect & 2) && !(connect & 8)) legs.push([a1 - L - 0.05, b1 - L - 0.05]);
  for (const [x, y] of legs) drawBox(b.buf, b.ox, b.oy, { i0: x, j0: y, i1: x + L, j1: y + L, z0: 0, z1: 9 }, solid(r, base - 1));
  const faces = 1 | (connect & 8 ? 0 : 2) | (connect & 2 ? 0 : 4);
  drawBox(b.buf, b.ox, b.oy, { i0: a0, j0: b0, i1: a1, j1: b1, z0: 8, z1: 11 }, woodTop(r, base), faces);
  const art = finish(b);
  eraseSeams(b, connect, 11);
  return art;
}

export function chair(facing: Facing, variant: number): Art {
  const b = canvas(1, 1, 22);
  const r = variant === 1 ? P.darkWood : P.wood;
  const base = variant === 1 ? 2.4 : 2.8;
  const s0 = 0.24;
  const s1 = 0.76;
  const L = 0.09;
  for (const [x, y] of [
    [s0, s0],
    [s1 - L, s0],
    [s0, s1 - L],
    [s1 - L, s1 - L],
  ] as [number, number][])
    drawBox(b.buf, b.ox, b.oy, { i0: x, j0: y, i1: x + L, j1: y + L, z0: 0, z1: 6 }, solid(r, base - 1));
  const back = (() => {
    switch (facing) {
      case "+j":
        return { i0: s0, i1: s1, j0: s0 - 0.02, j1: s0 + 0.07, front: false };
      case "-j":
        return { i0: s0, i1: s1, j0: s1 - 0.07, j1: s1 + 0.02, front: true };
      case "+i":
        return { i0: s0 - 0.02, i1: s0 + 0.07, j0: s0, j1: s1, front: false };
      default:
        return { i0: s1 - 0.07, i1: s1 + 0.02, j0: s0, j1: s1, front: true };
    }
  })();
  const slats = (s: FaceSample) => {
    let idx = base + FACE_LIGHT[s.face];
    if (s.face !== 0 && s.z < 17) {
      const u = s.face === 1 ? s.i : s.j;
      if (frac(u * 8) < 0.45) return 0;
    }
    if (s.edge & EDGE.TOP_FRONT) idx += 0.8;
    return pick(r, idx);
  };
  const drawBack = () => drawBox(b.buf, b.ox, b.oy, { i0: back.i0, j0: back.j0, i1: back.i1, j1: back.j1, z0: 8, z1: 20 }, slats);
  if (!back.front) drawBack();
  drawBox(b.buf, b.ox, b.oy, { i0: s0, j0: s0, i1: s1, j1: s1, z0: 6, z1: 8 }, woodTop(r, base));
  if (back.front) drawBack();
  return finish(b);
}

export function stool(): Art {
  const b = canvas(1, 1, 14);
  for (const [x, y] of [
    [0.33, 0.33],
    [0.58, 0.36],
    [0.36, 0.58],
    [0.6, 0.6],
  ] as [number, number][])
    drawBox(b.buf, b.ox, b.oy, { i0: x, j0: y, i1: x + 0.07, j1: y + 0.07, z0: 0, z1: 9 }, solid(P.wood, 2));
  drawCylinder(b.buf, b.ox, b.oy, 0.5, 0.5, 0.2, 9, 11, (s) => {
    if (s.face === 0) return pick(P.wood, 4 + (s.edge ? -0.6 : 0) + (s.tx < -0.3 && s.ty < 0 ? 0.8 : 0));
    return pick(P.wood, 2.6 - s.u * 0.9);
  });
  return finish(b);
}

export function counter(connect: number): Art {
  const b = canvas(1, 1, 22);
  const j0 = connect & 4 ? -0.03 : 0.06;
  const j1 = connect & 8 ? 1.03 : 0.94;
  const faces = 1 | (connect & 8 ? 0 : 2) | 4;
  drawBox(
    b.buf,
    b.ox,
    b.oy,
    { i0: 0.12, j0, i1: 0.86, j1, z0: 0, z1: 16 },
    (s) => {
      let idx = 2.6 + FACE_LIGHT[s.face];
      if (s.face === 2) {
        // Front panels facing the customers.
        const u = frac(s.j * 2);
        if (u < 0.07 || s.z < 2 || s.z > 13.5) idx = 3.6 + FACE_LIGHT[s.face];
        else if (u < 0.12 || s.z < 3 || s.z > 12.5) idx = 1;
        else if (vnoise(s.j * 30, s.z * 0.3, 2) > 0.7) idx -= 0.6;
      }
      if (s.edge & EDGE.BOTTOM) idx = 0.4;
      return pick(P.wood, idx);
    },
    faces,
  );
  drawBox(
    b.buf,
    b.ox,
    b.oy,
    { i0: 0.05, j0: connect & 4 ? -0.03 : 0.02, i1: 0.95, j1: connect & 8 ? 1.03 : 0.98, z0: 16, z1: 19 },
    (s) => {
      if (s.face === 0) {
        let idx = 3;
        if (s.i > 0.8) idx = 4;
        if (vnoise(s.j * 6, s.i * 3, 7) > 0.7) idx += 0.5;
        if (s.edge & EDGE.TOP_FRONT) idx = 4.5;
        return pick(P.darkWood, idx);
      }
      return pick(P.darkWood, 2 + FACE_LIGHT[s.face]);
    },
    1 | (connect & 8 ? 0 : 2) | 4,
  );
  const art = finish(b);
  eraseSeams(b, connect, 19);
  return art;
}

export function barrel(variant: number): Art {
  const b = canvas(1, 1, 24);
  const r = variant === 2 ? P.darkWood : P.wood;
  const base = variant === 2 ? 2.6 : 3;
  drawCylinder(b.buf, b.ox, b.oy, 0.5, 0.5, 0.32, 0, 20, (s) => {
    if (s.face === 0) {
      if (s.edge) return pick(P.iron, 3 + (s.tx < 0 ? 1 : 0));
      const plank = frac((s.tx + 1) * 2.5);
      let idx = base + 0.4 + (plank < 0.15 ? -1.2 : 0);
      if (s.tx < -0.2 && s.ty < -0.2) idx += 0.6;
      return pick(r, idx);
    }
    const ang = Math.asin(Math.max(-1, Math.min(1, s.u)));
    const stave = Math.floor((ang + Math.PI / 2) / (Math.PI / 7));
    const bulge = 1 - Math.abs(s.z - 10) / 10;
    let idx = base - s.u * 1.3 + bulge * 0.3 + (stave % 2 ? -0.35 : 0);
    if ((s.z > 3 && s.z < 5.5) || (s.z > 14.5 && s.z < 17)) {
      let hi = 3.4 - s.u * 1.4;
      if (s.z > 4.8 || s.z > 16.3) hi -= 0.8;
      return pick(P.iron, hi);
    }
    if (s.edge & EDGE.BOTTOM) idx -= 1;
    return pick(r, idx);
  });
  if (variant === 1) {
    // Tap.
    const tx = b.ox + 0 + 2;
    const ty = b.oy + 8 + 2;
    b.buf.rect(tx, ty, 3, 2, pick(P.brass, 3));
    b.buf.set(tx + 1, ty + 2, pick(P.brass, 2));
  }
  return finish(b);
}

export function crate(variant: number): Art {
  const b = canvas(1, 1, 18);
  const h = variant === 2 ? 11 : 15;
  drawBox(b.buf, b.ox, b.oy, { i0: 0.12, j0: 0.12, i1: 0.88, j1: 0.88, z0: 0, z1: h }, (s) => {
    let idx = 3 + FACE_LIGHT[s.face];
    if (s.face === 0) {
      const lv = frac(s.i * 5);
      if (lv < 0.2) idx -= 1.2;
      if (s.edge & EDGE.TOP_FRONT) idx += 0.8;
      return pick(P.wood, idx);
    }
    const u = s.face === 1 ? s.i : s.j;
    const lu = (u - 0.12) / 0.76;
    const lz = s.z / h;
    const frame = lu < 0.12 || lu > 0.88 || lz < 0.14 || lz > 0.86;
    const brace = Math.abs(lu - lz) < 0.09;
    if (frame || brace) idx += 0.9;
    else if (Math.floor(s.z) % 5 === 0) idx -= 1;
    if (s.edge & EDGE.CORNER) idx += 0.6;
    if (s.edge & EDGE.BOTTOM) idx -= 1;
    return pick(P.wood, idx);
  });
  return finish(b);
}

export function candle(baseZ: number): Art {
  const b = canvas(1, 1, baseZ + 14);
  drawCylinder(b.buf, b.ox, b.oy, 0.5, 0.5, 0.09, baseZ, baseZ + 1.5, (s) => pick(P.brass, s.face === 0 ? 3.6 : 2.4 - s.u));
  drawCylinder(b.buf, b.ox, b.oy, 0.5, 0.5, 0.045, baseZ + 1.5, baseZ + 7, (s) => (s.face === 0 ? pick(P.paper, 4) : pick(P.paper, 3.6 - s.u * 0.8 - (s.z < 2 ? 0.5 : 0))));
  b.buf.set(b.ox + 0, b.oy + 8 - baseZ - 8, P.ink);
  return finish(b);
}

/** Food and drink on top of a table (variants 0–7). */
export function food(variant: number, baseZ: number, seed: number): Art {
  const b = canvas(1, 1, baseZ + 16);
  const cx = b.ox;
  const cy = b.oy + HH - baseZ;
  const jitter = Math.floor(hash3(seed, 1, 9) * 5) - 2;
  const buf = b.buf;
  const plate = (x: number, y: number, w: number, h: number) => {
    buf.ellipse(x - w / 2, y - h / 2, w, h, pick(P.plaster, 3));
    buf.ellipse(x - w / 2 + 2, y - h / 2 + 1, w - 4, h - 2, pick(P.plaster, 4));
  };
  const mug = (x: number, y: number) => {
    buf.rect(x, y - 6, 4, 6, pick(P.wood, 3));
    buf.rect(x, y - 6, 1, 6, pick(P.wood, 4));
    buf.rect(x + 3, y - 6, 1, 6, pick(P.wood, 2));
    buf.rect(x, y - 4, 4, 1, pick(P.iron, 3));
    buf.rect(x, y - 7, 4, 1, pick(P.paper, 4));
    buf.set(x + 4, y - 5, pick(P.wood, 2));
    buf.set(x + 4, y - 3, pick(P.wood, 2));
    buf.set(x + 5, y - 4, pick(P.wood, 2));
  };
  switch (variant % 8) {
    case 0: {
      plate(cx + jitter, cy, 18, 9);
      buf.ellipse(cx + jitter - 6, cy - 7, 12, 8, pick(P.pumpkin, 2));
      buf.ellipse(cx + jitter - 5, cy - 7, 9, 5, pick(P.pumpkin, 3));
      buf.rect(cx + jitter - 3, cy - 7, 3, 1, pick(P.pumpkin, 4));
      buf.rect(cx + jitter + 5, cy - 4, 3, 2, pick(P.pumpkin, 2));
      buf.rect(cx + jitter + 7, cy - 5, 2, 2, pick(P.bone, 4));
      buf.rect(cx + jitter - 9, cy - 3, 3, 2, pick(P.pumpkin, 2));
      buf.rect(cx + jitter - 11, cy - 4, 2, 2, pick(P.bone, 4));
      buf.set(cx + jitter - 2, cy - 1, pick(P.leaf, 4));
      buf.set(cx + jitter + 2, cy - 1, pick(P.crimson, 3));
      break;
    }
    case 1: {
      plate(cx + jitter, cy, 14, 7);
      buf.ellipse(cx + jitter - 5, cy - 4, 7, 4, pick(P.thatch, 3));
      buf.rect(cx + jitter - 4, cy - 4, 3, 1, pick(P.thatch, 4));
      buf.poly(
        [
          [cx + jitter + 1, cy - 1],
          [cx + jitter + 6, cy - 1],
          [cx + jitter + 6, cy - 4],
        ],
        pick(P.gold, 4),
      );
      mug(cx + jitter + 6, cy + 3);
      break;
    }
    case 2: {
      buf.ellipse(cx + jitter - 8, cy - 4, 11, 6, pick(P.thatch, 2));
      buf.ellipse(cx + jitter - 7, cy - 5, 8, 4, pick(P.thatch, 3));
      buf.set(cx + jitter - 5, cy - 4, pick(P.thatch, 1));
      buf.set(cx + jitter - 3, cy - 4, pick(P.thatch, 1));
      buf.ellipse(cx + jitter + 1, cy - 2, 9, 5, pick(P.thatch, 3));
      buf.ellipse(cx + jitter + 2, cy - 3, 6, 3, pick(P.thatch, 4));
      break;
    }
    case 3: {
      buf.ellipse(cx + jitter - 7, cy - 4, 14, 8, pick(P.pumpkin, 3));
      buf.ellipse(cx + jitter - 6, cy - 5, 12, 6, pick(P.thatch, 4));
      for (let k = -4; k <= 4; k += 3) buf.line(cx + jitter + k - 2, cy - 7, cx + jitter + k + 1, cy - 2, pick(P.thatch, 2));
      buf.rect(cx + jitter - 1, cy - 4, 2, 1, pick(P.crimson, 3));
      break;
    }
    case 4: {
      mug(cx + jitter - 5, cy + 1);
      mug(cx + jitter + 2, cy - 1);
      break;
    }
    case 5: {
      buf.ellipse(cx + jitter - 7, cy - 3, 14, 7, pick(P.wood, 2));
      buf.ellipse(cx + jitter - 6, cy - 5, 5, 5, pick(P.crimson, 3));
      buf.set(cx + jitter - 5, cy - 4, pick(P.crimson, 4));
      buf.ellipse(cx + jitter - 2, cy - 6, 5, 5, pick(P.green, 3));
      buf.ellipse(cx + jitter + 2, cy - 5, 5, 5, pick(P.violet, 3));
      buf.set(cx + jitter + 3, cy - 4, pick(P.violet, 4));
      buf.set(cx + jitter - 1, cy - 5, pick(P.green, 4));
      break;
    }
    case 6: {
      buf.ellipse(cx + jitter - 6, cy - 4, 12, 7, pick(P.wood, 3));
      buf.ellipse(cx + jitter - 5, cy - 5, 10, 4, pick(P.gremlin, 3));
      buf.set(cx + jitter - 2, cy - 4, pick(P.gremlin, 4));
      buf.set(cx + jitter + 1, cy - 4, pick(P.gremlin, 4));
      buf.rect(cx + jitter + 3, cy - 9, 1, 5, pick(P.iron, 4));
      break;
    }
    default: {
      // Jug and bottle.
      buf.ellipse(cx + jitter - 6, cy - 9, 7, 9, pick(P.pumpkin, 1));
      buf.rect(cx + jitter - 4, cy - 12, 3, 3, pick(P.pumpkin, 1));
      buf.rect(cx + jitter - 5, cy - 8, 1, 4, pick(P.pumpkin, 2));
      buf.rect(cx + jitter + 1, cy - 11, 3, 10, pick(P.green, 2));
      buf.rect(cx + jitter + 2, cy - 14, 1, 3, pick(P.green, 2));
      buf.rect(cx + jitter + 1, cy - 9, 1, 4, pick(P.green, 4));
      buf.rect(cx + jitter + 1, cy - 7, 3, 2, pick(P.paper, 3));
    }
  }
  return finish(b);
}

export function fireplace(): Art {
  const W = 3;
  const b = canvas(W, 1.2, 76, 4);
  const stone = (s: FaceSample) => {
    if (s.face === 0) return pick(P.warmStone, 3 + (s.edge & EDGE.TOP_FRONT ? 1.5 : 0));
    const u = s.face === 1 ? s.i : s.j;
    const rowH = 7;
    const row = Math.floor(s.z / rowH);
    const off = row & 1 ? 0.3 : 0;
    const bu = (u + off) / 0.6;
    const h = hash3(Math.floor(bu), row, 3);
    let idx = 3.6 + FACE_LIGHT[s.face] + (h < 0.3 ? -0.7 : h > 0.8 ? 0.7 : 0);
    if (s.z % rowH < 1 || frac(bu) < 0.1) idx = 1.4 + FACE_LIGHT[s.face];
    if (s.edge & EDGE.CORNER) idx += 0.8;
    if (s.edge & EDGE.BOTTOM) idx = 0.5;
    return pick(P.warmStone, idx);
  };
  // Hearth stones in front.
  drawBox(b.buf, b.ox, b.oy, { i0: -0.15, j0: 0.8, i1: W + 0.15, j1: 1.15, z0: 0, z1: 2 }, solid(P.warmStone, 3.4));
  // Chimney hood, then the body, then the mantel.
  drawBox(b.buf, b.ox, b.oy, { i0: 0.4, j0: 0, i1: W - 0.4, j1: 0.55, z0: 46, z1: 74 }, stone);
  drawBox(b.buf, b.ox, b.oy, { i0: 0, j0: 0, i1: W, j1: 0.82, z0: 0, z1: 42 }, stone);
  // Opening on the front face.
  planeQuad(b.buf, b.ox, b.oy, { axis: "j", at: 0.82, u0: 0.5, u1: W - 0.5, z0: 0, z1: 30 }, (lx, lz, w, h) => {
    const r = w / 2;
    const base = h - 10;
    let inside = lz < base;
    if (!inside) {
      const dx = (lx - r) / r;
      const dz = (lz - base) / 10;
      inside = dx * dx + dz * dz < 1;
    }
    if (!inside) return 0;
    const edge = lx < 2 || lx > w - 2 || (lz >= base && Math.hypot((lx - r) / r, (lz - base) / 10) > 0.88);
    if (edge) return pick(P.warmStone, 1);
    if (lz < 5) {
      // Logs and embers.
      if (lz < 2) return P.ink;
      const log = Math.floor(lx / 7) % 2;
      if (lz < 4) return pick(log ? P.wood : P.darkWood, 2);
      return hash3(Math.floor(lx), Math.floor(lz), 4) > 0.6 ? pick(P.fire, 2) : pick(P.wood, 1);
    }
    const back = Math.floor(lz / 5) % 2 === 0 ? 1 : 0;
    return pick(P.warmStone, back * 0.4);
  });
  drawBox(b.buf, b.ox, b.oy, { i0: -0.12, j0: 0, i1: W + 0.12, j1: 1.0, z0: 42, z1: 47 }, (s) => {
    let idx = 2.6 + FACE_LIGHT[s.face];
    if (s.edge & EDGE.TOP_FRONT) idx += 1;
    if (s.face !== 0 && s.z < 43) idx -= 1;
    return pick(P.darkWood, idx);
  });
  // Pumpkins and a skull on the mantel.
  const [mx, my] = [b.ox + (0.7 - 1.0) * HW, b.oy + (0.7 + 1.0) * HH - 47];
  b.buf.ellipse(mx - 2, my - 6, 8, 6, pick(P.pumpkin, 3));
  b.buf.set(mx + 1, my - 7, pick(P.leaf, 4));
  b.buf.set(mx, my - 4, pick(P.fire, 4));
  b.buf.set(mx + 3, my - 4, pick(P.fire, 4));
  const [sx, sy] = [b.ox + (2.4 - 1.0) * HW, b.oy + (2.4 + 1.0) * HH - 47];
  b.buf.ellipse(sx - 3, sy - 7, 7, 6, pick(P.bone, 4));
  b.buf.set(sx - 1, sy - 4, P.ink);
  b.buf.set(sx + 1, sy - 4, P.ink);
  return finish(b);
}

export function cauldron(): Art {
  const b = canvas(1, 1, 20);
  for (const [x, y] of [
    [0.25, 0.5],
    [0.62, 0.3],
    [0.62, 0.7],
  ] as [number, number][])
    drawBox(b.buf, b.ox, b.oy, { i0: x, j0: y, i1: x + 0.07, j1: y + 0.07, z0: 0, z1: 4 }, solid(P.iron, 2));
  // Embers under the pot.
  b.buf.ellipse(b.ox - 6, b.oy + HH - 2, 12, 4, pick(P.fire, 1));
  drawCylinder(b.buf, b.ox, b.oy, 0.5, 0.5, 0.33, 3, 14, (s) => {
    if (s.face === 0) {
      if (s.edge) return pick(P.iron, 4 + (s.tx < 0 ? 0.8 : 0));
      const bubble = hash3(Math.floor(s.tx * 8), Math.floor(s.ty * 5), 3) > 0.82;
      return pick(P.green, bubble ? 4.6 : 3 + (s.tx < -0.2 ? 0.6 : 0));
    }
    const bulge = Math.sin((s.z / 11) * Math.PI);
    return pick(P.iron, 2.4 - s.u * 1.3 + bulge * 0.5 - (s.z > 9.5 ? -0.8 : 0));
  });
  return finish(b);
}

export function firewood(): Art {
  const b = canvas(1, 1, 16);
  drawBox(b.buf, b.ox, b.oy, { i0: 0.1, j0: 0.15, i1: 0.9, j1: 0.85, z0: 0, z1: 12 }, (s) => {
    if (s.face === 1) {
      // Log ends.
      const lu = frac(s.i * 3.4);
      const lz = frac(s.z / 4);
      const d = Math.hypot(lu - 0.5, (lz - 0.5) * 0.85);
      if (d > 0.5) return pick(P.darkWood, 0);
      if (d > 0.38) return pick(P.wood, 2);
      return pick(P.thatch, d < 0.15 ? 2 : 3);
    }
    let idx = 2.4 + FACE_LIGHT[s.face];
    if (s.face === 0) idx += frac(s.i * 3.4) < 0.2 ? -1 : 0;
    else if (frac(s.z / 4) < 0.25) idx -= 1;
    return pick(P.wood, idx);
  });
  return finish(b);
}

/** Topic sign on a post. The topic text itself is drawn as a world label. */
export function signPost(seed: number): Art {
  const b = canvas(1, 1, 30);
  drawBox(b.buf, b.ox, b.oy, { i0: 0.44, j0: 0.44, i1: 0.56, j1: 0.56, z0: 0, z1: 26 }, solid(P.wood, 2.4));
  planeQuad(b.buf, b.ox, b.oy, { axis: "j", at: 0.57, u0: 0.04, u1: 0.96, z0: 15, z1: 26 }, (lx, lz, w, h) => {
    if (lx < 1 || lx > w - 1 || lz < 1 || lz > h - 1) return pick(P.wood, 1.4);
    const icon = seed % 4;
    const cx = lx - w / 2;
    const cz = lz - h / 2;
    if (icon === 0 && cx * cx / 9 + cz * cz / 6 < 1) return pick(P.pumpkin, 3);
    if (icon === 1 && Math.abs(cx) < 2.5 && Math.abs(cz) < 3) return pick(P.paper, 4);
    if (icon === 2 && Math.abs(cx) + Math.abs(cz) < 3.5) return pick(P.gold, 4);
    if (icon === 3 && Math.abs(cx) < 3 && Math.abs(cz) < 2.5) return pick(P.ghost, 3);
    return pick(P.wood, 3.6 + (Math.floor(lz) % 4 === 0 ? -0.8 : 0));
  });
  return finish(b);
}

export function waystone(): Art {
  const b = canvas(1, 1, 52);
  drawBox(b.buf, b.ox, b.oy, { i0: 0.08, j0: 0.08, i1: 0.92, j1: 0.92, z0: 0, z1: 4 }, solid(P.coldStone, 3.4));
  drawBox(b.buf, b.ox, b.oy, { i0: 0.28, j0: 0.28, i1: 0.72, j1: 0.72, z0: 4, z1: 34 }, (s) => {
    let idx = 3.4 + FACE_LIGHT[s.face];
    if (s.face !== 0) {
      const u = s.face === 1 ? s.i : s.j;
      const gx = Math.floor((u - 0.28) * 16);
      const gz = Math.floor(s.z);
      const rune = gx > 1 && gx < 5 && gz > 8 && gz < 31 && (hash3(gx, Math.floor(gz / 3), 9) > 0.55 || gx === 3) && gz % 3 !== 0;
      if (rune) return pick(P.soulfire, 3 + (s.face === 1 ? 0.6 : 0));
      if (vnoise(u * 20, s.z * 0.2, 3) > 0.7) idx -= 0.7;
    }
    if (s.edge & EDGE.CORNER) idx += 0.8;
    if (s.edge & EDGE.TOP_FRONT) idx += 0.8;
    return pick(P.coldStone, idx);
  });
  drawBox(b.buf, b.ox, b.oy, { i0: 0.32, j0: 0.32, i1: 0.68, j1: 0.68, z0: 34, z1: 37 }, solid(P.coldStone, 4));
  // Floating crystal.
  const cx = b.ox;
  const cy = b.oy + HH - 46;
  b.buf.poly(
    [
      [cx, cy - 6],
      [cx + 4, cy],
      [cx, cy + 6],
      [cx - 4, cy],
    ],
    pick(P.soulfire, 2),
  );
  b.buf.poly(
    [
      [cx, cy - 6],
      [cx, cy + 6],
      [cx - 4, cy],
    ],
    pick(P.soulfire, 3),
  );
  b.buf.rect(cx - 2, cy - 2, 1, 2, pick(P.soulfire, 4));
  return finish(b);
}

export function standingBoard(): Art {
  const b = canvas(2, 1, 44);
  for (const x of [0.2, 1.68])
    drawBox(b.buf, b.ox, b.oy, { i0: x, j0: 0.42, i1: x + 0.12, j1: 0.54, z0: 0, z1: 36 }, solid(P.wood, 2.4));
  planeQuad(b.buf, b.ox, b.oy, { axis: "j", at: 0.56, u0: 0.1, u1: 1.9, z0: 10, z1: 34 }, (lx, lz, w, h) => {
    if (lz > h - 6) {
      if (lx < 1 || lx > w - 1 || lz > h - 1) return pick(P.darkWood, 1);
      const letters = Math.floor(lx - w / 2 + 12);
      if (letters >= 0 && letters < 24 && lz > h - 5 && lz < h - 2 && letters % 4 !== 3 && hash3(letters, Math.floor(lz), 2) > 0.3) return pick(P.gold, 4);
      return pick(P.darkWood, 2.6);
    }
    if (lx < 1.5 || lx > w - 1.5 || lz < 1.5) return pick(P.wood, 3.6);
    const papers: [number, number, number, number][] = [
      [3, 3, 8, 11],
      [13, 5, 7, 9],
      [22, 2, 8, 12],
    ];
    for (const [x0, z0, pw, ph] of papers) {
      if (lx >= x0 && lx < x0 + pw && lz >= z0 && lz < z0 + ph) {
        if (lz > z0 + ph - 2 && Math.abs(lx - x0 - pw / 2) < 1) return pick(P.crimson, 3);
        if (Math.floor(lz - z0) % 2 === 1 && lx > x0 + 1 && lx < x0 + pw - 1 && lz < z0 + ph - 3) return pick(P.paper, 1);
        return pick(P.paper, 3.6);
      }
    }
    return pick(P.dirt, 3 + (hash3(Math.floor(lx), Math.floor(lz), 5) > 0.8 ? -0.6 : 0));
  });
  drawBox(b.buf, b.ox, b.oy, { i0: 0.05, j0: 0.3, i1: 1.95, j1: 0.8, z0: 35, z1: 38 }, solid(P.darkWood, 2.6));
  return finish(b);
}

export function sconce(facing: Facing): Art {
  const b = canvas(1, 1, 52);
  const alongJ = facing === "+i";
  // On i0 walls the plane is i = 0 and the sconce sticks out along +i; on j0 walls along +j.
  const bx = (o: number, s: number) => (alongJ ? { i0: o, i1: o + s } : { j0: o, j1: o + s });
  const box = (u0: number, u1: number, o0: number, o1: number, z0: number, z1: number) =>
    alongJ ? { i0: o0, i1: o1, j0: u0, j1: u1, z0, z1 } : { i0: u0, i1: u1, j0: o0, j1: o1, z0, z1 };
  void bx;
  drawBox(b.buf, b.ox, b.oy, box(-0.04, 0.04, 0, 0.18, 34, 36), solid(P.iron, 2.6));
  drawBox(b.buf, b.ox, b.oy, box(-0.02, 0.02, 0, 0.04, 30, 38), solid(P.iron, 2.6));
  const ci = alongJ ? 0.14 : 0;
  const cj = alongJ ? 0 : 0.14;
  drawCylinder(b.buf, b.ox, b.oy, ci, cj, 0.07, 36, 37.5, (s) => pick(P.brass, s.face === 0 ? 4 : 2.6 - s.u));
  drawCylinder(b.buf, b.ox, b.oy, ci, cj, 0.04, 37.5, 43, (s) => pick(P.paper, s.face === 0 ? 4 : 3.6 - s.u * 0.8));
  return finish(b);
}

export function plant(): Art {
  const b = canvas(1, 1, 30);
  drawCylinder(b.buf, b.ox, b.oy, 0.5, 0.5, 0.2, 0, 10, (s) => {
    if (s.face === 0) return pick(P.dirt, 1);
    return pick(P.pumpkin, 2.2 - s.u * 1.1 + (s.z > 8 ? 0.8 : 0));
  });
  const cx = b.ox;
  const cy = b.oy + HH - 10;
  const leaves: [number, number, number, number][] = [
    [-8, -10, 8, 6],
    [1, -12, 8, 6],
    [-5, -17, 8, 7],
    [-2, -22, 6, 6],
    [3, -18, 6, 5],
    [-10, -15, 6, 5],
  ];
  leaves.forEach(([x, y, w, h], k) => {
    b.buf.ellipse(cx + x, cy + y, w, h, pick(P.leaf, 3 + (k % 3)));
    b.buf.set(cx + x + 2, cy + y + 1, pick(P.leaf, 6));
  });
  return finish(b);
}

export function bench(): Art {
  const b = canvas(2, 1, 16);
  for (const x of [0.15, 1.75])
    drawBox(b.buf, b.ox, b.oy, { i0: x, j0: 0.35, i1: x + 0.1, j1: 0.65, z0: 0, z1: 7 }, solid(P.wood, 2));
  drawBox(b.buf, b.ox, b.oy, { i0: 0.05, j0: 0.3, i1: 1.95, j1: 0.7, z0: 7, z1: 10 }, woodTop(P.wood, 2.8));
  return finish(b);
}

export function candelabra(): Art {
  const b = canvas(1, 1, 52);
  drawCylinder(b.buf, b.ox, b.oy, 0.5, 0.5, 0.2, 0, 2, (s) => pick(P.brass, s.face === 0 ? 3.6 : 2.4 - s.u));
  drawCylinder(b.buf, b.ox, b.oy, 0.5, 0.5, 0.04, 2, 32, (s) => pick(P.brass, 3 - s.u * 1.2 + (Math.floor(s.z) % 10 === 0 ? 1 : 0)));
  drawBox(b.buf, b.ox, b.oy, { i0: 0.22, j0: 0.47, i1: 0.78, j1: 0.53, z0: 31, z1: 33 }, solid(P.brass, 2.8));
  for (const u of [0.25, 0.5, 0.72])
    drawCylinder(b.buf, b.ox, b.oy, u, 0.5, 0.035, 33, 39, (s) => pick(P.paper, s.face === 0 ? 4 : 3.6 - s.u * 0.8));
  return finish(b);
}

export function velvetRope(facing: Facing): Art {
  const b = canvas(1, 1, 22);
  drawCylinder(b.buf, b.ox, b.oy, 0.08, 0.08, 0.06, 0, 13, (s) => pick(P.brass, s.face === 0 ? 4 : 3 - s.u * 1.3));
  const [x0, y0] = [b.ox + (0.08 - 0.08) * HW, b.oy + (0.16) * HH - 12];
  const ex = facing === "+j" ? 1.08 : 0.08;
  const ey = facing === "+j" ? 0.08 : 1.08;
  const [x1, y1] = [b.ox + (ex - ey) * HW, b.oy + (ex + ey) * HH - 12];
  for (let t = 0; t <= 1; t += 0.02) {
    const x = x0 + (x1 - x0) * t;
    const y = y0 + (y1 - y0) * t + Math.sin(t * Math.PI) * 4;
    b.buf.set(x, y, pick(P.crimson, 3));
    b.buf.set(x, y + 1, pick(P.crimson, 1));
  }
  b.buf.ellipse(x0 - 2, y0 - 3, 4, 4, pick(P.brass, 4));
  return finish(b);
}

export { woodTop };
