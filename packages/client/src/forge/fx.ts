import { alpha, pick } from "./color.ts";
import { drawBox, isoX, isoY } from "./iso.ts";
import { hash3 } from "./noise.ts";
import { P } from "./palette.ts";
import { PixelBuffer } from "./pixel.ts";
import { canvas, finish, type Art } from "./props/common.ts";

export type FlameSize = "s" | "m" | "l" | "hearth";

/** A flickering flame, anchored at the bottom centre. */
export function flame(size: FlameSize, frame: number): Art {
  if (size === "hearth") {
    const b = new PixelBuffer(34, 26);
    for (let k = 0; k < 5; k++) {
      const f = flame(k % 2 ? "m" : "l", (frame + k * 2) % 6);
      const x = 3 + k * 6 - (k % 2 ? 0 : 3);
      b.blit(f.buf, x, b.h - f.buf.h - (k % 2 ? 0 : 1));
    }
    return { buf: b, ax: 17, ay: 25 };
  }
  const [w, h] = size === "s" ? [5, 9] : size === "m" ? [9, 15] : [15, 23];
  const b = new PixelBuffer(w + 2, h + 1);
  const cx = (w + 2) / 2;
  for (let py = 0; py < h; py++) {
    const y = 1 - (py + 0.5) / h;
    let width: number;
    if (y < 0.3) width = Math.sqrt(Math.max(0, 1 - ((0.3 - y) / 0.3) ** 2)) * 0.62 + 0.3;
    else width = (1 - y) * 1.25;
    width *= 0.92 + hash3(frame, py >> 2, 5) * 0.12;
    const off = Math.sin(y * 5 + frame * 1.9) * 0.22 * y;
    for (let px = 0; px < w + 2; px++) {
      const x = (px + 0.5 - cx) / (w / 2);
      const d = Math.abs(x - off) / Math.max(0.01, width);
      if (d > 1) continue;
      const heat = (1 - d) * 1.2 + (1 - y) * 1.1;
      b.set(px, py, pick(P.fire, 1 + heat * 1.9));
    }
  }
  // A spark above the larger flames.
  if (size !== "s" && frame % 3 === 0) b.set(Math.floor(cx + Math.sin(frame) * 2), 0, P.fire[4]!);
  return { buf: b, ax: Math.floor(cx), ay: h };
}

/**
 * Moonlight from a window down to the floor (Requirement 45.1): a dithered beam and its patch,
 * for a window on the top-right wall (mirrored for the top-left). Anchored at the wall's foot.
 */
export function moonShaft(z: number): Art {
  const w = 120;
  const h = 130;
  const ox = 78;
  const oy = 70;
  const pt = (i: number, j: number, up: number): [number, number] => [ox + isoX(i, j), oy + isoY(i, j, up)];
  const b = new PixelBuffer(w, h);
  const beam = new PixelBuffer(w, h);
  beam.poly([pt(-0.7, 0, z + 16), pt(0.7, 0, z + 16), pt(1.1, 3.4, 0), pt(-0.3, 3.4, 0), pt(-0.7, 1.2, 0), pt(-0.7, 0, z - 16)], P.snow[1]!);
  const patch = new PixelBuffer(w, h);
  patch.poly([pt(-0.6, 1.5, 0), pt(0.8, 1.5, 0), pt(1.1, 3.4, 0), pt(-0.3, 3.4, 0)], P.snow[2]!);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      // A checker keeps it pixel art: the beam every fourth pixel, the patch every second.
      if (patch.get(x, y) && (x + y) % 2 === 0) b.put(x, y, alpha(P.snow[1]!, 120));
      else if (beam.get(x, y) && (x % 2 === 0 && y % 2 === 0)) b.put(x, y, alpha(P.snow[0]!, 110));
    }
  return { buf: b, ax: ox, ay: oy };
}

/** A Will_o_Wisp (Requirement 44.1): a small blue-green spirit light, anchored at its middle. */
export function wisp(frame: number): Art {
  const b = new PixelBuffer(13, 18);
  const f = frame % 4;
  for (let y = 0; y < 18; y++)
    for (let x = 0; x < 13; x++) {
      const tail = Math.max(0, 10 - y) / 10;
      const dx = (x - 6 - Math.sin(tail * 4 + f * 1.6) * 1.6 * tail) / (4.4 * (1 - tail * 0.75));
      const dy = (y - 11) / (y < 11 ? 10 : 5.2);
      const d = Math.hypot(dx, dy);
      if (d < 1) b.set(x, y, pick(P.teal, 4.4 - d * 2.6));
      if (d < 0.5) b.set(x, y, d < 0.28 ? P.glint : P.soulfire[4]!);
    }
  b.set(2 + f, 2, P.teal[4]!);
  b.set(10 - f, 5, P.teal[3]!);
  return { buf: b, ax: 6, ay: 11 };
}

/** Spike trap plate with spikes at three heights (0 = down, 1 = mid, 2 = up). */
export function spikeTrap(stage: number): Art {
  const b = canvas(1, 1, 14);
  drawBox(b.buf, b.ox, b.oy, { i0: 0.1, j0: 0.1, i1: 0.9, j1: 0.9, z0: 0, z1: 1 }, (s) => {
    if (s.face !== 0) return pick(P.iron, 1);
    const gi = Math.abs(((s.i - 0.1) * 3.75) % 1 - 0.5);
    const gj = Math.abs(((s.j - 0.1) * 3.75) % 1 - 0.5);
    if (gi < 0.16 && gj < 0.16) return P.ink;
    return pick(P.iron, 2.6 + (s.edge ? 1 : 0) + (hash3(s.px, s.py, 4) > 0.85 ? -1 : 0));
  });
  const height = [0, 4, 8][stage] ?? 0;
  if (height > 0) {
    for (let a = 0; a < 3; a++)
      for (let c = 0; c < 3; c++) {
        const wi = 0.1 + (a + 0.5) / 3.75;
        const wj = 0.1 + (c + 0.5) / 3.75;
        const x = Math.round(b.ox + (wi - wj) * 16);
        const y = Math.round(b.oy + (wi + wj) * 8 - 1);
        for (let k = 0; k < height; k++) {
          const half = Math.floor(((height - k) / height) * 1.6);
          for (let dx = -half; dx <= half; dx++) b.buf.set(x + dx, y - k, pick(P.iron, dx < 0 ? 5 : dx > 0 ? 3 : 4));
        }
        b.buf.set(x, y - height, P.glint);
      }
  }
  return finish(b);
}

export type { BubbleKind } from "@reporealm/shared";
import type { BubbleKind } from "@reporealm/shared";

/** A speech or thought bubble with a small icon, anchored at its tail tip. */
export function bubble(kind: BubbleKind): Art {
  const b = new PixelBuffer(15, 14);
  const fill = kind === "alert" ? P.gold[4]! : P.glint;
  b.rect(1, 0, 13, 10, fill);
  b.rect(0, 1, 15, 8, fill);
  b.poly(
    [
      [5, 9],
      [9, 9],
      [6, 13],
    ],
    fill,
  );
  const ink = P.ink;
  switch (kind) {
    case "dots":
      for (const x of [4, 7, 10]) b.rect(x, 4, 2, 2, ink);
      break;
    case "alert":
      b.rect(7, 2, 2, 4, P.crimson[2]!);
      b.rect(7, 7, 2, 1, P.crimson[2]!);
      break;
    case "question":
      b.rect(6, 2, 4, 1, ink);
      b.set(10, 3, ink);
      b.set(9, 4, ink);
      b.set(8, 5, ink);
      b.set(8, 7, ink);
      break;
    case "heart":
      b.rect(4, 3, 3, 2, P.crimson[3]!);
      b.rect(8, 3, 3, 2, P.crimson[3]!);
      b.rect(5, 5, 5, 1, P.crimson[3]!);
      b.rect(6, 6, 3, 1, P.crimson[3]!);
      b.set(7, 7, P.crimson[3]!);
      b.set(7, 4, P.crimson[3]!);
      break;
    case "note":
      b.vline(9, 2, 6, ink);
      b.rect(6, 6, 3, 2, ink);
      b.rect(10, 2, 2, 1, ink);
      break;
    case "scroll":
      b.rect(4, 3, 7, 5, P.paper[3]!);
      b.rect(3, 2, 2, 7, P.paper[2]!);
      b.rect(10, 2, 2, 7, P.paper[2]!);
      b.hline(5, 9, 5, P.paper[0]!);
      break;
    case "sword":
      b.line(4, 7, 9, 2, P.iron[3]!);
      b.line(5, 7, 10, 2, P.iron[5]!);
      b.rect(4, 6, 2, 2, P.brass[3]!);
      break;
  }
  b.outline(ink);
  return { buf: b, ax: 6, ay: 13 };
}

/**
 * The busy marker (Requirement 36.5): a tiny wall calendar, binder rings over a crimson
 * header and a grid of days, like the Almanac's icon. Anchored at its bottom-right corner.
 */
export function busyBadge(): Art {
  const b = new PixelBuffer(12, 12);
  b.rect(1, 2, 10, 9, P.paper[4]!);
  b.vline(10, 3, 10, P.paper[2]!);
  b.hline(1, 10, 10, P.paper[2]!);
  b.rect(1, 2, 10, 3, P.crimson[3]!);
  b.hline(1, 10, 2, P.crimson[4]!);
  for (let row = 0; row < 2; row++) for (let col = 0; col < 3; col++) b.rect(2 + col * 3, 6 + row * 2, 2, 1, row === 0 && col === 1 ? P.crimson[2]! : P.paper[1]!);
  for (const x of [3, 8]) b.vline(x, 1, 3, P.iron[4]!);
  b.outline(P.ink);
  return { buf: b, ax: 11, ay: 11 };
}

/** Soft blob shadow under characters. */
export function shadow(w: number): Art {
  const h = Math.max(3, Math.round(w * 0.42));
  const b = new PixelBuffer(w, h);
  b.ellipse(0, 0, w, h, P.ink);
  return { buf: b, ax: Math.floor(w / 2), ay: Math.floor(h / 2) };
}

/** A pulsing selection ring drawn on the floor under the target. */
export function ring(frame: number): Art {
  const b = new PixelBuffer(28, 14);
  b.ring(0, 0, 28, 14, P.gold[4]!);
  if (frame % 2) b.ring(2, 1, 24, 12, P.gold[2]!);
  return { buf: b, ax: 14, ay: 7 };
}

/** The "this is you" arrow that bobs over the player's head. */
export function heroArrow(): Art {
  const b = new PixelBuffer(9, 7);
  b.poly(
    [
      [0, 0],
      [9, 0],
      [4.5, 6.5],
    ],
    P.green[3]!,
  );
  b.hline(1, 7, 0, P.green[4]!);
  b.hline(2, 6, 1, P.green[4]!);
  b.outline(P.ink);
  return { buf: b, ax: 5, ay: 8 };
}

/**
 * The ring under your character while you drag it (Requirement 61.5): wide and bright green,
 * two frames so it pulses.
 */
export function grabRing(frame: number): Art {
  const b = new PixelBuffer(44, 22);
  b.ring(0, 0, 44, 22, P.green[4]!);
  b.ring(1, 1, 42, 20, P.green[4]!);
  b.ring(2, 2, 40, 18, P.green[3]!);
  if (frame % 2) {
    b.ring(6, 3, 32, 16, P.green[3]!);
    b.ring(7, 4, 30, 14, P.green[2]!);
  }
  return { buf: b, ax: 22, ay: 11 };
}

/** The ring painted on the floor under the player. */
export function heroRing(): Art {
  const b = new PixelBuffer(22, 11);
  b.ring(0, 0, 22, 11, P.green[3]!);
  b.ring(1, 1, 20, 9, P.green[1]!);
  return { buf: b, ax: 11, ay: 5 };
}

/**
 * The click-to-walk marker: a flat ring on the floor where the walk ends, gold when it is
 * the spot you clicked, red-orange when it is the nearest reachable stand-in. `big` is the
 * first frame, so the marker lands with a little pop.
 */
export function walkMarker(exact: boolean, big: boolean): Art {
  const r = exact ? P.gold : P.crimson;
  const w = big ? 18 : 14;
  const h = big ? 9 : 7;
  const b = new PixelBuffer(w, h);
  b.ring(0, 0, w, h, r[4]!);
  if (!big) {
    b.ring(3, 2, w - 6, h - 4, r[2]!);
    b.put(w / 2 - 1, h / 2 - 1, r[4]!);
    b.put(w / 2, h / 2 - 1, r[4]!);
  }
  return { buf: b, ax: w / 2, ay: h / 2 };
}

/** Radial light texture (smooth; used with linear filtering in the lightmap). */
export function lightTexture(size = 128): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.25, "rgba(255,255,255,0.75)");
  g.addColorStop(0.55, "rgba(255,255,255,0.3)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}

/** A soft fog puff for haunted Rooms and the forest. */
export function fogTexture(size = 64): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size / 2;
  const ctx = c.getContext("2d")!;
  ctx.scale(1, 0.5);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,255,255,0.9)");
  g.addColorStop(0.6, "rgba(255,255,255,0.35)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}
