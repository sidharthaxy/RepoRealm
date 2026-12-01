import { A, pick, type C, type Ramp } from "./color.ts";
import { hash3 } from "./noise.ts";
import { P } from "./palette.ts";
import { PixelBuffer } from "./pixel.ts";

/**
 * The RepoRealm crest: a plank board in an iron frame, a gold-rimmed shield holding two
 * gold towers, a sword, a git-branch vine set with gems, and a green griffin escutcheon,
 * over a wooden "RepoRealm" ribbon. Drawn by code like every other sprite; light from the
 * upper left, one-pixel ink outline on every part.
 */

type Pt = [number, number];

/** Rows of a glyph: "X" is ink-filled, anything else is empty. Baseline under row 6. */
const GLYPHS: Record<string, string[]> = {
  R: ["XXXX.", "XX.XX", "XX.XX", "XXXX.", "XX.XX", "XX.XX", "XX.XX", ".....", "....."],
  e: ["....", "....", ".XX.", "XX.X", "XXXX", "XX..", ".XXX", "....", "...."],
  p: ["....", "....", "XXX.", "XX.X", "XX.X", "XX.X", "XXX.", "XX..", "XX.."],
  o: ["....", "....", ".XX.", "XX.X", "XX.X", "XX.X", ".XX.", "....", "...."],
  a: ["....", "....", "XXX.", "...X", ".XXX", "XX.X", ".XXX", "....", "...."],
  l: ["XX", "XX", "XX", "XX", "XX", "XX", "XX", "..", ".."],
  m: ["......", "......", "XXXXX.", "XX.X.X", "XX.X.X", "XX.X.X", "XX.X.X", "......", "......"],
};

/** A small rampant griffin (wing up, beak left), 11 × 12. */
const GRIFFIN = [
  "....XX.....", //
  "...XXXX..X.",
  ".XXXX.X.XX.",
  "..XXX..XXXX",
  "...XXXXXXX.",
  "..XXXXXXXX.",
  ".X.XXXXXX..",
  "X..XXXXX...",
  "...XXXXXX..",
  "...XX..XX..",
  "..XX....XX.",
  ".........X.",
];

/** Gold pixel lettering with an ink outline. */
export function crestText(text: string): PixelBuffer {
  let w = 0;
  for (const ch of text) w += (GLYPHS[ch]?.[0]?.length ?? 3) + 1;
  const b = new PixelBuffer(w + 1, 11);
  let x = 1;
  for (const ch of text) {
    const rows = GLYPHS[ch];
    if (!rows) {
      x += 4;
      continue;
    }
    rows.forEach((row, y) => {
      for (let i = 0; i < row.length; i++) {
        if (row[i] !== "X") continue;
        // Bright on top, deeper towards the baseline, a glint on the upper-left of stems.
        const idx = y <= 1 ? 5 : y <= 3 ? 4 : y <= 5 ? 3.4 : 2.8;
        b.put(x + i, y + 1, pick(P.gold, idx));
      }
    });
    x += rows[0]!.length + 1;
  }
  return b.outline(P.ink, true);
}

/** Distance (in 4-neighbour steps) from each opaque pixel to the nearest transparent one. */
function edgeDistance(b: PixelBuffer, max: number): Int16Array {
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
function heater(x0: number, y0: number, x1: number, y1: number, shoulder: number): Pt[] {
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

/** A gem: a faceted 3 × 3 stone with a glint, set in a brass collet. */
function gem(b: PixelBuffer, x: number, y: number, r: Ramp): void {
  b.rect(x - 2, y - 2, 5, 5, P.brass[1]!);
  b.put(x - 2, y - 2, 0);
  b.put(x + 2, y - 2, 0);
  b.put(x - 2, y + 2, 0);
  b.put(x + 2, y + 2, 0);
  b.rect(x - 1, y - 1, 3, 3, pick(r, 2));
  b.put(x + 1, y + 1, pick(r, 1));
  b.put(x, y, pick(r, 3));
  b.put(x - 1, y - 1, P.glint);
}

/** Two gold towers joined by a curtain wall, with a lit window and a dark gate. */
function towers(b: PixelBuffer, x: number, base: number, tall: number, scale: 1 | 2): void {
  const goldBody = (px: number, py: number, left: number, w: number, top: number) => {
    const u = px - left;
    let idx = 3.2;
    if (u === 0) idx = 4.6;
    else if (u >= w - Math.max(2, Math.round(w * 0.28))) idx = 2.1;
    // Coursed masonry: a mortar line every 4 rows, joints offset per course.
    if (scale === 2) {
      const course = Math.floor((py - top) / 4);
      if ((py - top) % 4 === 3) idx -= 0.9;
      else if ((u + (course % 2) * 3) % 6 === 5) idx -= 0.7;
    }
    return pick(P.gold, idx + (hash3(px, py, 31) > 0.93 ? 0.5 : 0));
  };
  const tower = (left: number, w: number, top: number) => {
    const merlon = scale === 2 ? 3 : 2;
    for (let py = top; py < base; py++)
      for (let px = left; px < left + w; px++) {
        // Crenellations: merlons and gaps across the top.
        if (py < top + merlon) {
          const m = Math.floor((px - left) / merlon);
          if (m % 2 === 1 && px < left + w - 1) continue;
        }
        b.put(px, py, goldBody(px, py, left, w, top));
      }
    // A cornice under the battlements.
    for (let px = left - 1; px <= left + w; px++) b.put(px, top + merlon, pick(P.gold, px === left - 1 ? 5 : 4));
  };
  if (scale === 2) {
    const mainW = 13;
    const sideW = 9;
    const sideX = x + mainW + 3;
    // Curtain wall between the towers.
    tower(x + mainW - 1, sideW, base - 16);
    tower(sideX, sideW, tall + 9);
    tower(x, mainW, tall);
    // Window: an arched slit glowing with hearth light.
    const wx = x + 5;
    const wy = tall + 9;
    b.rect(wx, wy + 1, 3, 6, P.fire[3]!);
    b.hline(wx + 1, wx + 1, wy, P.fire[3]!);
    b.vline(wx + 1, wy + 2, wy + 5, P.fire[4]!);
    b.put(wx + 1, wy + 1, P.fire[5]!);
    // A second, smaller window on the side tower.
    b.rect(sideX + 4, tall + 16, 2, 4, P.fire[2]!);
    b.put(sideX + 4, tall + 16, P.fire[4]!);
    // Gate.
    b.rect(x + 4, base - 7, 5, 7, P.darkWood[1]!);
    b.hline(x + 5, x + 7, base - 8, P.darkWood[1]!);
    b.vline(x + 6, base - 7, base - 1, P.darkWood[2]!);
    for (let py = base - 6; py < base; py += 2) b.hline(x + 4, x + 8, py, P.darkWood[0]!);
  } else {
    tower(x + 6, 5, tall + 5);
    tower(x, 7, tall);
    b.rect(x + 3, tall + 5, 1, 2, P.fire[4]!);
  }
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
function layer(w: number, h: number, draw: (b: PixelBuffer) => void, outline = true): PixelBuffer {
  const b = new PixelBuffer(w, h);
  draw(b);
  return outline ? b.outline(P.ink) : b;
}

/** The full crest with the "RepoRealm" ribbon: 80 × 88. Use it on the loading screen. */
export function crest(): PixelBuffer {
  const W = 80;
  const H = 88;
  const out = new PixelBuffer(W, H);

  // Board with clipped corners.
  out.blit(
    board(
      [
        [6, 5],
        [11, 0],
        [69, 0],
        [74, 5],
        [74, 70],
        [69, 75],
        [11, 75],
        [6, 70],
      ],
      W,
      H,
      4,
      10,
    ),
    0,
    0,
  );

  // The shield: gold rim, dark field.
  const shieldPts = heater(14, 8, 66, 70, 44);
  const shield = layer(W, H, (b) => {
    b.poly(shieldPts, P.gold[3]!);
    const d = edgeDistance(b, 4);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const e = d[y * W + x]!;
        if (e < 0) continue;
        const lit = y < 11 || (x < 40 && y < 50);
        if (e === 0) b.put(x, y, pick(P.gold, lit ? 5 : 2.4));
        else if (e === 1) b.put(x, y, pick(P.gold, lit ? 3.8 : 2.8));
        else if (e === 2) b.put(x, y, P.gold[1]!);
        else {
          let idx = 1.1 + (hash3(x >> 1, y >> 1, 51) > 0.85 ? 0.35 : 0);
          if (e === 3) idx = 0.3;
          b.put(x, y, pick(P.darkWood, idx));
        }
      }
  });
  // A soft drop shadow down-right of the shield onto the planks.
  out.blit(shield, 1, 1, false, () => 0x80100a08);
  out.blit(shield, 0, 0);

  // Git-branch vine: a main line and a branch that forks and merges back, gems at commits.
  const vine = layer(W, H, (b) => {
    const iron = P.brass[2]!;
    const lit = P.brass[4]!;
    const run = (pts: Pt[]) => {
      for (let k = 0; k + 1 < pts.length; k++) {
        const [x0, y0] = pts[k]!;
        const [x1, y1] = pts[k + 1]!;
        b.line(x0, y0, x1, y1, iron);
        b.line(x0 - 1, y0, x1 - 1, y1, lit);
      }
    };
    // Main branch, straight up the left of the field.
    run([
      [22, 62],
      [22, 28],
    ]);
    // A feature branch: forks off, carries two commits, merges back.
    run([
      [22, 54],
      [27, 49],
      [27, 39],
      [22, 34],
    ]);
    gem(b, 22, 58, P.green);
    gem(b, 22, 44, P.green);
    gem(b, 22, 30, P.green);
    gem(b, 27, 47, P.autumn.slice(2));
    gem(b, 27, 40, P.autumn.slice(2));
  });

  const blade = layer(W, H, (b) => sword(b, 22, 12, 38, 6));
  const keep = layer(W, H, (b) => towers(b, 33, 60, 11, 2));

  // Escutcheon: a small green shield with a gold griffin.
  const esc = layer(W, H, (b) => {
    const pts = heater(49, 41, 64, 64, 54);
    b.poly(pts, P.gold[3]!);
    const d = edgeDistance(b, 2);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const e = d[y * W + x]!;
        if (e < 0) continue;
        if (e === 0) b.put(x, y, pick(P.gold, x < 56 || y < 43 ? 4.6 : 2.6));
        else b.put(x, y, pick(P.green, (x < 53 && y < 50 ? 2.6 : 2) + (e === 1 && (x > 61 || y > 60) ? -0.8 : 0)));
      }
    GRIFFIN.forEach((row, gy) => {
      for (let i = 0; i < row.length; i++) if (row[i] === "X") b.put(51 + i, 43 + gy, pick(P.gold, gy < 3 ? 4.6 : gy < 7 ? 3.6 : 3));
    });
  });

  out.blit(vine, 0, 0);
  out.blit(blade, 0, 0);
  out.blit(keep, 0, 0);
  out.blit(esc, 1, 1, false, () => 0x80100a08);
  out.blit(esc, 0, 0);

  // Ribbon across the foot of the board.
  const text = crestText("RepoRealm");
  const bandW = text.w + 8;
  const bx = Math.floor((W - bandW) / 2);
  const by = 68;
  const bh = 14;
  const ribbon = layer(W, H, (b) => {
    // Tails folded behind the band, notched like a swallowtail.
    const tail = (x0: number, dir: 1 | -1) => {
      const xe = x0 + dir * 9;
      b.poly(
        [
          [x0, by + 4],
          [xe, by + 4],
          [xe + dir * -4, by + 4 + (bh + 2) / 2],
          [xe, by + bh + 4],
          [x0, by + bh + 4],
        ],
        P.wood[1]!,
      );
      // The fold where the tail meets the band.
      b.poly(
        [
          [x0, by + bh],
          [x0 + dir * 4, by + bh + 4],
          [x0, by + bh + 4],
        ],
        P.darkWood[1]!,
      );
    };
    tail(bx + 2, -1);
    tail(bx + bandW - 3, 1);
    for (let y = by; y < by + bh; y++)
      for (let x = bx; x < bx + bandW; x++) {
        let idx = 2.6;
        if (y === by) idx = 4.4;
        else if (y === by + 1) idx = 3.4;
        else if (y >= by + bh - 2) idx = 1.2;
        if (hash3(x >> 2, y, 61) > 0.82) idx -= 0.4;
        b.put(x, y, pick(P.wood, idx));
      }
    // Slight curl: the band's ends dip one pixel lower than its middle.
    for (let x = bx; x < bx + bandW; x++) {
      const end = x < bx + 4 || x >= bx + bandW - 4;
      if (end) b.put(x, by + bh, pick(P.wood, 1));
    }
  });
  out.blit(ribbon, 0, 0);
  out.blit(text, Math.floor((W - text.w) / 2), by + 2);
  return out;
}

/** The crest reduced to a 32 × 32 icon (no ribbon) for the favicon and small badges. */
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
