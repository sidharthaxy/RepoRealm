import type { Facing } from "@reporealm/shared";
import { pick } from "../color.ts";
import { drawBox, drawCylinder, EDGE, HH, HW, type FaceSample } from "../iso.ts";
import { hash3, vnoise } from "../noise.ts";
import { P } from "../palette.ts";
import { canvas, finish, planeQuad, solid, type Art, FACE_LIGHT } from "./common.ts";

const frac = (v: number) => v - Math.floor(v);

/**
 * A wall torch mounted on the face of a wall tile. For facing "+i" the wall face is the
 * plane i = 1 of the prop's tile; for "+j" it is j = 1.
 */
export function wallTorch(facing: Facing, lit: boolean): Art {
  const b = canvas(1.4, 1.4, 52);
  const alongI = facing === "+i";
  const box = (u0: number, u1: number, o0: number, o1: number, z0: number, z1: number) =>
    alongI ? { i0: 1 + o0, i1: 1 + o1, j0: u0, j1: u1, z0, z1 } : { i0: u0, i1: u1, j0: 1 + o0, j1: 1 + o1, z0, z1 };
  drawBox(b.buf, b.ox, b.oy, box(0.44, 0.56, 0, 0.04, 22, 30), solid(P.iron, 2.4));
  drawBox(b.buf, b.ox, b.oy, box(0.47, 0.53, 0, 0.2, 25, 27), solid(P.iron, 2.6));
  const ci = alongI ? 1.18 : 0.5;
  const cj = alongI ? 0.5 : 1.18;
  drawCylinder(b.buf, b.ox, b.oy, ci, cj, 0.05, 22, 33, (s) => pick(P.wood, s.face === 0 ? 1 : 2.6 - s.u));
  drawCylinder(b.buf, b.ox, b.oy, ci, cj, 0.07, 31, 34, (s) => pick(lit ? P.darkWood : P.iron, s.face === 0 ? 0 : 1.6 - s.u));
  return finish(b);
}

/** A stone column with a glowing lantern slit, like the ones lining old crypt halls. */
export function pillar(): Art {
  const b = canvas(1, 1, 60);
  const stone = (s: FaceSample) => {
    let idx = 3.2 + FACE_LIGHT[s.face];
    if (s.face !== 0) {
      const u = s.face === 1 ? s.i : s.j;
      const slit = s.z > 30 && s.z < 42 && Math.abs(u - 0.5) < 0.07;
      if (slit) return pick(P.fire, s.z > 39 || s.z < 33 ? 2 : 3.6 + (s.face === 1 ? 0.5 : 0));
      if (s.z % 9 < 1) idx -= 1.2;
      if (vnoise(u * 20, s.z * 0.15, 4) > 0.72) idx -= 0.6;
    }
    if (s.edge & EDGE.CORNER) idx += 1;
    if (s.edge & EDGE.TOP_FRONT) idx += 1;
    if (s.edge & EDGE.BOTTOM) idx -= 1;
    return pick(P.coldStone, idx);
  };
  drawBox(b.buf, b.ox, b.oy, { i0: 0.1, j0: 0.1, i1: 0.9, j1: 0.9, z0: 0, z1: 5 }, solid(P.coldStone, 3));
  drawBox(b.buf, b.ox, b.oy, { i0: 0.22, j0: 0.22, i1: 0.78, j1: 0.78, z0: 5, z1: 50 }, stone);
  drawBox(b.buf, b.ox, b.oy, { i0: 0.14, j0: 0.14, i1: 0.86, j1: 0.86, z0: 50, z1: 55 }, solid(P.coldStone, 3.4));
  return finish(b);
}

export function grave(variant: number): Art {
  const b = canvas(1, 1, 30);
  // Mound.
  drawBox(b.buf, b.ox, b.oy, { i0: 0.18, j0: 0.25, i1: 0.82, j1: 0.95, z0: 0, z1: 2 }, (s) => pick(P.dirt, 2.6 + FACE_LIGHT[s.face] + (hash3(s.px, s.py, 2) > 0.8 ? -1 : 0)));
  const v = variant % 3;
  planeQuad(b.buf, b.ox, b.oy, { axis: "j", at: 0.4, u0: 0.22, u1: 0.78, z0: 0, z1: v === 2 ? 24 : 19 }, (lx, lz, w, h) => {
    const cx = lx - w / 2;
    if (v === 0) {
      const top = h - w / 2;
      if (lz > top && (cx * cx) / ((w / 2) * (w / 2)) + ((lz - top) * (lz - top)) / ((w / 2) * (w / 2)) > 1) return 0;
    } else if (v === 2) {
      const cross = (Math.abs(cx) < 2 && lz < h) || (lz > h - 9 && lz < h - 5 && Math.abs(cx) < 5.5);
      if (!cross) return 0;
    } else {
      if (lz > h - 2 && Math.abs(cx) > w / 2 - 2) return 0;
    }
    let idx = 3.4;
    if (lx < 1.2) idx += 1;
    if (lx > w - 1.5) idx -= 1;
    if (v !== 2 && lz > h * 0.4 && lz < h * 0.75 && Math.abs(cx) < 2.2 && (Math.abs(cx) < 0.8 || Math.abs(lz - h * 0.62) < 0.8)) idx = 1.4;
    if (lz < 4 && hash3(Math.floor(lx), Math.floor(lz), 6) > 0.5) return pick(P.moss, 3);
    return pick(P.coldStone, idx);
  });
  // Thickness of the stone.
  drawBox(b.buf, b.ox, b.oy, { i0: 0.22, j0: 0.33, i1: 0.78, j1: 0.4, z0: 0, z1: v === 2 ? 0 : 14 }, solid(P.coldStone, 2.2), 4);
  return finish(b);
}

export function bones(variant: number): Art {
  const b = canvas(1, 1, 10);
  const cx = b.ox + Math.floor(hash3(variant, 1, 2) * 6) - 3;
  const cy = b.oy + HH;
  const bone = (x0: number, y0: number, x1: number, y1: number) => {
    b.buf.line(x0, y0, x1, y1, pick(P.bone, 3.4));
    b.buf.rect(x0 - 1, y0 - 1, 2, 2, pick(P.bone, 4));
    b.buf.rect(x1, y1 - 1, 2, 2, pick(P.bone, 4));
  };
  bone(cx - 7, cy + 1, cx + 2, cy - 2);
  bone(cx - 3, cy - 3, cx + 6, cy + 2);
  if (variant !== 1) {
    b.buf.ellipse(cx - 1, cy - 8, 7, 6, pick(P.bone, 4));
    b.buf.rect(cx, cy - 3, 4, 2, pick(P.bone, 3));
    b.buf.set(cx + 1, cy - 6, P.ink);
    b.buf.set(cx + 3, cy - 6, P.ink);
    b.buf.set(cx + 2, cy - 4, pick(P.bone, 1));
  }
  return finish(b);
}

/** A cobweb strung across the back corner of a Room, high up. */
export function cobweb(variant: number): Art {
  const b = canvas(1, 1, 44, 1);
  const cx = b.ox;
  const cy = b.oy - 34;
  const c = pick(P.snow, 1);
  for (let k = 0; k < 5; k++) {
    const ang = Math.PI * (0.15 + k * 0.17);
    b.buf.line(cx, cy, cx + Math.cos(ang) * 14 * (variant ? -1 : 1) * (k % 2 ? 1 : 0.8), cy + Math.sin(ang) * 10, c);
  }
  for (let r = 4; r < 13; r += 4)
    for (let t = 0.15; t < 0.85; t += 0.02) {
      const ang = Math.PI * t;
      b.buf.set(cx + Math.cos(ang) * r * 1.2 * (variant ? -1 : 1), cy + Math.sin(ang) * r * 0.8 + Math.sin(t * 30) * 0.4, c);
    }
  return { buf: b.buf, ax: b.ox, ay: b.oy };
}

export function chest(open: boolean): Art {
  const b = canvas(1, 1, 24);
  const wood = (s: FaceSample) => {
    let idx = 3 + FACE_LIGHT[s.face];
    const u = s.face === 1 ? s.i : s.j;
    if (s.face !== 0) {
      if (Math.abs(u - 0.3) < 0.05 || Math.abs(u - 0.7) < 0.05 || s.z < 1.5) return pick(P.iron, 3.4 + FACE_LIGHT[s.face]);
      if (Math.floor(s.z) % 4 === 0) idx -= 0.8;
    }
    if (s.edge & EDGE.CORNER) idx += 0.6;
    return pick(P.wood, idx);
  };
  drawBox(b.buf, b.ox, b.oy, { i0: 0.14, j0: 0.24, i1: 0.86, j1: 0.76, z0: 0, z1: 10 }, wood);
  if (!open) {
    drawBox(b.buf, b.ox, b.oy, { i0: 0.12, j0: 0.22, i1: 0.88, j1: 0.78, z0: 10, z1: 15 }, (s) => {
      if (s.face === 0) return pick(P.wood, 4 + (Math.abs(s.i - 0.3) < 0.05 || Math.abs(s.i - 0.7) < 0.05 ? -2 : 0));
      return wood(s);
    });
    const [lx, ly] = [b.ox + (0.5 - 0.78) * HW, b.oy + (0.5 + 0.78) * HH - 11];
    b.buf.rect(lx - 1, ly - 2, 3, 3, pick(P.gold, 4));
    b.buf.set(lx, ly - 1, pick(P.gold, 1));
  } else {
    drawBox(b.buf, b.ox, b.oy, { i0: 0.16, j0: 0.26, i1: 0.84, j1: 0.74, z0: 9, z1: 10 }, () => pick(P.gold, 4), 1);
    drawBox(b.buf, b.ox, b.oy, { i0: 0.12, j0: 0.16, i1: 0.88, j1: 0.24, z0: 10, z1: 22 }, solid(P.wood, 2.6));
  }
  return finish(b);
}

/** The Vault door across three wall tiles: sealed by the Merge Lich, or open. */
export function vaultDoor(open: boolean): Art {
  const b = canvas(3, 1.2, 44, 3);
  planeQuad(b.buf, b.ox, b.oy, { axis: "j", at: 1.01, u0: 0.15, u1: 2.85, z0: 0, z1: 32 }, (lx, lz, w, h) => {
    const r = w / 2;
    const base = h - 14;
    let inside = lz < base;
    if (!inside) inside = ((lx - r) / r) ** 2 + ((lz - base) / 14) ** 2 < 1;
    if (!inside) return 0;
    const frame = lx < 3 || lx > w - 3 || (lz >= base && ((lx - r) / (r - 3)) ** 2 + ((lz - base) / 11) ** 2 > 1);
    if (frame) return pick(P.coldStone, 4 + (lx < 1.5 ? 1 : 0));
    if (open) {
      const glow = 1 - Math.abs(lx - r) / r;
      if (lz < 6 && hash3(Math.floor(lx), Math.floor(lz), 3) > 0.4) return pick(P.gold, 3 + (hash3(Math.floor(lx), Math.floor(lz), 4) > 0.6 ? 1.5 : 0));
      return pick(P.gold, 2.5 + glow * 2.5);
    }
    const mid = Math.abs(lx - r) < 1;
    if (mid) return pick(P.iron, 0);
    let idx = 2.4 + (lx < r ? 0.4 : -0.2);
    if (Math.floor(lz) % 8 === 0) idx += 0.8;
    if (Math.floor(lz) % 8 === 4 && Math.floor(lx) % 6 === 2) return pick(P.iron, 5);
    // Chains crossing.
    const d1 = Math.abs(lz - (lx / w) * base * 0.9 - 4);
    const d2 = Math.abs(lz - ((w - lx) / w) * base * 0.9 - 4);
    if ((d1 < 1.2 || d2 < 1.2) && lz < base + 4) return Math.floor(lx) % 3 === 0 ? pick(P.iron, 2) : pick(P.iron, 4.5);
    // Seal of the Lich.
    const sr = Math.hypot(lx - r, (lz - base * 0.62) * 1.2);
    if (sr < 7) return sr > 5.5 ? pick(P.violet, 4) : sr < 2.5 ? pick(P.violet, 4.5) : pick(P.violet, 2.4);
    return pick(P.iron, idx);
  });
  return finish(b);
}

export function brazier(): Art {
  const b = canvas(1, 1, 30);
  for (const [x, y] of [
    [0.3, 0.55],
    [0.6, 0.3],
    [0.6, 0.65],
  ] as [number, number][])
    drawBox(b.buf, b.ox, b.oy, { i0: x, j0: y, i1: x + 0.06, j1: y + 0.06, z0: 0, z1: 16 }, solid(P.iron, 2.6));
  drawCylinder(b.buf, b.ox, b.oy, 0.5, 0.5, 0.3, 14, 20, (s) => {
    if (s.face === 0) return s.edge ? pick(P.iron, 4) : pick(P.fire, 1.5 + (hash3(Math.floor(s.tx * 6), Math.floor(s.ty * 4), 2) > 0.5 ? 1 : 0));
    return pick(P.iron, 2.4 - s.u * 1.2 + (s.z > 4.5 ? 1 : 0));
  });
  return finish(b);
}

/** The entrance archway with steps leading up (crypt) or a wooden gate (forest). */
export function archway(variant: number): Art {
  if (variant === 1) {
    const b = canvas(1, 2, 54);
    const post = (j: number) => drawBox(b.buf, b.ox, b.oy, { i0: 0.3, j0: j, i1: 0.5, j1: j + 0.2, z0: 0, z1: 44 }, solid(P.wood, 2.4));
    post(0.05);
    post(1.75);
    drawBox(b.buf, b.ox, b.oy, { i0: 0.25, j0: -0.15, i1: 0.55, j1: 2.15, z0: 40, z1: 45 }, solid(P.darkWood, 2.8));
    drawBox(b.buf, b.ox, b.oy, { i0: 0.32, j0: 0.5, i1: 0.48, j1: 1.5, z0: 33, z1: 40 }, (s) => (s.face === 2 ? pick(P.wood, 3.6) : pick(P.wood, 2.4)));
    return finish(b);
  }
  const b = canvas(1.4, 2, 48);
  planeQuad(b.buf, b.ox, b.oy, { axis: "i", at: 1.01, u0: 0.05, u1: 1.95, z0: 0, z1: 32 }, (lx, lz, w, h) => {
    const r = w / 2;
    const base = h - 14;
    let inside = lz < base;
    if (!inside) inside = ((lx - r) / r) ** 2 + ((lz - base) / 14) ** 2 < 1;
    if (!inside) return 0;
    const frame = lx < 3 || lx > w - 3 || (lz >= base && ((lx - r) / (r - 3)) ** 2 + ((lz - base) / 11) ** 2 > 1);
    if (frame) return pick(P.coldStone, 4.2 - (lx > w - 2 ? 1 : 0));
    // Steps up into the light of the Guild Hall.
    const step = Math.floor(lz / 5);
    const t = lz / h;
    if (lz % 5 < 1) return pick(P.coldStone, 1);
    return pick(P.warmStone, 1 + step * 0.6 + t);
  });
  return finish(b);
}

export { frac };
