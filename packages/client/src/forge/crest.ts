import { A, pick, type C } from "./color.ts";
import { hash3 } from "./noise.ts";
import { P } from "./palette.ts";
import { PixelBuffer } from "./pixel.ts";

/**
 * The RepoRealm favicon: a 32 × 32 reduction of the logo (forge/logo.ts) to what still reads
 * at tab-icon size: a plank board in an iron frame, a gold-rimmed shield, two gold towers, a
 * sword, and a gem. Also holds drawing helpers the logo shares.
 */

type Pt = [number, number];

/** Distance (in 4-neighbour steps) from each opaque pixel to the nearest transparent one. */
export function edgeDistance(b: PixelBuffer, max: number): Int16Array {
  const d = new Int16Array(b.w * b.h).fill(-1);
  let front: number[] = [];
  for (let y = 0; y < b.h; y++)
    for (let x = 0; x < b.w; x++) {
      if (!b.opaque(x, y)) continue;
      if (!b.opaque(x - 1, y) || !b.opaque(x + 1, y) || !b.opaque(x, y - 1) || !b.opaque(x, y + 1)) {
        d[y * b.w + x] = 0;
        front.push(y * b.w + x);
      }
    }
  for (let k = 1; k <= max && front.length; k++) {
    const next: number[] = [];
    for (const i of front) {
      const x = i % b.w;
      const y = (i / b.w) | 0;
      for (const [nx, ny] of [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ] as Pt[]) {
        const j = ny * b.w + nx;
        if (b.opaque(nx, ny) && d[j] === -1) {
          d[j] = k;
          next.push(j);
        }
      }
    }
    front = next;
  }
  // Anything deeper than `max` counts as `max + 1` (the interior).
  for (let i = 0; i < d.length; i++) if (d[i] === -1 && A(b.data[i]!) > 0) d[i] = max + 1;
  return d;
}

/** Points of a heater shield: flat top, straight sides, curving to a point. */
export function heater(x0: number, y0: number, x1: number, y1: number, shoulder: number): Pt[] {
  const cx = (x0 + x1) / 2;
  const pts: Pt[] = [
    [x0, y0],
    [x1, y0],
    [x1, shoulder],
  ];
  const n = 10;
  for (let k = 1; k <= n; k++) {
    const t = k / n;
    // Quadratic curve from the right shoulder to the point, control under the shoulder.
    const u = 1 - t;
    pts.push([u * u * x1 + 2 * u * t * x1 + t * t * cx, u * u * shoulder + 2 * u * t * y1 + t * t * y1]);
  }
  for (let k = n - 1; k >= 1; k--) {
    const t = k / n;
    const u = 1 - t;
    pts.push([u * u * x0 + 2 * u * t * x0 + t * t * cx, u * u * shoulder + 2 * u * t * y1 + t * t * y1]);
  }
  pts.push([x0, shoulder]);
  return pts;
}

/** A sword on a 1:2 diagonal, hilt at (x, y), pointing down-right. */
function sword(b: PixelBuffer, x: number, y: number, len: number, guard: number): void {
  // Blade: three pixels across, bright edge on the lit side.
  for (let k = 0; k < len; k++) {
    const by = y + 6 + k;
    const bx = x + Math.floor((6 + k) / 2);
    const taper = len - k;
    if (taper <= 2) {
      b.put(bx, by, P.iron[4]!);
      continue;
    }
    b.put(bx - 1, by, P.iron[5]!);
    b.put(bx, by, P.iron[4]!);
    b.put(bx + 1, by, P.iron[2]!);
    // Fuller: a dark groove down the middle of the upper blade.
    if (k > 1 && k < len * 0.6 && k % 2 === 0) b.put(bx, by, P.iron[3]!);
  }
  // Crossguard, perpendicular to the blade (direction (2, -1)).
  const gx = x + 3;
  const gy = y + 5;
  for (let s = -guard; s <= guard; s++) {
    const px = gx + Math.round(s * 0.9);
    const py = gy - Math.round(s * 0.45);
    b.put(px, py, pick(P.gold, s < 0 ? 4.5 : 3));
    b.put(px, py + 1, pick(P.gold, 2));
  }
  // Grip (leather) and pommel.
  for (let k = 0; k < 4; k++) {
    const px = x + Math.floor((2 + k) / 2);
    b.put(px, y + 1 + k, k % 2 ? P.crimson[1]! : P.crimson[2]!);
    b.put(px + 1, y + 1 + k, P.crimson[0]!);
  }
  b.rect(x - 1, y - 2, 3, 3, P.gold[3]!);
  b.put(x - 1, y - 2, P.gold[5]!);
  b.put(x + 1, y, P.gold[2]!);
}

/** The board: vertical planks in an iron frame with brass rivets. */
function board(shape: Pt[], w: number, h: number, frame: number, rivetStep: number): PixelBuffer {
  const b = new PixelBuffer(w, h);
  b.poly(shape, P.ink);
  const d = edgeDistance(b, frame + 2);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const e = d[y * w + x]!;
      if (e < 0) continue;
      let c: C;
      if (e < frame) {
        // Iron band, lit along the top and left.
        const lit = x + y < (w + h) / 2 ? 1 : 0;
        c = pick(P.iron, e === 0 ? 2 + lit : e === frame - 1 ? 0.6 : 1.6 + lit * 0.8);
      } else if (e === frame) c = P.darkWood[0]!;
      else {
        const plank = Math.floor((x - 1) / 7);
        const seam = (x - 1) % 7 === 0;
        let idx = 2.2 + (hash3(plank, 0, 41) - 0.5) * 0.9;
        if (seam) idx = 0.4;
        else if ((x - 1) % 7 === 1) idx += 0.7;
        if (!seam && hash3(x, y >> 2, plank) > 0.86) idx -= 0.7;
        if (!seam && hash3(x, y, 43) > 0.97) idx += 0.6;
        if (e === frame + 1) idx -= 0.6;
        c = pick(P.wood, idx);
      }
      b.put(x, y, c);
    }
  // Brass rivets along the frame.
  if (rivetStep > 0) {
    const m = Math.floor(frame / 2);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (d[y * w + x] !== m) continue;
        if ((x % rivetStep === Math.floor(rivetStep / 2) && (y < h / 2 ? y < frame + 1 : y > h - frame - 2)) || (y % rivetStep === Math.floor(rivetStep / 2) && (x < frame + 1 || x > w - frame - 2))) {
          b.put(x, y, P.brass[3]!);
          b.put(x - 1, y - 1, P.brass[4]!);
          b.put(x - 1, y, P.brass[2]!);
          b.put(x, y - 1, P.brass[4]!);
        }
      }
  }
  return b;
}

/** Fill a shape with a material function, then outline it. */
export function layer(w: number, h: number, draw: (b: PixelBuffer) => void, outline = true): PixelBuffer {
  const b = new PixelBuffer(w, h);
  draw(b);
  return outline ? b.outline(P.ink) : b;
}

/** The 32 × 32 favicon. */
export function crestIcon(): PixelBuffer {
  const S = 32;
  const out = new PixelBuffer(S, S);
  out.blit(
    board(
      [
        [0, 3],
        [3, 0],
        [29, 0],
        [32, 3],
        [32, 29],
        [29, 32],
        [3, 32],
        [0, 29],
      ],
      S,
      S,
      2,
      0,
    ),
    0,
    0,
  );
  const shield = layer(S, S, (b) => {
    b.poly(heater(4, 4, 28, 30, 18), P.gold[3]!);
    const d = edgeDistance(b, 2);
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const e = d[y * S + x]!;
        if (e < 0) continue;
        if (e === 0) b.put(x, y, pick(P.gold, y < 6 || (x < 16 && y < 22) ? 5 : 2.6));
        else b.put(x, y, pick(P.darkWood, e === 1 ? 0.3 : 1.2));
      }
  });
  out.blit(shield, 0, 0);
  // Sword behind the keep.
  out.blit(
    layer(S, S, (b) => sword(b, 8, 8, 10, 3)),
    0,
    0,
  );
  // Side tower, then the main tower in front, each with its own outline so they read apart.
  const t = (left: number, w: number, top: number, base: number) =>
    layer(S, S, (b) => {
      for (let y = top; y < base; y++)
        for (let x = left; x < left + w; x++) {
          if (y < top + 2 && (x - left) % 2 === 1 && x < left + w - 1) continue;
          const u = x - left;
          b.put(x, y, pick(P.gold, u === 0 ? 4.8 : u >= w - 2 ? 2.2 : 3.4));
        }
    });
  out.blit(t(21, 5, 11, 25), 0, 0);
  const main = t(13, 7, 7, 25);
  main.rect(16, 11, 1, 3, P.fire[4]!);
  main.rect(15, 21, 3, 4, P.darkWood[1]!);
  out.blit(main, 0, 0);
  // One gem, the git-commit motif.
  const g = layer(S, S, (b) => {
    b.rect(7, 19, 3, 3, P.green[3]!);
    b.put(7, 19, P.glint);
    b.put(9, 21, P.green[1]!);
  });
  out.blit(g, 0, 0);
  return out;
}

/** Nearest-neighbour upscale, so small art stays crisp where the browser would blur it. */
export function upscale(src: PixelBuffer, k: number): PixelBuffer {
  const out = new PixelBuffer(src.w * k, src.h * k);
  for (let y = 0; y < out.h; y++) for (let x = 0; x < out.w; x++) out.data[y * out.w + x] = src.data[Math.floor(y / k) * src.w + Math.floor(x / k)]!;
  return out;
}
