import { pick } from "./color.ts";
import { hash3 } from "./noise.ts";
import { P } from "./palette.ts";
import { PixelBuffer } from "./pixel.ts";

/** Each monster frame comes with the anchor point that sits on (or floats above) the floor. */
export interface MonsterArt {
  buf: PixelBuffer;
  ax: number;
  ay: number;
}

/**
 * A Ghost (failing test): a cyan, tattered spirit with clawed arms, angry brows, glowing
 * eye pits and a jagged mouth. Deliberately unlike the round white Kiro Familiar.
 */
export function ghost(frame: number): MonsterArt {
  const b = new PixelBuffer(24, 26);
  const g = P.ghost;
  const body = g[2]!;
  b.ellipse(4, 2, 16, 15, body);
  b.rect(4, 9, 16, 9, body);
  // Tattered, pointed hem that ripples.
  for (let x = 4; x < 20; x++) {
    const tooth = (x + frame) % 4;
    const len = tooth === 0 ? 5 : tooth === 1 ? 3 : tooth === 2 ? 1 : 3;
    b.vline(x, 17, 17 + len, body);
  }
  // Outstretched clawed arms.
  const up = frame % 2;
  b.rect(1, 9 + up, 4, 3, body);
  b.rect(19, 8 + (1 - up), 4, 3, body);
  for (const [x, y] of [
    [0, 11 + up],
    [1, 12 + up],
    [23, 10 + (1 - up)],
    [22, 11 + (1 - up)],
  ] as [number, number][])
    b.set(x, y, g[3]!);
  // Shading: light top-left, cold shadow bottom-right, translucent lower body.
  b.rim(g[1]!, 1, 0, body);
  b.rim(g[1]!, 0, 1, body);
  b.rim(g[3]!, -1, -1, body);
  for (let y = 3; y < 9; y++) for (let x = 6; x < 11; x++) if (b.get(x, y) === body) b.set(x, y, g[3]!);
  for (let y = 14; y < 23; y++) for (let x = 4; x < 20; x++) if (b.get(x, y) === body && hash3(x, y, 3) > 0.55) b.set(x, y, g[1]!);
  // Angry brows, glowing eye pits, jagged mouth.
  b.line(6, 6, 10, 8, g[0]!);
  b.line(17, 6, 13, 8, g[0]!);
  b.rect(7, 8, 3, 3, g[0]!);
  b.rect(14, 8, 3, 3, g[0]!);
  b.set(8, 9, P.glint);
  b.set(15, 9, P.glint);
  b.rect(9, 13, 6, 2 + (frame % 2), g[0]!);
  b.set(10, 13, g[3]!);
  b.set(12, 13, g[3]!);
  b.set(11, 14 + (frame % 2), g[3]!);
  b.set(13, 14 + (frame % 2), g[3]!);
  b.outline(g[0]!);
  return { buf: b, ax: 12, ay: 25 };
}

/**
 * The Kiro ghost: a round white spirit leaning forward, two black oval eyes, a wavy hem
 * with a little tail at the lower left. Drawn as pixel art from the shape; no logo file
 * is used.
 */
function kiroGhost(frame: number, pose: FamiliarPose): PixelBuffer {
  const W = 26;
  const H = 28;
  const b = new PixelBuffer(W, H);
  const cx = 11.5;
  const top = 3;
  const r = 7.2;
  const domeY = top + r;
  const hemY = 21;
  const lean = pose === "attack" ? 0.34 : pose === "study" ? 0.12 : 0.24;
  const shift = (y: number) => (hemY - y) * lean;
  const phase = (frame % 3) * 0.7;
  const inside = (px: number, py: number): boolean => {
    const x = px - shift(py);
    if (py < top) return false;
    // Tail at the lower left.
    const tx = (x - (cx - r - 0.2)) / 3.1;
    const ty = (py - (hemY - 1.4 - (frame % 3 === 1 ? 0.6 : 0))) / 2.5;
    if (tx * tx + ty * ty <= 1) return true;
    if (py < domeY) return (x - cx) ** 2 + (py - domeY) ** 2 <= r * r;
    // Rounded lower-right corner.
    if (x > cx + r - 3 && py > hemY - 3) {
      const ex = (x - (cx + r - 3)) / 3;
      const ey = (py - (hemY - 3)) / 3.6;
      if (ex * ex + ey * ey > 1) return false;
    }
    if (Math.abs(x - cx) > r) return false;
    if (py <= hemY) return true;
    // Wavy hem: three rounded lobes.
    const u = (x - (cx - r) + phase) / (2 * r);
    const lobe = Math.abs(Math.sin(u * Math.PI * 3));
    return py <= hemY + lobe * 2.6;
  };
  const body = P.kiroBody;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (inside(x + 0.5, y + 0.5)) b.put(x, y, body[3]!);
  // Lavender shading toward the lower right (light comes from the upper left).
  const src = b.data.slice();
  const op = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && src[y * W + x] !== 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (!op(x, y)) continue;
      if (!op(x + 1, y) || !op(x, y + 1)) b.put(x, y, body[1]!);
      else if (!op(x + 2, y) || !op(x, y + 2) || !op(x + 1, y + 1)) b.put(x, y, body[2]!);
    }
  // Eyes: two black vertical ovals, set toward the front of the face.
  const eyeY = Math.round(domeY - 1) + (pose === "study" ? 1 : 0);
  for (const ex of [cx + 0.6, cx + 4.2]) {
    const x0 = Math.round(ex + shift(eyeY + 2));
    b.rect(x0, eyeY, 2, 4, P.ink);
    b.put(x0, eyeY, body[2]!);
    b.put(x0 + 1, eyeY + 3, body[2]!);
    b.put(x0, eyeY, P.ink);
  }
  // Arms and props per pose.
  if (pose === "ask" || pose === "cast") {
    const ax = Math.round(cx + r + shift(domeY) - 0.5);
    const ay = Math.round(domeY - 3 - (frame % 2));
    b.ellipse(ax, ay, 3, 5, body[3]!);
    b.put(ax + 2, ay + 3, body[1]!);
    b.put(ax + 2, ay + 4, body[1]!);
  }
  if (pose === "study") {
    const sx = Math.round(cx - 3 + shift(hemY - 3));
    const sy = hemY - 5;
    b.rect(sx, sy, 10, 5, P.paper[3]!);
    b.rect(sx - 1, sy - 1, 2, 7, P.paper[2]!);
    b.rect(sx + 9, sy - 1, 2, 7, P.paper[2]!);
    for (let k = 0; k < 3; k++) b.hline(sx + 2, sx + 7 - (k % 2) * 2, sy + 1 + k, P.paper[0]!);
  }
  b.outline(P.ink);
  return b;
}

export type { FamiliarPose } from "@reporealm/shared";
import type { FamiliarPose } from "@reporealm/shared";

export function familiar(frame: number, pose: FamiliarPose): MonsterArt {
  const b = kiroGhost(frame, pose);
  if (pose === "cast" || pose === "attack") {
    const sp = pose === "attack" ? P.gold : P.kiro;
    for (let k = 0; k < 5; k++) {
      const x = Math.floor(hash3(k, frame, 3) * b.w);
      const y = Math.floor(hash3(k, frame, 4) * 10);
      if (b.get(x, y) !== 0) continue;
      b.set(x, y, sp[5]!);
      if (k % 2 === 0) {
        b.set(x + 1, y, sp[4]!);
        b.set(x - 1, y, sp[4]!);
        b.set(x, y + 1, sp[4]!);
        b.set(x, y - 1, sp[4]!);
      }
    }
  }
  return { buf: b, ax: 12, ay: 26 };
}

export function gremlin(frame: number): MonsterArt {
  const b = new PixelBuffer(24, 28);
  const g = P.gremlin;
  const y0 = 4 + (frame % 2);
  // Spear behind.
  b.vline(19, 1, 26, P.wood[3]!);
  b.vline(20, 2, 26, P.wood[2]!);
  b.poly(
    [
      [17, 3],
      [22, 3],
      [19.5, -2],
    ],
    P.iron[4]!,
  );
  b.set(19, 1, P.iron[5]!);
  // Ears.
  b.poly(
    [
      [6, y0 + 6],
      [0, y0 + 1],
      [7, y0 + 9],
    ],
    g[2]!,
  );
  b.poly(
    [
      [15, y0 + 6],
      [23, y0 + 2],
      [15, y0 + 9],
    ],
    g[2]!,
  );
  b.set(3, y0 + 4, g[1]!);
  b.set(20, y0 + 4, g[1]!);
  // Body.
  b.rect(7, y0 + 12, 9, 7, P.dirt[2]!);
  b.rect(8, y0 + 12, 7, 2, P.dirt[3]!);
  b.hline(7, 15, y0 + 17, P.dirt[1]!);
  for (let x = 7; x < 16; x += 2) b.set(x, y0 + 18, 0);
  // Legs and feet.
  b.rect(8, y0 + 19, 3, 3 - (frame % 2), g[2]!);
  b.rect(13, y0 + 19, 3, 3 - (frame % 2), g[2]!);
  b.rect(7, y0 + 21 - (frame % 2), 4, 1, g[1]!);
  b.rect(13, y0 + 21 - (frame % 2), 4, 1, g[1]!);
  // Arms gripping the spear.
  b.rect(16, y0 + 12, 3, 2, g[2]!);
  b.rect(5, y0 + 13, 2, 4, g[2]!);
  // Head.
  b.ellipse(5, y0, 13, 12, g[3]!);
  b.rim(g[2]!, 1, 0, g[3]!);
  b.rim(g[2]!, 0, 1, g[3]!);
  b.set(8, y0 + 2, g[4]!);
  b.set(9, y0 + 1, g[4]!);
  // Eyes, brows, grin.
  b.rect(8, y0 + 5, 2, 2, P.gold[4]!);
  b.rect(13, y0 + 5, 2, 2, P.gold[4]!);
  b.set(9, y0 + 6, P.crimson[2]!);
  b.set(14, y0 + 6, P.crimson[2]!);
  b.hline(7, 10, y0 + 4, g[1]!);
  b.hline(12, 15, y0 + 4, g[1]!);
  b.hline(9, 14, y0 + 9, P.ink);
  b.set(10, y0 + 9, P.glint);
  b.set(13, y0 + 9, P.glint);
  b.set(8, y0 + 8, P.ink);
  b.set(15, y0 + 8, P.ink);
  b.outline(P.ink);
  return { buf: b, ax: 12, ay: 27 };
}

export function lich(frame: number): MonsterArt {
  const b = new PixelBuffer(60, 66);
  const v = P.violet;
  const bone = P.bone;
  const flick = frame % 2;
  // Scythe behind.
  b.line(49, 8, 40, 64, P.darkWood[2]!);
  b.line(50, 8, 41, 64, P.darkWood[3]!);
  for (let t = 0; t < 1; t += 0.01) {
    const ang = -0.2 - t * 2.1;
    const r = 18 - t * 4;
    const x = 49 + Math.cos(ang) * r - 18;
    const y = 10 + Math.sin(ang) * r * 0.55 + 4;
    for (let k = 0; k < 4 - t * 3; k++) b.set(x + k * 0.3, y + k, pick(P.soulfire, 3.5 - k * 0.6 + (t < 0.2 ? 1 : 0)));
  }
  // Robe.
  b.poly(
    [
      [16, 26],
      [44, 26],
      [52, 60],
      [8, 60],
    ],
    v[2]!,
  );
  for (let x = 8; x < 53; x++) {
    const tear = Math.floor(hash3(x >> 1, 1, 9) * 5) + (x % 3 === flick ? 1 : 0);
    b.vline(x, 59, 59 + tear, v[2]!);
  }
  b.rim(v[1]!, 1, 0, v[2]!);
  for (let x = 18; x < 50; x += 6) b.line(x, 32, x - 2, 60, v[1]!);
  b.line(14, 34, 10, 58, v[3]!);
  // Chest: ribs in a dark opening.
  b.poly(
    [
      [23, 27],
      [37, 27],
      [34, 44],
      [26, 44],
    ],
    v[0]!,
  );
  for (let y = 29; y < 42; y += 3) b.hline(25, 35, y, bone[3]!);
  b.vline(30, 28, 43, bone[2]!);
  // Belt with a soul gem.
  b.rect(18, 44, 26, 3, P.iron[2]!);
  b.rect(28, 44, 4, 3, P.soulfire[2 + flick]!);
  // Shoulder pauldrons with spikes.
  for (const [x, dir] of [
    [9, -1],
    [37, 1],
  ] as [number, number][]) {
    b.ellipse(x, 21, 15, 10, P.iron[2]!);
    b.ellipse(x + 2, 22, 11, 6, P.iron[3]!);
    b.poly(
      [
        [x + 4, 23],
        [x + 8, 23],
        [x + 6 + dir * 6, 14],
      ],
      bone[3]!,
    );
  }
  // Bony arms: one raised holding soulfire, one on the scythe.
  b.line(12, 28, 6, 18, bone[3]!);
  b.line(13, 28, 7, 18, bone[2]!);
  b.ellipse(2, 10 - flick, 8, 8, P.soulfire[2]!);
  b.ellipse(4, 11 - flick, 4, 5, P.soulfire[4]!);
  b.set(5, 7 - flick, P.soulfire[3]!);
  b.line(46, 28, 48, 20, bone[3]!);
  b.rect(46, 18, 4, 3, bone[4]!);
  // Horned helm and skull.
  const hornL: [number, number][] = [
    [21, 10],
    [12, 6],
    [8, -1],
    [12, 1],
    [16, 4],
    [23, 7],
  ];
  const hornR: [number, number][] = hornL.map(([x, y]) => [60 - x, y]);
  b.poly(hornL, bone[3]!);
  b.poly(hornR, bone[3]!);
  b.line(12, 5, 9, 0, bone[4]!);
  b.ellipse(19, 4, 22, 20, P.iron[2]!);
  b.rim(P.iron[1]!, 1, 1, P.iron[2]!);
  b.hline(22, 37, 5, P.iron[4]!);
  b.ellipse(22, 10, 16, 14, bone[3]!);
  b.rim(bone[2]!, 1, 0, bone[3]!);
  b.rect(23, 9, 14, 3, P.iron[2]!);
  b.rect(24, 13, 4, 4, P.ink);
  b.rect(32, 13, 4, 4, P.ink);
  b.rect(25, 14, 2, 2, P.soulfire[3 + flick]!);
  b.rect(33, 14, 2, 2, P.soulfire[3 + flick]!);
  b.set(30, 18, P.ink);
  b.hline(26, 34, 21, P.ink);
  for (let x = 26; x < 35; x += 2) b.set(x, 22, bone[4]!);
  b.outline(P.ink);
  return { buf: b, ax: 30, ay: 64 };
}

/** A witch on a broomstick, flying right (mirror for left). Two frames of cape and hem. */
export function witchFlying(frame: number): MonsterArt {
  // Draw into a scratch buffer with 9 px of headroom for the hat tip, then return it.
  const out = new PixelBuffer(34, 30);
  const b = {
    line: (x0: number, y0: number, x1: number, y1: number, c: number) => out.line(x0, y0 + 9, x1, y1 + 9, c),
    vline: (x: number, y0: number, y1: number, c: number) => out.vline(x, y0 + 9, y1 + 9, c),
    hline: (x0: number, x1: number, y: number, c: number) => out.hline(x0, x1, y + 9, c),
    rect: (x: number, y: number, w: number, h: number, c: number) => out.rect(x, y + 9, w, h, c),
    set: (x: number, y: number, c: number) => out.set(x, y + 9, c),
    ellipse: (x: number, y: number, w: number, h: number, c: number) => out.ellipse(x, y + 9, w, h, c),
    poly: (pts: [number, number][], c: number) => out.poly(pts.map(([x, y]) => [x, y + 9] as [number, number]), c),
    rim: (c: number, dx: number, dy: number) => out.rim(c, dx, dy),
    outline: (c: number) => out.outline(c),
  };
  const f = frame % 2;
  // Broom: handle and a fan of straw at the back.
  b.line(4, 15, 31, 12, P.wood[2]!);
  b.line(4, 16, 31, 13, P.wood[3]!);
  for (let k = 0; k < 6; k++) b.line(5, 15, 0, 11 + k * 1.6 + f * 0.6, P.thatch[3 - (k % 2)]!);
  b.vline(5, 13, 17, P.crimson[3]!);
  // Cape streaming behind.
  b.poly(
    [
      [14, 6],
      [17, 6],
      [16, 13],
      [6, 12 - f * 2],
      [9, 9],
    ],
    P.violet[1]!,
  );
  // Robe over the broom, a pointed boot in front.
  b.poly(
    [
      [14, 5],
      [20, 5],
      [22, 14],
      [12, 14],
    ],
    P.violet[2]!,
  );
  b.rect(21, 14, 4, 2, P.iron[1]!);
  b.set(25, 14, P.iron[1]!);
  // Arm gripping the handle.
  b.line(19, 7, 24, 12, P.violet[2]!);
  b.rect(24, 11, 2, 2, P.gremlin[3]!);
  // Head (green-skinned) and long hair.
  b.ellipse(15, 0, 7, 7, P.gremlin[3]!);
  b.set(20, 3, P.ink);
  b.set(21, 5, P.gremlin[2]!);
  b.rect(13, 2, 3, 7 + f, P.iron[1]!);
  // Pointed hat bent backward.
  b.ellipse(12, 0, 13, 3, P.iron[1]!);
  b.poly(
    [
      [14, 1],
      [21, 1],
      [12, -7],
    ],
    P.iron[1]!,
  );
  b.hline(15, 20, 0, P.pumpkin[3]!);
  b.rim(P.violet[3]!, -1, -1);
  b.outline(P.ink);
  return { buf: out, ax: 17, ay: 20 };
}

/** A small bat, wings up (frame 0) or down (frame 1). */
export function bat(frame: number): MonsterArt {
  const b = new PixelBuffer(13, 7);
  const c = P.violet[0]!;
  b.rect(5, 2, 3, 3, c);
  b.set(5, 1, c);
  b.set(7, 1, c);
  if (frame % 2 === 0) {
    b.line(4, 3, 0, 0, c);
    b.line(4, 4, 1, 2, c);
    b.line(8, 3, 12, 0, c);
    b.line(8, 4, 11, 2, c);
  } else {
    b.line(4, 3, 0, 5, c);
    b.line(4, 2, 1, 4, c);
    b.line(8, 3, 12, 5, c);
    b.line(8, 2, 11, 4, c);
  }
  b.set(5, 3, P.crimson[4]!);
  b.set(7, 3, P.crimson[4]!);
  return { buf: b, ax: 6, ay: 3 };
}

export type { CreatureSize } from "@reporealm/shared";
import type { CreatureSize } from "@reporealm/shared";

export function creature(size: CreatureSize, frame: number): MonsterArt {
  if (size === "S") {
    const b = new PixelBuffer(18, 14);
    const step = frame % 2;
    for (let k = 0; k < 3; k++) {
      b.line(5 + k * 3, 8, 3 + k * 3 - step, 12, P.ink);
      b.line(5 + k * 3, 8, 7 + k * 3 + step, 12, P.ink);
    }
    b.ellipse(3, 2, 12, 9, P.violet[2]!);
    b.ellipse(4, 3, 9, 6, P.teal[2]!);
    b.vline(9, 2, 10, P.violet[0]!);
    b.set(6, 4, P.teal[4]!);
    b.set(11, 4, P.teal[4]!);
    b.ellipse(13, 4, 5, 5, P.iron[1]!);
    b.set(15, 5, P.crimson[4]!);
    b.line(15, 4, 17, 0, P.ink);
    b.outline(P.ink);
    return { buf: b, ax: 9, ay: 13 };
  }
  if (size === "M") {
    const b = new PixelBuffer(22, 26);
    const bob = frame % 2;
    // Leaf cape and body.
    b.poly(
      [
        [6, 13 + bob],
        [16, 13 + bob],
        [18, 23],
        [4, 23],
      ],
      P.leaf[3]!,
    );
    b.rim(P.leaf[2]!, 1, 0, P.leaf[3]!);
    b.rect(8, 15 + bob, 6, 7, P.iron[1]!);
    b.rect(8, 22, 2, 3, P.iron[1]!);
    b.rect(12, 22, 2, 3, P.iron[1]!);
    // Pumpkin head with a glowing face.
    b.ellipse(3, 2 + bob, 16, 13, P.pumpkin[3]!);
    for (const x of [7, 11, 15]) b.vline(x, 3 + bob, 13 + bob, P.pumpkin[2]!);
    b.rim(P.pumpkin[2]!, 1, 1, P.pumpkin[3]!);
    b.rim(P.pumpkin[4]!, -1, -1, P.pumpkin[3]!);
    b.rect(10, 0 + bob, 2, 3, P.leaf[2]!);
    b.poly([[6, 8 + bob], [9, 8 + bob], [7.5, 5 + bob]], P.fire[4]!);
    b.poly([[12, 8 + bob], [15, 8 + bob], [13.5, 5 + bob]], P.fire[4]!);
    b.rect(7, 10 + bob, 8, 2, P.fire[4]!);
    b.set(9, 10 + bob, P.pumpkin[1]!);
    b.set(12, 11 + bob, P.pumpkin[1]!);
    b.outline(P.ink);
    return { buf: b, ax: 11, ay: 25 };
  }
  const b = new PixelBuffer(38, 28);
  const step = frame % 2;
  for (let k = 0; k < 4; k++) {
    const knee = 6 + k * 2;
    b.line(14, 14, 4 - k * 1 + step, knee, P.iron[1]!);
    b.line(4 - k + step, knee, 1 + k * 2, 22 + (k % 2) * 3, P.iron[1]!);
    b.line(22, 14, 32 + k - step, knee, P.iron[1]!);
    b.line(32 + k - step, knee, 34 - k * 2, 22 + (k % 2) * 3, P.iron[1]!);
    b.set(4 - k + step, knee - 1, P.crimson[2]!);
    b.set(32 + k - step, knee - 1, P.crimson[2]!);
  }
  b.ellipse(8, 3, 20, 16, P.violet[1]!);
  b.ellipse(10, 4, 14, 10, P.violet[2]!);
  b.poly([[17, 7], [20, 7], [18.5, 10], [20, 13], [17, 13], [18.5, 10]], P.crimson[3]!);
  b.ellipse(22, 10, 11, 9, P.iron[1]!);
  for (const [x, y] of [
    [25, 12],
    [28, 12],
    [26, 14],
    [29, 15],
  ] as [number, number][])
    b.set(x, y, P.crimson[4]!);
  b.rect(27, 17, 1, 3, P.bone[4]!);
  b.rect(30, 17, 1, 3, P.bone[4]!);
  b.outline(P.ink);
  return { buf: b, ax: 18, ay: 26 };
}
