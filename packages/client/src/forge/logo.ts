import { pick, type C, type Ramp } from "./color.ts";
import { edgeDistance, layer } from "./crest.ts";
import { hash3, vnoise } from "./noise.ts";
import { P } from "./palette.ts";
import { PixelBuffer } from "./pixel.ts";

/**
 * The RepoRealm logo, drawn by code like every other sprite (160 × 172):
 * a plank board in a moulded wooden frame with brass rivets; an iron-rimmed shield holding
 * two gold towers over a gold blade, an iron sword, and curling iron vines set with gems;
 * a green escutcheon with a gold griffin; and a wooden ribbon lettered "RepoRealm" in
 * blackletter. Light comes from the upper left; every part gets a one-pixel ink outline.
 */

export const LOGO_W = 160;
export const LOGO_H = 172;

type Pt = [number, number];

const SHADOW = 0x8a0a0608;

/** Blackletter glyphs. Rows 0–12 sit on the baseline at row 12; descenders run to row 15. */
const BLACKLETTER: Record<string, { rows: string[]; top: number; kern?: number }> = {
  R: {
    top: 0,
    kern: -2,
    rows: [
      ".XXXXXXX..", //
      "XX.XX..XX.",
      "X..XX...XX",
      "...XX...XX",
      "...XX..XX.",
      "...XXXXX..",
      "...XX.XX..",
      "...XX..XX.",
      "...XX..XX.",
      "...XX...XX",
      "...XX...XX",
      "..XXX....X",
      ".XXXX....X",
    ],
  },
  e: {
    top: 4,
    rows: [
      "..XXX..", //
      ".XX.XX.",
      "XX...X.",
      "XX..XX.",
      "XXXXX..",
      "XX.....",
      "XX....X",
      ".XX..X.",
      "..XXX..",
    ],
  },
  p: {
    top: 4,
    rows: [
      "X.XXXX..", //
      "XXX..XX.",
      ".XX...XX",
      ".XX...XX",
      ".XX...XX",
      ".XX...XX",
      ".XX..XX.",
      ".XXXXX..",
      ".XX.....",
      ".XX.....",
      ".XX.....",
      "XXXX....",
    ],
  },
  o: {
    top: 4,
    rows: [
      "..XXX..", //
      ".XX.XX.",
      "XX...XX",
      "XX...XX",
      "XX...XX",
      "XX...XX",
      "XX...XX",
      ".XX.XX.",
      "..XXX..",
    ],
  },
  a: {
    top: 4,
    rows: [
      ".XXXX..", //
      "X...XX.",
      "....XX.",
      "..XXXX.",
      ".XX.XX.",
      "XX..XX.",
      "XX..XX.",
      "XX.XXX.",
      ".XX.XXX",
    ],
  },
  l: {
    top: 0,
    rows: [".XX..", "XXX..", ".XX..", ".XX..", ".XX..", ".XX..", ".XX..", ".XX..", ".XX..", ".XX..", ".XX..", ".XX.X", "..XX."],
  },
  m: {
    top: 4,
    rows: [
      "X.XX..XX...", //
      "XXXXXXXXX..",
      ".XX..XX.XX.",
      ".XX..XX.XX.",
      ".XX..XX.XX.",
      ".XX..XX.XX.",
      ".XX..XX.XX.",
      ".XX..XX.XX.",
      "XXX.XXX.XXX",
    ],
  },
};

/** The griffin: rampant, beak to the left, wings raised behind. "X" body, "w" wing, "e" eye. */
const GRIFFIN = [
  "..............w..w..w.", //
  ".............ww.ww.ww.",
  "............wwwwwwwww.",
  "....XXX....wwwwwwwww..",
  "...XeXXX..wwwwwwwww...",
  "..XXXXXXX.wwwwwwww....",
  ".XX.XXXXX.wwwwwww.....",
  "XXX.XXXXXXwwwwww......",
  "X....XXXXXXwww........",
  ".....XXXXXXXX.........",
  "..X..XXXXXXXX.........",
  ".XXX.XXXXXXXX.........",
  "X.X..XXXXXXXXX........",
  "....XXXXXXXXXX........",
  "...XXXXXXXXXXX........",
  "...XXXXXXXXXXX......X.",
  "....XXXXXXXXX......X..",
  ".....XXX..XXX.....X...",
  "....XXX....XXX...XX...",
  "...XXX......XX..XX....",
  "..XX........XXXXX.....",
  ".XXX.......XXX........",
];

/** Lettering in gold blackletter with an ink outline. */
export function blackletter(text: string): PixelBuffer {
  let w = 2;
  for (const ch of text) w += (BLACKLETTER[ch]?.rows[0]?.length ?? 4) + 1;
  const b = new PixelBuffer(w + 1, 19);
  let x = 2;
  let first = true;
  for (const ch of text) {
    const g = BLACKLETTER[ch];
    if (!g) {
      x += 5;
      continue;
    }
    if (!first) x += g.kern ?? 0;
    first = false;
    g.rows.forEach((row, r) => {
      const y = g.top + r;
      for (let i = 0; i < row.length; i++) {
        if (row[i] !== "X") continue;
        // Bright on top, deeper toward the baseline, like gilded letters lit from above.
        const idx = y <= 3 ? 5 : y <= 6 ? 4.4 : y <= 9 ? 3.6 : y <= 12 ? 3 : 2.4;
        b.put(x + i, y + 2, pick(P.gold, idx));
      }
    });
    x += g.rows[0]!.length + 1;
  }
  // A one-pixel glint on the upper-left edge of each stroke.
  const src = b.data.slice();
  for (let y = 1; y < b.h; y++)
    for (let x2 = 1; x2 < b.w; x2++) {
      if (!src[y * b.w + x2]) continue;
      if (!src[(y - 1) * b.w + x2] && !src[y * b.w + x2 - 1]) b.put(x2, y, P.gold[5]!);
    }
  return b.outline(P.ink, true);
}

/** Distance from (px, py) to the segment a–b, and how far along it (0–1) the nearest point lies. */
function seg(px: number, py: number, a: Pt, b: Pt): { d: number; t: number; side: number } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / len2));
  const cx = a[0] + dx * t;
  const cy = a[1] + dy * t;
  // Which side of the line the point is on (negative: left of the direction a → b).
  const side = (dx * (py - a[1]) - dy * (px - a[0])) / Math.sqrt(len2);
  return { d: Math.hypot(px - cx, py - cy), t, side };
}

/** Points along a cubic Bézier. */
function bezier(p0: Pt, p1: Pt, p2: Pt, p3: Pt, n = 40): Pt[] {
  const out: Pt[] = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const u = 1 - t;
    out.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]);
  }
  return out;
}

/** The board: vertical planks with grain inside a moulded wooden frame, brass rivets on the frame. */
function board(): PixelBuffer {
  const W = LOGO_W;
  const H = LOGO_H;
  const b = new PixelBuffer(W, H);
  const c = 16;
  b.poly(
    [
      [c, 0],
      [W - c, 0],
      [W, c],
      [W, H - c],
      [W - c, H],
      [c, H],
      [0, H - c],
      [0, c],
    ],
    P.ink,
  );
  const F = 9;
  const d = edgeDistance(b, F + 3);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const e = d[y * W + x]!;
      if (e < 0) continue;
      // Which way this part of the frame faces: top and left catch the light.
      const lit = x - y * 0.93 < W / 2 - (H * 0.93) / 2 ? 1 : 0;
      const topLeft = y < F + 1 || x < F + 1 ? (x + y < W ? 1 : 0) : 0;
      const faceLit = lit || topLeft ? 1 : 0;
      let col: C;
      if (e === 0) col = P.ink;
      else if (e <= 2) col = pick(P.wood, faceLit ? 4.6 - e * 0.5 : 1.4);
      else if (e <= F - 3) {
        // Frame face, with grain running along the frame.
        const along = y < F + 1 || y > H - F - 2 ? x : y;
        const g = vnoise(along * 0.18, e * 0.9, 71);
        col = pick(P.wood, 2.3 + (g - 0.5) * 1.4 + (faceLit ? 0.4 : -0.3));
      } else if (e <= F - 1) col = pick(P.darkWood, faceLit ? 1 : 3.4);
      else if (e === F) col = P.ink;
      else {
        // Planks.
        const px = x - F;
        const plank = Math.floor(px / 24);
        const u = px % 24;
        if (u === 0) col = P.darkWood[0]!;
        else {
          const g = vnoise(x * 0.9 + plank * 13, y * 0.06, 33 + plank);
          const streak = vnoise(x * 2.1, y * 0.03, 90 + plank);
          let idx = 2 + (hash3(plank, 1, 40) - 0.5) * 0.8 + (g - 0.5) * 1.6 + (streak > 0.72 ? -0.8 : 0);
          if (u === 1) idx += 0.8;
          if (u === 23) idx -= 0.7;
          if (e <= F + 2) idx -= 0.9; // inner shadow under the frame
          // Knots.
          const kx = plank * 24 + 6 + Math.floor(hash3(plank, 2, 41) * 12) + F;
          const ky = 20 + Math.floor(hash3(plank, 3, 42) * 120);
          const kd = Math.hypot((x - kx) * 1.6, y - ky);
          if (kd < 3.2) idx = kd < 1.4 ? 0.3 : 1;
          col = pick(P.wood, idx);
        }
      }
      b.put(x, y, col);
    }
  // A joint in the top rail, as in a real frame.
  for (let y = 1; y < F; y++) b.put(116, y, P.darkWood[0]!);
  // Brass rivets.
  const rivet = (x: number, y: number) => {
    b.put(x + 1, y + 1, P.darkWood[0]!);
    b.put(x + 2, y + 1, P.darkWood[0]!);
    b.put(x + 1, y + 2, P.darkWood[0]!);
    b.rect(x - 1, y - 1, 2, 2, P.brass[3]!);
    b.put(x - 1, y - 1, P.brass[4]!);
    b.put(x, y, P.brass[1]!);
    b.put(x + 1, y, P.darkWood[1]!);
    b.put(x, y + 1, P.darkWood[1]!);
  };
  const m = 4;
  for (const x of [26, 80, 134]) {
    rivet(x, m);
    rivet(x, H - m - 1);
  }
  for (const y of [26, 56, 86, 116, 146]) {
    rivet(m, y);
    rivet(W - m - 1, y);
  }
  return b;
}

/** The shield behind the emblem: an iron rim with a bronze edge around a dark field. */
function shieldShape(): Pt[] {
  const pts: Pt[] = [];
  // Top edge: shoulders rising toward the middle in a shallow ogee.
  for (let k = 0; k <= 20; k++) {
    const t = k / 20;
    const x = 26 + t * 112;
    const y = 30 - Math.sin(t * Math.PI) * 8 + Math.sin(t * Math.PI * 2) * 1.5;
    pts.push([x, y]);
  }
  // Right side down, then curving to the point.
  for (const p of bezier([138, 30], [140, 70], [128, 110], [80, 136], 24)) pts.push(p);
  for (const p of bezier([80, 136], [32, 110], [22, 70], [26, 30], 24)) pts.push(p);
  return pts;
}

function shield(): PixelBuffer {
  return layer(LOGO_W, LOGO_H, (b) => {
    b.poly(shieldShape(), P.iron[3]!);
    const d = edgeDistance(b, 6);
    for (let y = 0; y < LOGO_H; y++)
      for (let x = 0; x < LOGO_W; x++) {
        const e = d[y * LOGO_W + x]!;
        if (e < 0) continue;
        const lit = x < 80 || y < 30;
        let col: C;
        if (e === 0) col = pick(P.brass, lit ? 3 : 1.4);
        else if (e === 1) col = pick(P.brass, lit ? 2 : 1);
        else if (e === 2) col = P.ink;
        else if (e === 3) col = pick(P.iron, lit ? 4.4 : 2.4);
        else if (e === 4) col = pick(P.iron, lit ? 3.2 : 1.8);
        else if (e === 5) col = P.ink;
        else col = pick(P.darkWood, 0.6 + (vnoise(x * 0.3, y * 0.3, 7) - 0.5) * 0.9 + (x + y < 110 ? 0.35 : 0));
        b.put(x, y, col);
      }
  });
}

/** A stroke of width `w` along a polyline, iron with a lit upper edge. */
function strokeIron(b: PixelBuffer, pts: Pt[], w: number): void {
  for (let k = 0; k + 1 < pts.length; k++) {
    const a = pts[k]!;
    const c = pts[k + 1]!;
    const x0 = Math.floor(Math.min(a[0], c[0]) - w);
    const x1 = Math.ceil(Math.max(a[0], c[0]) + w);
    const y0 = Math.floor(Math.min(a[1], c[1]) - w);
    const y1 = Math.ceil(Math.max(a[1], c[1]) + w);
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const s = seg(x + 0.5, y + 0.5, a, c);
        if (s.d > w / 2) continue;
        // The upper-left side of the stroke catches the light.
        const ny = -(c[0] - a[0]);
        const nx = c[1] - a[1];
        const facing = nx * -1 + ny * -1 > 0 ? s.side < 0 : s.side > 0;
        b.put(x, y, pick(P.iron, facing ? 4.6 : 2.6));
      }
  }
}

/** A gem in an iron collet: lit facet upper left, deep facet lower right, a glint. */
function gem(b: PixelBuffer, cx: number, cy: number, r: number, ramp: Ramp): void {
  b.ellipse(cx - r - 1.5, cy - r - 1.5, 2 * r + 3, 2 * r + 3, P.ink);
  b.ellipse(cx - r - 1, cy - r - 1, 2 * r + 2, 2 * r + 2, P.iron[4]!);
  b.ellipse(cx - r - 0.5, cy - r - 0.5, 2 * r + 1, 2 * r + 1, P.iron[2]!);
  b.ellipse(cx - r, cy - r, 2 * r, 2 * r, pick(ramp, 1));
  for (let y = Math.floor(cy - r); y < cy + r; y++)
    for (let x = Math.floor(cx - r); x < cx + r; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy > r * r) continue;
      const lightness = -(dx + dy) / (2 * r) + 0.5;
      b.put(x, y, pick(ramp, 1 + lightness * 2.6));
    }
  b.put(Math.floor(cx - r * 0.45), Math.floor(cy - r * 0.45), P.glint);
}

const GREEN: Ramp = [P.green[0]!, P.green[1]!, P.green[2]!, P.green[3]!, P.green[4]!];
const AMBER: Ramp = [P.autumn[1]!, P.autumn[2]!, P.autumn[3]!, P.autumn[4]!, P.autumn[5]!];

/** Iron vines curling across the left of the shield, set with gems like commits on a branch. */
function vines(): PixelBuffer {
  return layer(LOGO_W, LOGO_H, (b) => {
    const curves: [Pt, Pt, Pt, Pt][] = [
      // From the big gem, sweeping down to the point.
      [
        [30, 64],
        [36, 90],
        [56, 110],
        [74, 126],
      ],
      // An inner branch carrying the amber gems.
      [
        [34, 58],
        [52, 64],
        [58, 84],
        [56, 100],
      ],
      [
        [56, 100],
        [54, 110],
        [62, 116],
        [66, 108],
      ],
      // Tendrils rising toward the towers.
      [
        [44, 66],
        [46, 50],
        [56, 46],
        [62, 34],
      ],
      [
        [62, 34],
        [64, 28],
        [60, 24],
        [57, 27],
      ],
      [
        [96, 30],
        [100, 24],
        [104, 22],
        [104, 28],
      ],
      // Small spirals off the main sweep.
      [
        [36, 80],
        [30, 86],
        [32, 94],
        [38, 92],
      ],
      [
        [48, 104],
        [42, 110],
        [46, 118],
        [52, 114],
      ],
      [
        [30, 64],
        [24, 58],
        [26, 48],
        [34, 48],
      ],
      [
        [34, 48],
        [38, 48],
        [40, 42],
        [36, 40],
      ],
      // A curl over the gold blade, down the right of it.
      [
        [94, 70],
        [100, 76],
        [96, 92],
        [92, 104],
      ],
    ];
    for (const c of curves) strokeIron(b, bezier(...c), 2.2);
    gem(b, 29, 63, 4.5, GREEN);
    gem(b, 55, 77, 2.8, AMBER);
    gem(b, 43, 87, 3, GREEN);
    gem(b, 56, 99, 3, AMBER);
    gem(b, 66, 109, 1.8, GREEN);
    gem(b, 58, 45, 1.8, AMBER);
    gem(b, 45, 58, 1.6, GREEN);
  });
}

/** The iron sword on its diagonal, from the pommel at the upper left to the tip behind the escutcheon. */
function sword(): PixelBuffer {
  return layer(LOGO_W, LOGO_H, (b) => {
    const pommel: Pt = [30, 29];
    const guard: Pt = [47, 47];
    const tip: Pt = [104, 112];
    const dir = [tip[0] - guard[0], tip[1] - guard[1]];
    const len = Math.hypot(dir[0]!, dir[1]!);
    const ux = dir[0]! / len;
    const uy = dir[1]! / len;
    for (let y = 0; y < LOGO_H; y++)
      for (let x = 0; x < LOGO_W; x++) {
        const s = seg(x + 0.5, y + 0.5, guard, tip);
        const remaining = (1 - s.t) * len;
        const half = remaining < 12 ? 3.4 * (remaining / 12) : 3.4;
        if (s.t > 0 && s.d <= half) {
          const sd = s.side;
          let idx = sd < -1 ? 4.6 : sd < 0.2 ? 5.2 : sd < 1.4 ? 2.8 : 1.8;
          // A fuller groove down the upper blade.
          if (s.t < 0.6 && sd >= -0.2 && sd < 0.8) idx = 2.2;
          b.put(x, y, pick(P.iron, idx));
        }
      }
    // Grip: leather wrapped, from the guard back to the pommel.
    for (let y = 0; y < LOGO_H; y++)
      for (let x = 0; x < LOGO_W; x++) {
        const s = seg(x + 0.5, y + 0.5, pommel, guard);
        if (s.d > 2.8 || s.t <= 0.1 || s.t >= 0.97) continue;
        const band = Math.floor(s.t * 9) % 2;
        b.put(x, y, pick(P.wood, (s.side < -0.8 ? 4 : s.side < 1 ? 3 : 2.1) - (band ? 0.6 : 0)));
      }
    // Crossguard, square to the blade.
    const gx = guard[0];
    const gy = guard[1];
    const a: Pt = [gx + uy * 10, gy - ux * 10];
    const c: Pt = [gx - uy * 10, gy + ux * 10];
    for (let y = 0; y < LOGO_H; y++)
      for (let x = 0; x < LOGO_W; x++) {
        const s = seg(x + 0.5, y + 0.5, a, c);
        if (s.d > 2.2) continue;
        b.put(x, y, pick(P.iron, s.side < 0 ? 2.2 : 4.2));
      }
    // Pommel: an iron ring.
    b.ellipse(pommel[0] - 4, pommel[1] - 4, 8, 8, P.iron[3]!);
    b.ellipse(pommel[0] - 3.5, pommel[1] - 3.5, 5, 5, P.iron[5]!);
    b.ellipse(pommel[0] - 1.5, pommel[1] - 1.5, 3, 3, P.iron[1]!);
  });
}

/** Gold, shaded as a cylinder lit from the left: u runs 0 (left edge) to 1 (right edge). */
function goldCyl(u: number, x: number, y: number): C {
  let idx = 4.9 - u * 3.4;
  if (u < 0.12) idx = 3.6;
  else if (u < 0.3) idx = 5;
  if (hash3(x, y, 77) > 0.92) idx -= 0.7;
  return pick(P.gold, idx);
}

/** A round tower: battlements, a cornice, a shaft with coursed stone, a lit arched window. */
function tower(b: PixelBuffer, cx: number, top: number, w: number, base: number, win: [number, number, number, number]): void {
  const half = w / 2;
  const capW = w + 4;
  const merlon = 4;
  // Battlements.
  for (let y = top; y < top + merlon; y++)
    for (let x = Math.round(cx - capW / 2); x < Math.round(cx + capW / 2); x++) {
      const u = (x - (cx - capW / 2)) / capW;
      const slot = Math.floor(u * 5);
      if (slot % 2 === 1) continue;
      b.put(x, y, goldCyl(u, x, y));
    }
  // Cap band and the cornice under it.
  for (let y = top + merlon; y < top + merlon + 5; y++)
    for (let x = Math.round(cx - capW / 2); x < Math.round(cx + capW / 2); x++) {
      const u = (x - (cx - capW / 2)) / capW;
      b.put(x, y, y === top + merlon + 4 ? pick(P.gold, 1.4) : goldCyl(u, x, y));
    }
  // Shaft.
  for (let y = top + merlon + 5; y < base; y++)
    for (let x = Math.round(cx - half); x < Math.round(cx + half); x++) {
      const u = (x - (cx - half)) / w;
      let c = goldCyl(u, x, y);
      const course = Math.floor((y - top) / 4);
      if ((y - top) % 4 === 0) c = pick(P.gold, 4.2 - u * 3.2 - 1);
      else if ((Math.floor((x - cx + 40) / 5) + course) % 2 === 0 && (x - cx + 40) % 5 === 0) c = pick(P.gold, 2.6 - u * 1.4);
      b.put(x, y, c);
    }
  // Window: an arched opening glowing with firelight.
  const [wx, wy, ww, wh] = win;
  for (let y = wy; y < wy + wh; y++)
    for (let x = wx; x < wx + ww; x++) {
      const arch = y - wy < 2 && (x === wx || x === wx + ww - 1);
      if (arch) continue;
      const dx = Math.abs(x + 0.5 - (wx + ww / 2)) / (ww / 2);
      const dy = (y - wy) / wh;
      b.put(x, y, pick(P.fire, 5 - dx * 2 - dy * 1.5));
    }
  for (let x = wx - 1; x <= wx + ww; x++) b.put(x, wy + wh, pick(P.gold, 1));
}

/** The keep: the big tower over a gold blade, the small tower, and the curtain wall. */
function keep(): PixelBuffer {
  return layer(LOGO_W, LOGO_H, (b) => {
    // Gold blade from under the big tower down to its point.
    const top = 56;
    const tipY = 130;
    for (let y = top; y <= tipY; y++) {
      const rem = tipY - y;
      const half = rem < 12 ? 4 * (rem / 12) + 0.5 : 4;
      for (let x = Math.floor(80 - half); x < Math.ceil(80 + half); x++) {
        const u = (x + 0.5 - (80 - half)) / (2 * half);
        let idx = 5 - u * 3.6;
        if (Math.abs(x + 0.5 - 80) < 0.6 && rem > 6) idx = 2; // the fuller
        b.put(x, y, pick(P.gold, idx));
      }
    }
    // A collar where the blade meets the tower.
    for (let y = 55; y < 60; y++) for (let x = 73; x < 87; x++) b.put(x, y, goldCyl((x - 73) / 14, x, y) );
    b.hline(73, 86, 59, pick(P.gold, 1.4));
    // Curtain wall between the towers, with a crenel.
    for (let y = 52; y < 66; y++)
      for (let x = 92; x < 106; x++) {
        if (y < 55 && x > 96 && x < 101) continue;
        b.put(x, y, pick(P.gold, (y < 55 ? 4.4 : 3.2) - (x - 92) * 0.08 + (y % 4 === 0 ? -0.8 : 0)));
      }
    tower(b, 115, 33, 20, 66, [113, 49, 4, 8]);
    tower(b, 80, 19, 26, 56, [77, 36, 6, 11]);
  });
}

/** A heater-shaped escutcheon: iron rim, gold border, green field, gold griffin. */
function escutcheon(): PixelBuffer {
  return layer(LOGO_W, LOGO_H, (b) => {
    const pts: Pt[] = [
      [97, 68],
      [116, 64],
      [135, 68],
    ];
    for (const p of bezier([135, 68], [136, 92], [130, 104], [116, 116], 16)) pts.push(p);
    for (const p of bezier([116, 116], [102, 104], [96, 92], [97, 68], 16)) pts.push(p);
    b.poly(pts, P.iron[3]!);
    const d = edgeDistance(b, 5);
    for (let y = 0; y < LOGO_H; y++)
      for (let x = 0; x < LOGO_W; x++) {
        const e = d[y * LOGO_W + x]!;
        if (e < 0) continue;
        const lit = x < 112 || y < 70;
        let c: C;
        if (e === 0) c = pick(P.iron, lit ? 5 : 2.6);
        else if (e === 1) c = pick(P.iron, lit ? 3.8 : 2);
        else if (e === 2) c = P.ink;
        else if (e === 3) c = pick(P.gold, lit ? 4.6 : 2.6);
        else {
          const g = (x - 97) / 40 + (y - 64) / 60;
          c = pick(P.green, 2.4 - g * 1.4 + (e === 4 ? -0.6 : 0));
        }
        b.put(x, y, c);
      }
    const GX = 105;
    const GY = 70;
    GRIFFIN.forEach((row, gy) => {
      for (let i = 0; i < row.length; i++) {
        const ch = row[i];
        if (ch === "e") {
          b.put(GX + i, GY + gy, P.green[0]!);
          continue;
        }
        if (ch !== "X" && ch !== "w") continue;
        const left = i === 0 || row[i - 1] === ".";
        const up = gy === 0 || GRIFFIN[gy - 1]![i] === "." || GRIFFIN[gy - 1]![i] === undefined;
        const idx = left || up ? 5 : ch === "w" ? 3.4 : 3.8;
        b.put(GX + i, GY + gy, pick(P.gold, idx));
      }
    });
    // A dark line under the griffin's edges, so it reads as raised.
    const src = b.data.slice();
    for (let y = GY; y < GY + GRIFFIN.length + 1; y++)
      for (let x = GX; x < GX + 24; x++) {
        const v = src[y * LOGO_W + x]!;
        const isGold = GRIFFIN[y - GY]?.[x - GX];
        if (isGold === "X" || isGold === "w" || isGold === "e") continue;
        const aboveLeft = GRIFFIN[y - GY - 1]?.[x - GX - 1];
        if ((aboveLeft === "X" || aboveLeft === "w") && v) b.put(x, y, P.green[0]!);
      }
  });
}

/** The ribbon: a wooden scroll with curled ends, lettered in gold blackletter. */
function ribbon(): { back: PixelBuffer; band: PixelBuffer } {
  const by = 133;
  const bh = 24;
  const x0 = 26;
  const x1 = 134;
  const back = layer(LOGO_W, LOGO_H, (b) => {
    // Tails behind the band, swallow-tailed, hanging down at the sides.
    for (const [xa, dir] of [
      [x0 + 4, -1],
      [x1 - 4, 1],
    ] as [number, 1 | -1][]) {
      const xe = xa + dir * 16;
      b.poly(
        [
          [xa, by + 6],
          [xe, by + 8],
          [xe - dir * 5, by + 15],
          [xe, by + 22],
          [xa, by + 20],
        ],
        P.darkWood[2]!,
      );
      b.poly(
        [
          [xa, by + 6],
          [xa + dir * 10, by + 7],
          [xa + dir * 8, by + 10],
          [xa, by + 10],
        ],
        P.darkWood[3]!,
      );
    }
    // Curled ends rolling up and back over the band's top corners.
    for (const [cx, dir] of [
      [x0 - 1, -1],
      [x1 + 1, 1],
    ] as [number, 1 | -1][]) {
      // The roll, seen end-on: wood outside, a dark spiral in.
      b.ellipse(cx - 6, by - 7, 12, 16, P.wood[3]!);
      b.ellipse(cx - 6, by - 7, 6, 16, P.wood[4]!);
      b.ellipse(cx - 4 + dir, by - 5, 8, 11, P.darkWood[1]!);
      b.ellipse(cx - 3 + dir * 2, by - 3, 5, 7, P.wood[2]!);
      b.ellipse(cx - 1 + dir * 2, by - 1, 2, 3, P.darkWood[0]!);
    }
  });
  const band = layer(LOGO_W, LOGO_H, (b) => {
    for (let y = by; y < by + bh; y++)
      for (let x = x0; x < x1; x++) {
        // The band bows slightly: its middle sits one pixel lower.
        const bow = Math.round(Math.sin(((x - x0) / (x1 - x0)) * Math.PI) * 1.4);
        const yy = y + bow;
        const r = y - by;
        let idx: number;
        if (r === 0) idx = 4.6;
        else if (r === 1) idx = 3.6;
        else if (r === 2) idx = 1;
        else if (r === bh - 3) idx = 3.4;
        else if (r === bh - 2) idx = 1.6;
        else if (r === bh - 1) idx = 0.8;
        else {
          const g = vnoise(x * 0.12, r * 0.7, 55);
          idx = 1.7 + (g - 0.5) * 1.2;
        }
        b.put(x, yy, pick(P.wood, idx));
      }
    // Bevelled ends.
    for (let y = by + 1; y < by + bh; y++) {
      b.put(x0, y, pick(P.wood, 4));
      b.put(x1 - 1, y, pick(P.wood, 0.8));
    }
  });
  const text = blackletter("RepoRealm");
  band.blit(text, Math.floor((LOGO_W - text.w) / 2), by + 3);
  return { back, band };
}

/** The full logo, 160 × 172. */
export function logo(): PixelBuffer {
  const out = board();
  const shadow = (src: PixelBuffer, dx = 2, dy = 2) => out.blit(src, dx, dy, false, () => SHADOW);
  const s = shield();
  shadow(s);
  out.blit(s, 0, 0);
  const v = vines();
  shadow(v, 1, 1);
  out.blit(v, 0, 0);
  const sw = sword();
  shadow(sw, 1, 2);
  out.blit(sw, 0, 0);
  const k = keep();
  shadow(k, 2, 2);
  out.blit(k, 0, 0);
  const e = escutcheon();
  shadow(e, 2, 2);
  out.blit(e, 0, 0);
  const r = ribbon();
  shadow(r.back);
  out.blit(r.back, 0, 0);
  shadow(r.band, 1, 2);
  out.blit(r.band, 0, 0);
  return out;
}
