import { hash3 } from "../noise.ts";
import { P } from "../palette.ts";
import { PixelBuffer } from "../pixel.ts";
import type { Art } from "./common.ts";

/** Keepers' props (Requirement 44): original folk figures who give old features a face. */

/** The Town Crier: a small witch in a plum cloak with a hand bell and an open scroll. */
export function crier(): Art {
  const b = new PixelBuffer(30, 42);
  const v = P.violet;
  // Cloak.
  b.poly([[10, 17], [20, 17], [25, 38], [5, 38]], v[1]!);
  for (let x = 5; x < 26; x++) b.vline(x, 37, 38 + (hash3(x, 1, 3) > 0.5 ? 1 : 0), v[1]!);
  b.line(10, 19, 7, 37, v[3]!);
  for (const x of [12, 16, 20]) b.line(15 + (x - 16) * 0.4, 20, x, 37, v[0]!);
  // Apron with a pumpkin patch.
  b.poly([[12, 22], [18, 22], [20, 36], [10, 36]], P.paper[1]!);
  b.ellipse(13, 28, 5, 5, P.pumpkin[3]!);
  b.set(15, 27, P.leaf[4]!);
  // Boots.
  b.rect(10, 38, 4, 2, P.ink);
  b.rect(17, 38, 4, 2, P.ink);
  // Left hand: an unrolled scroll.
  b.line(10, 20, 5, 25, v[2]!);
  b.rect(1, 22, 7, 9, P.paper[3]!);
  b.rect(0, 21, 9, 2, P.paper[2]!);
  b.rect(0, 30, 9, 2, P.paper[2]!);
  for (let k = 0; k < 3; k++) b.hline(2, 6 - (k % 2), 24 + k * 2, P.paper[0]!);
  // Right hand, raised: a brass bell.
  b.line(20, 20, 25, 13, v[2]!);
  b.line(20, 21, 25, 14, v[2]!);
  b.rect(24, 11, 2, 3, P.gremlin[3]!);
  b.rect(25, 8, 1, 3, P.wood[3]!);
  b.poly([[23, 8], [28, 8], [29, 4], [27, 1], [24, 1], [22, 4]], P.brass[3]!);
  b.hline(22, 29, 4, P.brass[4]!);
  b.set(26, 9, P.brass[1]!);
  // Head: green skin, long nose, white hair.
  b.ellipse(11, 10, 9, 9, P.gremlin[3]!);
  b.rect(10, 13, 2, 8, P.snow[1]!);
  b.rect(19, 13, 2, 7, P.snow[0]!);
  b.set(13, 14, P.ink);
  b.set(17, 14, P.ink);
  b.rect(15, 15, 1, 2, P.gremlin[2]!);
  b.hline(14, 17, 18, P.ink);
  // Pointed hat with a gold buckle, its tip bent.
  b.ellipse(6, 8, 19, 5, P.iron[1]!);
  b.poly([[10, 10], [21, 10], [16, 2], [12, 0], [13, 3]], P.iron[1]!);
  b.hline(10, 20, 8, P.pumpkin[3]!);
  b.rect(14, 7, 3, 3, P.gold[4]!);
  b.rim(v[3]!, -1, -1);
  b.outline(P.ink);
  return { buf: b, ax: 15, ay: 32 };
}

/** A scarecrow on a pole: burlap face, straw cuffs, a patched coat, a crow on its arm. */
export function scarecrow(): Art {
  const b = new PixelBuffer(38, 50);
  // Pole and crossbar.
  b.rect(18, 10, 3, 38, P.wood[2]!);
  b.vline(18, 10, 47, P.wood[3]!);
  b.rect(4, 19, 31, 2, P.wood[2]!);
  // Coat hanging from the bar.
  b.poly([[9, 18], [30, 18], [28, 36], [23, 40], [16, 40], [11, 36]], P.moss[2]!);
  b.poly([[5, 18], [12, 18], [12, 24], [5, 23]], P.moss[2]!);
  b.poly([[27, 18], [34, 18], [34, 23], [27, 24]], P.moss[2]!);
  b.rim(P.moss[1]!, 1, 1, P.moss[2]!);
  b.rim(P.moss[3]!, -1, -1, P.moss[2]!);
  for (let x = 11; x < 29; x++) b.vline(x, 36, 38 + Math.floor(hash3(x, 2, 5) * 4), P.moss[1]!);
  // Patches and rope belt.
  b.rect(13, 25, 5, 5, P.crimson[2]!);
  b.rect(23, 30, 4, 4, P.pumpkin[2]!);
  b.hline(11, 28, 32, P.thatch[3]!);
  b.vline(19, 32, 37, P.thatch[4]!);
  // Straw at the cuffs, the neck, and the hem.
  for (let k = 0; k < 6; k++) {
    b.line(5, 19 + k * 0.7, 1 + (k % 2), 17 + k * 1.5, P.thatch[3 + (k % 3)]!);
    b.line(34, 19 + k * 0.7, 37 - (k % 2), 17 + k * 1.5, P.thatch[3 + (k % 3)]!);
    b.line(16 + k, 39, 15 + k * 1.4, 44, P.thatch[2 + (k % 3)]!);
    b.line(15 + k * 1.6, 18, 14 + k * 2, 21, P.thatch[4]!);
  }
  // Burlap head with stitched features and a lantern's glow in the eyes.
  b.ellipse(13, 5, 13, 14, P.thatch[4]!);
  b.rim(P.thatch[2]!, 1, 1, P.thatch[4]!);
  b.rect(16, 10, 2, 2, P.ink);
  b.rect(21, 10, 2, 2, P.ink);
  b.set(16, 10, P.fire[3]!);
  b.set(22, 10, P.fire[3]!);
  b.hline(16, 23, 15, P.thatch[1]!);
  for (let x = 16; x < 24; x += 2) b.vline(x, 14, 16, P.thatch[0]!);
  // Floppy hat.
  b.ellipse(9, 4, 21, 5, P.darkWood[2]!);
  b.poly([[13, 6], [26, 6], [23, 0], [16, 0]], P.darkWood[2]!);
  b.hline(13, 25, 5, P.crimson[2]!);
  b.rim(P.darkWood[4]!, -1, -1, P.darkWood[2]!);
  // A crow on the bar.
  b.ellipse(29, 12, 7, 6, P.ink);
  b.rect(33, 10, 3, 3, P.ink);
  b.set(36, 11, P.gold[3]!);
  b.set(34, 11, P.crimson[4]!);
  b.line(29, 15, 26, 17, P.ink);
  b.rim(P.iron[3]!, -1, -1, P.ink);
  b.outline(P.ink);
  return { buf: b, ax: 19, ay: 40 };
}
