import { pick } from "./color.ts";
import type { MonsterArt } from "./monsters.ts";
import { hash3 } from "./noise.ts";
import { P } from "./palette.ts";
import { PixelBuffer } from "./pixel.ts";

/**
 * The Halloween creatures of Requirement 43, all original designs: the Headless Horseman of the
 * 1820 tale (a rider without a head on a black horse, a carved pumpkin under his arm), a Mummy,
 * and a Banshee. Drawn facing right; mirrored for left.
 */

export const HORSEMAN_FRAMES = 4;

/** A Headless Horseman at a gallop. */
export function horseman(frame: number): MonsterArt {
  const b = new PixelBuffer(64, 60);
  const f = ((frame % HORSEMAN_FRAMES) + HORSEMAN_FRAMES) % HORSEMAN_FRAMES;
  const bob = f === 1 || f === 2 ? 1 : 0;
  const y0 = 5 - bob;
  const coat = P.coldStone;
  const h = P.iron;
  // Cloak streaming behind, its hem torn.
  const flap = [0, 2, 3, 1][f]!;
  b.poly(
    [
      [27, y0 + 10],
      [33, y0 + 11],
      [29, y0 + 27],
      [12, y0 + 26 + flap],
      [5, y0 + 19 + flap],
      [15, y0 + 17],
    ],
    P.crimson[1]!,
  );
  for (let x = 5; x < 15; x++) b.vline(x, y0 + 21 + flap, y0 + 21 + flap + Math.floor(hash3(x, f, 2) * 4), P.crimson[0]!);
  b.line(27, y0 + 12, 12, y0 + 24 + flap, P.crimson[2]!);
  // Far legs first, darker.
  const legs: [number, number, number, number][] = [
    // hip x, knee dx, hoof dx, hoof lift
    [20, [-3, 1, 3, -1][f]!, [-8, -2, 5, 1][f]!, [2, 0, 3, 6][f]!],
    [40, [3, 2, -2, 0][f]!, [9, 3, -5, 0][f]!, [3, 0, 2, 6][f]!],
  ];
  const leg = (hip: number, knee: number, hoof: number, lift: number, dark: boolean) => {
    const c = h[dark ? 0 : 1]!;
    const top = y0 + 36;
    const mid = y0 + 43;
    const end = 56 - lift;
    for (const dx of [0, 1, 2]) {
      b.line(hip + dx, top, hip + knee + dx, mid, c);
      if (dx < 2) b.line(hip + knee + dx, mid, hip + hoof + dx, end, c);
    }
    b.rect(hip + hoof - 1, end, 4, 2, P.iron[3]!);
  };
  for (const [hip, k, ho, lift] of legs) leg(hip + 3, -k, -ho, 6 - lift, true);
  // Tail.
  for (let k = 0; k < 5; k++) b.line(13, y0 + 28 + k, 2 + (k % 2), y0 + 32 + k * 2 - flap, k % 2 ? h[1]! : h[0]!);
  // Barrel, chest, neck, and head of the horse.
  b.ellipse(11, y0 + 25, 22, 14, h[1]!);
  b.ellipse(27, y0 + 25, 18, 13, h[1]!);
  b.poly(
    [
      [36, y0 + 27],
      [45, y0 + 12],
      [52, y0 + 17],
      [46, y0 + 34],
      [40, y0 + 37],
    ],
    h[1]!,
  );
  b.poly(
    [
      [44, y0 + 12],
      [50, y0 + 9],
      [61, y0 + 18],
      [60, y0 + 22],
      [55, y0 + 23],
      [49, y0 + 19],
    ],
    h[1]!,
  );
  b.poly([[46, y0 + 11], [47, y0 + 5], [50, y0 + 10]], h[1]!);
  // Light along the back and the neck, dark below.
  b.rim(h[2]!, 0, -1, h[1]!);
  b.line(47, y0 + 18, 43, y0 + 31, h[2]!);
  // Mane of embers, ember eye and breath.
  for (let k = 0; k < 8; k++) b.line(45 - k, y0 + 12 + k * 2, 41 - k + (k + f) % 2, y0 + 11 + k * 2, pick(P.fire, 1 + ((k + f) % 3)));
  b.rect(51, y0 + 13, 2, 2, P.fire[3]!);
  b.set(52, y0 + 13, P.fire[5]!);
  b.set(59, y0 + 19, P.fire[1]!);
  if (f % 2 === 0) {
    b.set(62, y0 + 20, P.fire[2]!);
    b.set(63, y0 + 18, P.fire[1]!);
  }
  // Saddle cloth and reins.
  b.rect(22, y0 + 24, 13, 8, P.crimson[2]!);
  b.hline(22, 34, y0 + 31, P.gold[2]!);
  b.line(53, y0 + 20, 38, y0 + 18, P.brass[2]!);
  // Near legs over the body.
  for (const [hip, k, ho, lift] of legs) leg(hip, k, ho, lift, false);
  // The rider: boot, breeches, long coat with brass buttons.
  b.poly([[27, y0 + 23], [33, y0 + 23], [36, y0 + 31], [32, y0 + 32]], coat[1]!);
  b.rect(32, y0 + 31, 4, 8, P.ink);
  b.rect(32, y0 + 38, 7, 2, P.ink);
  b.rect(33, y0 + 31, 1, 7, h[2]!);
  b.poly([[25, y0 + 8], [35, y0 + 8], [37, y0 + 25], [23, y0 + 26]], coat[2]!);
  b.rim(coat[1]!, 1, 0, coat[2]!);
  b.poly([[29, y0 + 9], [33, y0 + 9], [32, y0 + 22], [30, y0 + 22]], coat[1]!);
  for (let k = 0; k < 4; k++) b.set(31, y0 + 12 + k * 3, P.gold[4]!);
  b.hline(24, 36, y0 + 21, P.darkWood[2]!);
  b.rect(30, y0 + 20, 3, 3, P.brass[3]!);
  // Epaulettes and a high, empty collar with a wisp of soulfire where a head should be.
  b.rect(23, y0 + 8, 4, 3, P.gold[2]!);
  b.rect(34, y0 + 8, 4, 3, P.gold[2]!);
  b.poly([[26, y0 + 8], [34, y0 + 8], [36, y0 + 3], [32, y0 + 6], [28, y0 + 6], [24, y0 + 3]], coat[3]!);
  b.hline(28, 32, y0 + 5, P.ink);
  b.set(29, y0 + 4, P.soulfire[2]!);
  b.set(30, y0 + 3 - (f % 2), P.soulfire[3]!);
  b.set(31, y0 + 4, P.soulfire[2]!);
  b.set(30, y0 + 4, P.soulfire[4]!);
  // The arm raised ahead with the carved pumpkin.
  b.line(36, y0 + 11, 43, y0 + 5, coat[2]!);
  b.line(36, y0 + 12, 43, y0 + 6, coat[2]!);
  b.line(37, y0 + 13, 43, y0 + 7, coat[1]!);
  const px = 41;
  const py = y0 - 3 + (f % 2);
  b.ellipse(px, py, 11, 9, P.pumpkin[3]!);
  b.vline(px + 3, py + 1, py + 7, P.pumpkin[2]!);
  b.vline(px + 7, py + 1, py + 7, P.pumpkin[2]!);
  b.rim(P.pumpkin[4]!, -1, -1, P.pumpkin[3]!);
  b.rect(px + 5, py - 1, 2, 2, P.leaf[3]!);
  b.rect(px + 3, py + 3, 2, 2, P.fire[4]!);
  b.rect(px + 7, py + 3, 2, 2, P.fire[4]!);
  b.hline(px + 3, px + 8, py + 6, P.fire[4]!);
  b.set(px + 4, py + 6, P.pumpkin[1]!);
  b.set(px + 7, py + 6, P.pumpkin[1]!);
  b.outline(P.ink);
  return { buf: b, ax: 30, ay: 57 };
}

/** A Mummy, shuffling, one loose bandage trailing. */
export function mummy(frame: number): MonsterArt {
  const b = new PixelBuffer(26, 34);
  const f = frame % 2;
  const w = P.bone;
  // Legs.
  b.rect(8, 23, 4, 8 - f, w[3]!);
  b.rect(14, 23, 4, 7 + f, w[3]!);
  b.rect(7, 30 - f, 6, 2, w[2]!);
  b.rect(14, 29 + f, 6, 2, w[2]!);
  // Body, and arms held out ahead.
  b.rect(7, 13, 12, 11, w[3]!);
  b.rect(17, 14 + f, 8, 3, w[3]!);
  b.rect(15, 17 - f, 8, 3, w[2]!);
  b.rect(24, 14 + f, 2, 3, w[4]!);
  // Head.
  b.ellipse(6, 1, 14, 13, w[3]!);
  // Wrappings: slanted bands with darker seams.
  for (let y = 2; y < 31; y++)
    for (let x = 3; x < 26; x++) {
      if (b.get(x, y) === 0) continue;
      const band = (y * 2 + x + (hash3(y >> 2, 1, 4) > 0.5 ? 1 : 0)) % 7;
      if (band === 0) b.set(x, y, w[1]!);
      else if (band === 1) b.set(x, y, w[4]!);
    }
  b.rim(w[2]!, 1, 1);
  // A gap for the eyes, glowing teal.
  b.rect(9, 6, 10, 4, P.ink);
  b.rect(11, 7, 2, 2, P.teal[4]!);
  b.rect(15, 7, 2, 2, P.teal[4]!);
  // The scarab of an old package version on its chest.
  b.ellipse(10, 16, 6, 5, P.teal[2]!);
  b.vline(13, 16, 20, P.teal[0]!);
  b.set(11, 17, P.teal[4]!);
  // A loose end.
  b.line(7, 20, 3 - f, 26, w[4]!);
  b.line(3 - f, 26, 4, 30, w[3]!);
  b.outline(P.ink);
  return { buf: b, ax: 13, ay: 32 };
}

/** A Banshee: a floating, wailing spirit with long hair streaming up and a torn gown. */
export function banshee(frame: number): MonsterArt {
  const b = new PixelBuffer(34, 46);
  const f = ((frame % 4) + 4) % 4;
  const g = P.gremlin;
  const t = P.teal;
  // Hair, streaming up and sideways.
  for (let k = 0; k < 11; k++) {
    const x = 9 + k * 1.6;
    const sway = Math.round(Math.sin((k + f * 1.6) * 0.9) * 3);
    b.line(x, 14, x + sway + (k - 5) * 0.9, 1 + (k % 3) * 2, k % 2 ? P.snow[0]! : P.snow[1]!);
    b.line(x + 1, 14, x + 1 + sway + (k - 5) * 0.9, 3 + (k % 3) * 2, P.snow[0]!);
  }
  // Gown, torn at the hem and fading.
  b.poly(
    [
      [12, 19],
      [22, 19],
      [28, 38],
      [6, 38],
    ],
    t[1]!,
  );
  for (let x = 6; x < 29; x++) b.vline(x, 37, 38 + Math.floor(hash3(x, f, 7) * 6), t[1]!);
  for (let x = 9; x < 27; x += 4) b.line(x + (17 - x) * 0.3, 21, x, 41, t[0]!);
  b.line(12, 20, 7, 37, t[2]!);
  // Arms flung wide, long fingers.
  const up = f % 2;
  b.line(12, 21, 4, 16 - up, t[2]!);
  b.line(12, 22, 4, 17 - up, t[1]!);
  b.line(22, 21, 30, 16 + up, t[2]!);
  b.line(22, 22, 30, 17 + up, t[1]!);
  for (const d of [-1, 0, 1]) {
    b.line(4, 16 - up, 1, 14 - up + d * 2, g[4]!);
    b.line(30, 16 + up, 33, 14 + up + d * 2, g[4]!);
  }
  // Face: pale green, hollow eyes, a long wail.
  b.ellipse(11, 8, 12, 14, P.snow[1]!);
  b.rim(P.snow[0]!, 1, 0, P.snow[1]!);
  b.rect(13, 12, 3, 3, P.ink);
  b.rect(18, 12, 3, 3, P.ink);
  b.set(14, 13, g[4]!);
  b.set(19, 13, g[4]!);
  b.ellipse(15, 16, 4, 5 + (f % 2), P.ink);
  b.set(16, 18, P.crimson[2]!);
  // A locket: a red check mark's cross at her throat.
  b.rect(16, 23, 2, 2, P.crimson[3]!);
  b.outline(P.ink);
  return { buf: b, ax: 17, ay: 44 };
}
