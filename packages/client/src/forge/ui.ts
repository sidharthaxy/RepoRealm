import { pick, type C, type Ramp } from "./color.ts";
import { drawPortrait, type Look } from "./characters.ts";
import { creature, familiar, ghost, gremlin } from "./monsters.ts";
import { hash3 } from "./noise.ts";
import { P } from "./palette.ts";
import { PixelBuffer } from "./pixel.ts";

export type FrameStyle = "parchment" | "wood" | "dark" | "spirit";

/** A 24 × 24 nine-slice frame (slice 8). */
export function frame9(style: FrameStyle): PixelBuffer {
  const b = new PixelBuffer(24, 24);
  const frame: Ramp = style === "spirit" ? P.kiro : P.darkWood;
  for (let y = 0; y < 24; y++)
    for (let x = 0; x < 24; x++) {
      const e = Math.min(x, y, 23 - x, 23 - y);
      let c: C;
      if (e === 0) c = P.ink;
      else if (e <= 4) {
        let idx = 2;
        if (e === 1) idx = x < 23 - x && y < 23 - y ? 3.5 : 2.6;
        if (e === 4) idx = 0;
        if (y < 5 && e > 1 && e < 4) idx += 0.8;
        if (hash3(x, y, 3) > 0.85) idx -= 0.6;
        c = pick(frame, idx);
      } else if (e === 5) c = style === "parchment" ? pick(P.paper, 1) : pick(P.darkWood, 0);
      else {
        if (style === "parchment") {
          let idx = 3.2 + (hash3(x, y, 7) > 0.9 ? -0.7 : 0) + (hash3(x, y, 8) > 0.95 ? 0.8 : 0);
          if (e === 6) idx -= 0.6;
          c = pick(P.paper, idx);
        } else if (style === "wood") {
          let idx = 1.6 + ((y + 1) % 6 === 0 ? -1 : 0) + (hash3(x >> 2, y, 4) > 0.8 ? 0.4 : 0);
          c = pick(P.wood, idx);
        } else if (style === "spirit") {
          c = pick(P.paper, 3.2 + (hash3(x, y, 9) > 0.9 ? -0.6 : 0));
        } else {
          c = pick(P.darkWood, 1 + (hash3(x, y, 5) > 0.9 ? -0.6 : 0));
        }
      }
      b.put(x, y, c);
    }
  // Gold corner rivets.
  for (const [x, y] of [
    [2, 2],
    [20, 2],
    [2, 20],
    [20, 20],
  ] as [number, number][]) {
    b.rect(x, y, 2, 2, style === "spirit" ? P.kiro[4]! : P.gold[3]!);
    b.set(x, y, style === "spirit" ? P.glint : P.gold[5]!);
  }
  return b;
}

export type ButtonStyle = "wood" | "crimson" | "spirit" | "moss";

/** A 12 × 12 nine-slice button (slice 4). */
export function button9(style: ButtonStyle, pressed: boolean): PixelBuffer {
  const b = new PixelBuffer(12, 12);
  const r: Ramp = style === "crimson" ? P.crimson : style === "spirit" ? P.kiro : style === "moss" ? P.green : P.wood;
  for (let y = 0; y < 12; y++)
    for (let x = 0; x < 12; x++) {
      const e = Math.min(x, y, 11 - x, 11 - y);
      let c: C;
      if (e === 0) c = (x === 0 || x === 11) && (y === 0 || y === 11) ? 0 : P.ink;
      else if (!pressed && y === 1 && e === 1) c = pick(r, 4);
      else if (!pressed && y >= 9) c = pick(r, 0.6);
      else if (pressed && y <= 2) c = pick(r, 0.6);
      else c = pick(r, 2.4 + (hash3(x, y, 2) > 0.9 ? -0.4 : 0));
      b.put(x, y, c);
    }
  return b;
}

/** Scroll banner pieces: left end, repeating middle, right end. 40 px tall. */
export function scrollPieces(): { left: PixelBuffer; mid: PixelBuffer; right: PixelBuffer } {
  const H = 40;
  const band0 = 7;
  const band1 = 33;
  const mid = new PixelBuffer(8, H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < 8; x++) {
      if (y < band0 || y > band1) continue;
      let c: C;
      if (y === band0 || y === band1) c = P.ink;
      else if (y === band0 + 1) c = pick(P.paper, 4);
      else if (y === band1 - 1) c = pick(P.paper, 1);
      else if (y === band1 - 2) c = pick(P.paper, 2);
      else c = pick(P.paper, 3.2 + (hash3(x, y, 5) > 0.92 ? -0.6 : 0) + (y < band0 + 4 ? 0.4 : 0));
      mid.put(x, y, c);
    }
  const left = new PixelBuffer(22, H);
  // Tail behind the roll.
  left.poly(
    [
      [0, 11],
      [12, 11],
      [12, 36],
      [0, 36],
      [5, 23.5],
    ],
    pick(P.paper, 1.4),
  );
  left.poly(
    [
      [2, 12],
      [12, 12],
      [12, 15],
      [3, 15],
    ],
    pick(P.paper, 2.2),
  );
  // Band continuing to the right.
  for (let y = band0; y <= band1; y++) for (let x = 14; x < 22; x++) left.put(x, y, mid.get(x - 14, y));
  // The roll.
  for (let y = 3; y < H - 2; y++)
    for (let x = 9; x < 17; x++) {
      const u = (x - 9) / 7;
      const idx = 4 - Math.abs(u - 0.35) * 4.2;
      left.put(x, y, pick(P.paper, idx));
    }
  left.hline(9, 16, 3, pick(P.paper, 4));
  left.hline(9, 16, H - 3, pick(P.paper, 1));
  left.ellipse(10, 1, 6, 4, pick(P.paper, 2));
  left.ellipse(11, 2, 4, 2, pick(P.paper, 0.6));
  left.outline(P.ink);
  const right = left.flipX();
  return { left, mid, right };
}

export function heart(fill: "full" | "half" | "empty"): PixelBuffer {
  const b = new PixelBuffer(11, 10);
  const shape = (x: number, y: number) => {
    const rows = ["..XXX.XXX..", ".XXXXXXXXX.", ".XXXXXXXXX.", ".XXXXXXXXX.", "..XXXXXXX..", "...XXXXX...", "....XXX....", ".....X....."];
    return rows[y - 1]?.[x] === "X";
  };
  for (let y = 0; y < 10; y++)
    for (let x = 0; x < 11; x++) {
      if (!shape(x, y)) continue;
      let c: C;
      if (fill === "empty" || (fill === "half" && x > 5)) c = pick(P.crimson, 0.4);
      else c = y > 5 ? pick(P.crimson, 2) : pick(P.crimson, 3.4);
      b.put(x, y, c);
    }
  if (fill !== "empty") {
    b.put(2, 2, P.glint);
    b.put(3, 2, pick(P.crimson, 4));
    b.put(2, 3, pick(P.crimson, 4));
  }
  b.outline(P.ink);
  return b;
}

export function pip(on: boolean): PixelBuffer {
  const b = new PixelBuffer(9, 9);
  b.rect(1, 1, 7, 7, on ? pick(P.mana, 2.4) : pick(P.mana, 0.4));
  if (on) {
    b.rect(2, 2, 3, 1, P.mana[4]!);
    b.put(2, 3, P.mana[3]!);
    b.rect(2, 6, 5, 1, P.mana[1]!);
  }
  b.outline(P.ink);
  return b;
}

export type IconName =
  | "ghost"
  | "gremlin"
  | "lich"
  | "spike"
  | "xp"
  | "waystone"
  | "bounty"
  | "emote"
  | "familiar"
  | "card"
  | "gear"
  | "dice"
  | "back"
  | "map"
  | "meet"
  | "chat"
  | "close"
  | "flag"
  | "door"
  | "star"
  | "lock"
  | "scroll"
  | "creature"
  | "sun"
  | "moon"
  | "pumpkin"
  | "speaker"
  | "muted"
  /** Proximity voice (Requirement 25): the microphone, live or muted. */
  | "mic"
  | "mic-off"
  | "calendar"
  /** Almanac kinds (Requirement 36.1). */
  | "event"
  | "deadline"
  | "reminder"
  | "claim"
  | "milestone"
  | "hunt"
  | "google";

/** A Google event's badge: a pixel "G" on a white tile (a plain letter, not Google's logo). */
const G_ROWS = ["..XXXX..", ".XX..XX.", "XX......", "XX......", "XX..XXXX", "XX....XX", ".XX..XX.", "..XXXX.."];

/** 16 × 16 icons, drawn small and scaled by CSS. */
export function icon(name: IconName): PixelBuffer {
  const b = new PixelBuffer(16, 16);
  const fitInto = (src: PixelBuffer) => {
    const bb = src.bounds();
    if (!bb) return;
    const s = src.crop(bb.x, bb.y, bb.w, bb.h);
    if (s.w <= 16 && s.h <= 16) {
      b.blit(s, Math.floor((16 - s.w) / 2), Math.floor((16 - s.h) / 2));
      return;
    }
    // Downscale by two with nearest sampling for big sprites.
    const k = Math.ceil(Math.max(s.w / 16, s.h / 16));
    const out = new PixelBuffer(Math.ceil(s.w / k), Math.ceil(s.h / k));
    for (let y = 0; y < out.h; y++) for (let x = 0; x < out.w; x++) out.put(x, y, s.get(x * k + Math.floor(k / 2), y * k + Math.floor(k / 2)));
    b.blit(out, Math.floor((16 - out.w) / 2), Math.floor((16 - out.h) / 2));
  };
  switch (name) {
    case "ghost":
      fitInto(ghost(0).buf);
      break;
    case "gremlin": {
      const g = gremlin(0).buf;
      fitInto(g.crop(0, 3, 24, 16));
      break;
    }
    case "familiar":
      fitInto(familiar(0, "idle").buf);
      break;
    case "creature":
      fitInto(creature("M", 0).buf);
      break;
    case "lich": {
      b.ellipse(2, 1, 12, 11, P.bone[3]!);
      b.rim(P.bone[2]!, 1, 1, P.bone[3]!);
      b.rect(4, 5, 3, 3, P.ink);
      b.rect(9, 5, 3, 3, P.ink);
      b.put(5, 6, P.soulfire[3]!);
      b.put(10, 6, P.soulfire[3]!);
      b.rect(5, 11, 6, 3, P.bone[3]!);
      for (let x = 5; x < 11; x += 2) b.put(x, 12, P.ink);
      b.poly([[2, 4], [0, -1], [4, 2]], P.violet[3]!);
      b.poly([[14, 4], [16, -1], [12, 2]], P.violet[3]!);
      b.outline(P.ink);
      break;
    }
    case "spike":
      b.rect(1, 12, 14, 3, P.iron[2]!);
      for (const x of [2, 6, 10]) {
        b.poly([[x, 12], [x + 4, 12], [x + 2, 3]], P.iron[4]!);
        b.vline(x + 1, 8, 11, P.iron[5]!);
      }
      b.outline(P.ink);
      break;
    case "xp":
      b.poly([[8, 1], [14, 8], [8, 15], [2, 8]], P.gold[3]!);
      b.poly([[8, 1], [8, 15], [2, 8]], P.gold[4]!);
      b.poly([[8, 4], [11, 8], [8, 12], [5, 8]], P.gold[5]!);
      b.outline(P.ink);
      break;
    case "waystone":
      b.rect(5, 3, 6, 11, P.coldStone[3]!);
      b.rect(5, 3, 2, 11, P.coldStone[4]!);
      b.rect(3, 13, 10, 2, P.coldStone[2]!);
      for (const y of [5, 8, 11]) b.rect(7, y, 2, 1, P.soulfire[3]!);
      b.poly([[8, -1], [10, 1], [8, 3], [6, 1]], P.soulfire[3]!);
      b.outline(P.ink);
      break;
    case "bounty":
    case "scroll":
      b.rect(3, 3, 10, 10, P.paper[3]!);
      b.rect(1, 2, 3, 12, P.paper[2]!);
      b.rect(12, 2, 3, 12, P.paper[2]!);
      for (const y of [5, 7, 9]) b.hline(5, 10, y, P.paper[0]!);
      if (name === "bounty") b.rect(7, 10, 3, 3, P.crimson[3]!);
      b.outline(P.ink);
      break;
    case "emote":
      b.rect(4, 6, 8, 7, P.paper[4]!);
      for (const x of [4, 6, 8, 10]) b.rect(x, 2 + (x === 4 ? 2 : 0), 2, 6, P.paper[4]!);
      b.rect(1, 7, 3, 2, P.paper[4]!);
      b.rim(P.paper[2]!, 1, 1);
      b.outline(P.ink);
      break;
    case "card":
      b.rect(2, 2, 12, 12, P.paper[3]!);
      b.rect(4, 4, 4, 5, P.crimson[3]!);
      b.ellipse(4, 3, 4, 3, P.pumpkin[3]!);
      b.hline(9, 12, 5, P.paper[0]!);
      b.hline(9, 12, 7, P.paper[0]!);
      b.hline(4, 12, 11, P.paper[0]!);
      b.outline(P.ink);
      break;
    case "gear":
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        b.rect(Math.round(7 + Math.cos(a) * 6), Math.round(7 + Math.sin(a) * 6), 2, 2, P.iron[4]!);
      }
      b.ellipse(3, 3, 10, 10, P.iron[4]!);
      b.ellipse(6, 6, 4, 4, P.iron[1]!);
      b.outline(P.ink);
      break;
    case "dice":
      b.rect(2, 2, 12, 12, P.paper[4]!);
      b.rim(P.paper[2]!, 1, 1);
      for (const [x, y] of [
        [4, 4],
        [10, 4],
        [7, 7],
        [4, 10],
        [10, 10],
      ] as [number, number][])
        b.rect(x, y, 2, 2, P.crimson[2]!);
      b.outline(P.ink);
      break;
    case "back":
      b.poly([[1, 8], [8, 1], [8, 5], [15, 5], [15, 11], [8, 11], [8, 15]], P.glint);
      b.outline(P.ink);
      break;
    case "map":
      // A folded parchment map with a dotted trail to a red cross.
      b.rect(1, 3, 14, 11, P.paper[3]!);
      b.rect(6, 2, 4, 11, P.paper[4]!);
      b.vline(5, 3, 13, P.paper[1]!);
      b.vline(10, 2, 13, P.paper[1]!);
      for (const [x, y] of [[3, 11], [4, 9], [6, 8], [8, 9]] as [number, number][]) b.put(x, y, P.wood[1]!);
      for (let k = 0; k < 3; k++) {
        b.put(11 + k, 5 + k, P.crimson[3]!);
        b.put(13 - k, 5 + k, P.crimson[3]!);
      }
      b.outline(P.ink);
      break;
    case "meet":
      // Two people at a table.
      b.ellipse(1, 2, 5, 5, P.paper[4]!);
      b.ellipse(10, 2, 5, 5, P.paper[4]!);
      b.rect(1, 7, 5, 4, P.crimson[3]!);
      b.rect(10, 7, 5, 4, P.violet[3]!);
      b.rect(3, 10, 10, 2, P.wood[3]!);
      b.rect(4, 12, 2, 3, P.wood[2]!);
      b.rect(10, 12, 2, 3, P.wood[2]!);
      b.rect(7, 8, 2, 2, P.gold[4]!);
      b.outline(P.ink);
      break;
    case "chat":
      b.rect(1, 2, 14, 9, P.glint);
      b.poly([[4, 10], [8, 10], [4, 14]], P.glint);
      for (const x of [4, 7, 10]) b.rect(x, 6, 2, 2, P.ink);
      b.outline(P.ink);
      break;
    case "close":
      for (let k = 0; k < 10; k++) {
        b.rect(3 + k, 3 + k, 2, 2, P.glint);
        b.rect(12 - k, 3 + k, 2, 2, P.glint);
      }
      b.outline(P.ink);
      break;
    case "flag":
      b.vline(3, 1, 15, P.wood[3]!);
      b.poly([[4, 2], [14, 5], [4, 9]], P.crimson[3]!);
      b.outline(P.ink);
      break;
    case "door":
      b.rect(3, 2, 10, 13, P.wood[3]!);
      b.ellipse(3, 0, 10, 6, P.wood[3]!);
      b.vline(8, 2, 14, P.wood[1]!);
      b.put(10, 9, P.gold[4]!);
      b.outline(P.ink);
      break;
    case "star":
      b.poly([[8, 0], [10, 6], [16, 6], [11, 10], [13, 16], [8, 12], [3, 16], [5, 10], [0, 6], [6, 6]], P.gold[4]!);
      b.outline(P.ink);
      break;
    case "lock":
      b.rect(3, 7, 10, 8, P.gold[3]!);
      b.ring(4, 1, 8, 10, P.iron[4]!);
      b.rect(7, 10, 2, 3, P.ink);
      b.outline(P.ink);
      break;
    case "sun":
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        b.line(8 + Math.cos(a) * 5, 8 + Math.sin(a) * 5, 8 + Math.cos(a) * 7, 8 + Math.sin(a) * 7, P.gold[4]!);
      }
      b.ellipse(4, 4, 8, 8, P.gold[4]!);
      b.ellipse(5, 5, 4, 4, P.gold[5]!);
      b.outline(P.ink);
      break;
    case "moon":
      b.ellipse(2, 2, 12, 12, P.snow[2]!);
      b.ellipse(6, 0, 11, 11, 0);
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (b.get(x, y) !== 0 && (x - 6) ** 2 + (y - 5) ** 2 < 30) b.put(x, y, 0);
      b.put(4, 9, P.snow[0]!);
      b.put(5, 11, P.snow[0]!);
      b.outline(P.ink);
      break;
    case "pumpkin":
      b.ellipse(1, 4, 14, 11, P.pumpkin[3]!);
      for (const x of [5, 8, 11]) b.vline(x, 5, 13, P.pumpkin[2]!);
      b.rect(7, 1, 2, 4, P.leaf[3]!);
      b.poly([[3, 9], [6, 9], [4.5, 6]], P.fire[4]!);
      b.poly([[10, 9], [13, 9], [11.5, 6]], P.fire[4]!);
      b.rect(4, 11, 8, 2, P.fire[4]!);
      b.outline(P.ink);
      break;
    case "speaker":
    case "muted":
      // A speaker cone with sound waves, or with a red cross when muted.
      b.rect(1, 6, 3, 5, P.iron[3]!);
      b.rect(1, 6, 1, 5, P.iron[4]!);
      for (let k = 0; k < 4; k++) b.vline(4 + k, 5 - k, 11 + k, P.paper[4]!);
      b.vline(8, 2, 14, P.paper[2]!);
      if (name === "speaker") {
        for (let y = 6; y <= 10; y++) b.put(11, y, P.glint);
        b.put(10, 5, P.glint);
        b.put(10, 11, P.glint);
        for (let y = 5; y <= 11; y++) b.put(14, y, P.glint);
        b.put(13, 4, P.glint);
        b.put(13, 12, P.glint);
        b.put(12, 3, P.glint);
        b.put(12, 13, P.glint);
      } else {
        for (let k = 0; k < 5; k++) {
          b.rect(10 + k, 6 + k, 2, 1, P.crimson[3]!);
          b.rect(14 - k, 6 + k, 2, 1, P.crimson[3]!);
        }
      }
      b.outline(P.ink);
      break;
    case "mic":
    case "mic-off":
      // A round-headed microphone on a stand, with a red slash when muted.
      b.rect(5, 1, 6, 9, P.iron[4]!);
      b.rect(6, 0, 4, 1, P.iron[4]!);
      b.rect(6, 10, 4, 1, P.iron[4]!);
      b.vline(5, 1, 9, P.iron[5]!);
      for (const y of [3, 5, 7]) b.hline(7, 9, y, P.iron[2]!);
      b.rect(3, 7, 1, 4, P.paper[2]!);
      b.rect(12, 7, 1, 4, P.paper[2]!);
      b.hline(4, 11, 12, P.paper[2]!);
      b.vline(7, 12, 14, P.paper[2]!);
      b.vline(8, 12, 14, P.paper[2]!);
      b.hline(4, 11, 15, P.paper[3]!);
      if (name === "mic-off") for (let k = 0; k < 13; k++) b.rect(1 + k, 1 + k, 2, 1, P.crimson[3]!);
      else {
        b.put(1, 4, P.glint);
        b.put(1, 5, P.glint);
        b.put(14, 4, P.glint);
        b.put(14, 5, P.glint);
      }
      b.outline(P.ink);
      break;
    case "calendar":
      // A wall calendar: binder rings over a crimson header, a grid of days, today marked.
      b.rect(2, 3, 12, 12, P.paper[4]!);
      b.rect(2, 3, 12, 3, P.crimson[3]!);
      b.hline(2, 13, 3, P.crimson[4]!);
      b.hline(2, 13, 14, P.paper[2]!);
      for (let row = 0; row < 3; row++) for (let col = 0; col < 4; col++) b.rect(3 + col * 3, 7 + row * 2, 2, 1, row === 1 && col === 2 ? P.crimson[3]! : P.paper[1]!);
      for (const x of [4, 10]) b.rect(x, 1, 2, 3, P.iron[4]!);
      b.outline(P.ink);
      break;
    case "event":
      // A lit candle in a brass dish.
      b.rect(6, 6, 4, 8, P.bone[3]!);
      b.vline(6, 6, 13, P.bone[4]!);
      b.put(9, 7, P.bone[4]!);
      b.put(9, 8, P.bone[4]!);
      b.rect(3, 13, 10, 2, P.brass[3]!);
      b.hline(3, 12, 13, P.brass[4]!);
      b.put(7, 5, P.ink);
      b.poly([[7.5, 0], [10, 3.5], [7.5, 5.5], [5, 3.5]], P.fire[3]!);
      b.rect(7, 3, 2, 2, P.fire[5]!);
      b.outline(P.ink);
      break;
    case "deadline":
      // An hourglass running out.
      b.rect(3, 1, 10, 2, P.wood[4]!);
      b.rect(3, 13, 10, 2, P.wood[4]!);
      b.vline(3, 3, 12, P.wood[2]!);
      b.vline(12, 3, 12, P.wood[2]!);
      b.poly([[4, 3], [12, 3], [8, 8]], P.glass[4]!);
      b.poly([[4, 13], [12, 13], [8, 8]], P.glass[4]!);
      b.poly([[6, 4], [10, 4], [8, 6.5]], P.gold[4]!);
      b.vline(8, 7, 11, P.gold[4]!);
      b.poly([[5, 13], [11, 13], [8, 10]], P.gold[3]!);
      b.outline(P.ink);
      break;
    case "reminder":
      // A brass bell.
      b.rect(7, 0, 2, 2, P.brass[2]!);
      b.ellipse(4, 1, 8, 8, P.gold[3]!);
      b.rect(4, 5, 8, 6, P.gold[3]!);
      b.rect(2, 10, 12, 2, P.gold[3]!);
      b.vline(5, 3, 10, P.gold[5]!);
      b.hline(3, 12, 11, P.gold[2]!);
      b.rect(7, 12, 2, 2, P.brass[2]!);
      b.outline(P.ink);
      break;
    case "claim":
      // A short sword: this fight is yours.
      b.line(5, 10, 13, 2, P.iron[5]!);
      b.line(6, 10, 13, 3, P.iron[4]!);
      b.line(5, 11, 13, 3, P.iron[3]!);
      b.line(2, 9, 6, 13, P.gold[3]!);
      b.line(2, 13, 4, 11, P.wood[3]!);
      b.rect(1, 14, 2, 2, P.gold[4]!);
      b.outline(P.ink);
      break;
    case "milestone":
      // A swallow-tailed gold banner on a pole.
      b.vline(4, 1, 14, P.wood[2]!);
      b.poly([[5, 2], [14, 2], [11, 5.5], [14, 9], [5, 9]], P.gold[3]!);
      b.hline(5, 12, 2, P.gold[5]!);
      b.rect(7, 4, 2, 2, P.crimson[3]!);
      b.rect(2, 14, 6, 2, P.moss[3]!);
      b.outline(P.ink);
      break;
    case "hunt":
      // The blood moon of a Blood_Moon_Hunt.
      b.ellipse(1, 1, 14, 14, P.crimson[3]!);
      b.ellipse(4, 4, 3, 3, P.crimson[2]!);
      b.ellipse(9, 7, 4, 3, P.crimson[2]!);
      b.ellipse(5, 10, 2, 2, P.crimson[2]!);
      for (const [x, y] of [
        [4, 2],
        [3, 3],
        [2, 4],
        [2, 5],
      ] as [number, number][])
        b.put(x, y, P.crimson[4]!);
      b.outline(P.ink);
      break;
    case "google":
      b.rect(1, 1, 14, 14, P.snow[2]!);
      b.hline(1, 14, 14, P.snow[0]!);
      G_ROWS.forEach((row, y) => {
        for (let x = 0; x < row.length; x++) if (row[x] === "X") b.put(4 + x, 4 + y, P.blue[3]!);
      });
      b.outline(P.ink);
      break;
  }
  return b;
}

/** A 14 × 14 moon in one of eight phases (0 new, 2 first quarter, 4 full, 6 last quarter). */
export function moonPhaseIcon(phase: number): PixelBuffer {
  const b = new PixelBuffer(14, 14);
  const r = 5.5;
  const theta = ((((phase % 8) + 8) % 8) / 8) * Math.PI * 2;
  for (let y = 0; y < 14; y++)
    for (let x = 0; x < 14; x++) {
      const dx = x + 0.5 - 7;
      const dy = y + 0.5 - 7;
      if (dx * dx + dy * dy > r * r) continue;
      const u = dx / r;
      const edge = Math.sqrt(Math.max(0, 1 - (dy / r) ** 2));
      // Waxing: lit right of the terminator; waning: lit left of it.
      const lit = theta <= Math.PI ? u > Math.cos(theta) * edge : u < -Math.cos(theta) * edge;
      b.put(x, y, lit ? (hash3(x, y, 11) > 0.85 ? P.snow[1]! : P.snow[2]!) : P.iron[1]!);
    }
  b.outline(P.ink);
  return b;
}

/** A Keeper's portrait on their signpost or plaque (Requirement 50.3). */
export function keeperPortrait(look: Look): { buf: PixelBuffer; ax: number; ay: number } {
  const buf = portrait(look);
  buf.outline(P.ink);
  return { buf, ax: 12, ay: 24 };
}

/** Portrait: head and shoulders over a dark backdrop, 24 × 24. */
export function portrait(look: Look): PixelBuffer {
  const b = new PixelBuffer(24, 24);
  for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) b.put(x, y, pick(P.plaster, 0.6 + (y / 24) * 0.8 + (hash3(x, y, 1) > 0.9 ? 0.4 : 0)));
  b.blit(drawPortrait(look), 0, 0);
  return b;
}
