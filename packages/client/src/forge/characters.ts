import type { Appearance, ClassName, HairStyle, Pose, View } from "@reporealm/shared";
import { hashString } from "@reporealm/shared";
import { ramp, type C, type Ramp } from "./color.ts";
import { P } from "./palette.ts";
import { PixelBuffer } from "./pixel.ts";

/** Character canvas and anchor (centre of the feet). */
export const CHAR_W = 26;
export const CHAR_H = 38;
export const CHAR_AX = 12;
export const CHAR_AY = 37;

export type { Pose, View };
export const POSE_FRAMES: Record<Pose, number> = { idle: 2, walk: 4, sit: 1, cast: 2, cheer: 2, wave: 2 };

export type { HairStyle };
export type Outfit = "tunic" | "robe" | "apron" | "vest";
export type Hat = "none" | "wizard" | "hood" | "feather" | "goggles" | "circlet" | "witch" | "bandana";
export type Item = "none" | "sword" | "staff" | "lute" | "wrench" | "wand" | "soulflame" | "mug" | "broom";

export interface Look {
  skin: Ramp;
  hair: Ramp;
  hairStyle: HairStyle;
  top: Ramp;
  bottom: Ramp;
  boots: Ramp;
  accent: Ramp;
  outfit: Outfit;
  hat: Hat;
  hatColor: Ramp;
  cape?: Ramp;
  beard?: boolean;
  item: Item;
  eye?: C;
}

export const SKINS: Ramp[] = [
  ramp("#7a4430", "#c8845a", "#f0b48a", "#ffd8b8"),
  ramp("#5a3020", "#a8643a", "#d08a5a", "#eab080"),
  ramp("#3a1e14", "#6e3e24", "#94583a", "#b87a54"),
  ramp("#24120c", "#4a2818", "#6a3c24", "#8c5636"),
];

/** Kept out of SKINS so no Adventurer is ever drawn green by accident. */
const GREEN_SKIN: Ramp = ramp("#1e3a14", "#3e6a24", "#6ea23a", "#9ccb52");

export const HAIRS: Record<string, Ramp> = {
  orange: ramp("#5a1a08", "#a8401a", "#e8702a", "#ffa850"),
  red: ramp("#3a0e12", "#7a1a20", "#b8303a", "#e8585a"),
  blonde: ramp("#6a4a10", "#b08a28", "#e8c048", "#fff0a0"),
  brown: ramp("#2a160c", "#4a2a16", "#6e4424", "#966438"),
  black: ramp("#0e0c14", "#1e1a28", "#34303e", "#56506a"),
  white: ramp("#5a5a6a", "#9a9aaa", "#d0d0dc", "#f4f4fa"),
  teal: ramp("#0e3a34", "#1e6a5a", "#3aa08a", "#7ad4b8"),
  blue: ramp("#10204a", "#22408a", "#3a6ad0", "#7aa4f0"),
  violet: ramp("#2a1440", "#4a2a72", "#7a4ab0", "#a87ad8"),
  pink: ramp("#5a1a3a", "#a03a6a", "#e06a9a", "#ffa8c8"),
};

const CLOTH: Record<string, Ramp> = {
  green: ramp("#0e2414", "#1e4a26", "#2e7a3a", "#52a852"),
  forest: ramp("#0e1c12", "#1a3420", "#2a5232", "#3e7244"),
  blue: ramp("#0e1838", "#1e3466", "#2e5aa0", "#5a8ad0"),
  sky: ramp("#1e3a5a", "#3a6a9a", "#6aa0d0", "#a8d0f0"),
  red: ramp("#3a0e14", "#6a1c22", "#a02a2a", "#d0503a"),
  violet: ramp("#1e1030", "#3a2058", "#5a3488", "#8a5ac0"),
  brown: ramp("#2a160c", "#4a2a18", "#6e4424", "#966038"),
  leather: ramp("#2a180c", "#5a3418", "#865028", "#b07a40"),
  white: ramp("#6a7488", "#a8b2c4", "#dce2ec", "#ffffff"),
  black: ramp("#0c0a12", "#1a1624", "#2c2638", "#463e58"),
  teal: ramp("#0c2a2a", "#1a4a48", "#2a7470", "#4aa49a"),
  gold: ramp("#4a2a08", "#8a5a10", "#c88a1a", "#f0c040"),
  gray: ramp("#1c1c24", "#34343e", "#50505e", "#747488"),
  cream: ramp("#6e5a3e", "#a8906a", "#d8c49a", "#f4e6c4"),
  plum: ramp("#2a0e24", "#4a1a40", "#7a2a62", "#a84a8a"),
  orange: ramp("#4a1a08", "#8a3410", "#c85a18", "#f08a2a"),
  moss: ramp("#14240f", "#2e4e1e", "#4a7a2a", "#6ea23a"),
};

/** The default costume for each Class. Hair and skin come from the person. */
export function classLook(cls: ClassName, seedName: string): Look {
  const h = hashString(seedName);
  const skin = SKINS[h % SKINS.length]!;
  const hairKeys = Object.keys(HAIRS);
  const hair = HAIRS[hairKeys[(h >>> 4) % hairKeys.length]!]!;
  const styles: HairStyle[] = ["spiky", "long", "bob", "bun", "pony", "curly", "swept"];
  const hairStyle = styles[(h >>> 8) % styles.length]!;
  const base: Look = {
    skin,
    hair,
    hairStyle,
    top: CLOTH.green!,
    bottom: CLOTH.brown!,
    boots: CLOTH.leather!,
    accent: CLOTH.gold!,
    outfit: "tunic",
    hat: "none",
    hatColor: CLOTH.brown!,
    item: "none",
  };
  switch (cls) {
    case "ghost-hunter":
      return { ...base, top: CLOTH.green!, bottom: CLOTH.brown!, cape: CLOTH.forest!, item: "sword", accent: CLOTH.leather! };
    case "illusionist":
      return { ...base, top: CLOTH.violet!, outfit: "robe", hat: "wizard", hatColor: CLOTH.violet!, item: "wand", accent: CLOTH.gold! };
    case "warlock":
      return { ...base, top: CLOTH.black!, outfit: "robe", hat: "hood", hatColor: CLOTH.black!, item: "soulflame", accent: CLOTH.plum! };
    case "artificer":
      return { ...base, top: CLOTH.sky!, bottom: CLOTH.gray!, outfit: "apron", hat: "goggles", hatColor: CLOTH.leather!, item: "wrench", accent: CLOTH.leather! };
    case "bard":
      return { ...base, top: CLOTH.red!, bottom: CLOTH.cream!, outfit: "vest", hat: "feather", hatColor: CLOTH.red!, item: "lute", accent: CLOTH.gold! };
    case "oracle":
      return { ...base, top: CLOTH.white!, outfit: "robe", hat: "circlet", hatColor: CLOTH.gold!, item: "staff", accent: CLOTH.sky! };
  }
}

/** Named looks for the hero and tavern regulars. */
export const LOOKS = {
  hero(): Look {
    return { ...classLook("ghost-hunter", "hero"), skin: SKINS[0]!, hair: HAIRS.orange!, hairStyle: "spiky" };
  },
  barkeep(): Look {
    return {
      skin: SKINS[1]!,
      hair: HAIRS.brown!,
      hairStyle: "bald",
      top: CLOTH.cream!,
      bottom: CLOTH.brown!,
      boots: CLOTH.leather!,
      accent: CLOTH.red!,
      outfit: "vest",
      hat: "bandana",
      hatColor: CLOTH.red!,
      beard: true,
      item: "mug",
    };
  },
  /** The two resident witches: Hazel brews in the Tavern, Morwen keeps the Haunted Forest. */
  witch(who: "hazel" | "morwen"): Look {
    const forest = who === "morwen";
    return {
      skin: forest ? GREEN_SKIN : SKINS[0]!,
      hair: forest ? HAIRS.black! : HAIRS.red!,
      hairStyle: "long",
      top: forest ? CLOTH.black! : CLOTH.plum!,
      bottom: CLOTH.black!,
      boots: CLOTH.black!,
      accent: forest ? CLOTH.moss! : CLOTH.orange!,
      outfit: "robe",
      hat: "witch",
      hatColor: forest ? CLOTH.black! : CLOTH.violet!,
      item: forest ? "broom" : "soulflame",
    };
  },
  withHair(look: Look, hair: string, style: HairStyle, skin = 0): Look {
    return { ...look, hair: HAIRS[hair]!, hairStyle: style, skin: SKINS[skin]! };
  },
};

interface Geo {
  /** Upper-body vertical offset. */
  b: number;
  legL: { x: number; lift: number };
  legR: { x: number; lift: number };
  armFar: { dx: number; dy: number; up: boolean };
  armNear: { dx: number; dy: number; up: boolean; reach: number };
  sit: boolean;
}

function geometry(pose: Pose, frame: number): Geo {
  const g: Geo = {
    b: 0,
    legL: { x: 8, lift: 0 },
    legR: { x: 13, lift: 0 },
    armFar: { dx: 0, dy: 0, up: false },
    armNear: { dx: 0, dy: 0, up: false, reach: 0 },
    sit: false,
  };
  switch (pose) {
    case "idle":
      g.b = frame % 2;
      break;
    case "walk": {
      const f = frame % 4;
      if (f === 0) {
        g.legR = { x: 14, lift: 1 };
        g.armNear.dx = -1;
        g.armFar.dx = 1;
      } else if (f === 2) {
        g.legL = { x: 9, lift: 1 };
        g.armNear.dx = 1;
        g.armFar.dx = -1;
      } else {
        g.b = -1;
        g.legL = { x: 9, lift: 0 };
        g.legR = { x: 12, lift: 0 };
      }
      break;
    }
    case "sit":
      g.sit = true;
      g.b = -2 + (frame % 2);
      break;
    case "cast":
      g.armNear = { dx: 0, dy: 0, up: true, reach: frame % 2 };
      g.armFar = { dx: 0, dy: 0, up: true };
      break;
    case "cheer":
      g.armNear = { dx: 0, dy: frame % 2 ? -1 : 0, up: true, reach: 1 };
      g.b = frame % 2 ? -1 : 0;
      break;
    case "wave":
      g.armNear = { dx: frame % 2, dy: 0, up: true, reach: 2 };
      break;
  }
  return g;
}

const OY = 8;

function layer(): PixelBuffer {
  return new PixelBuffer(CHAR_W, CHAR_H);
}

/** Shade a layer that was filled with r[2]: highlight on the left, shadow on the right and bottom. */
function shade(l: PixelBuffer, r: Ramp, light = true): PixelBuffer {
  const base = r[2]!;
  l.rim(r[1]!, 1, 0, base);
  l.rim(r[1]!, 0, 1, base);
  if (light) l.rim(r[3]!, -1, 0, base);
  return l;
}

function headLayer(look: Look, view: View, b: number): PixelBuffer {
  const l = layer();
  const y = 4 + OY + b;
  l.ellipse(5, y, 14, 12, look.skin[2]!);
  l.rim(look.skin[1]!, 1, 0, look.skin[2]!);
  l.rim(look.skin[1]!, 0, 1, look.skin[2]!);
  if (view === "front") {
    // Ear on the far side.
    l.rect(4, y + 6, 2, 2, look.skin[2]!);
    l.set(4, y + 7, look.skin[1]!);
    l.set(9, y + 4, look.skin[3]!);
    l.set(8, y + 5, look.skin[3]!);
  }
  return l;
}

function faceLayer(look: Look, b: number, pose: Pose, frame: number): PixelBuffer {
  const l = layer();
  const y = 4 + OY + b;
  const eye = look.eye ?? P.ink;
  const blink = pose === "idle" && frame === 1 && false;
  if (blink) {
    l.set(11, y + 7, eye);
    l.set(15, y + 7, eye);
  } else {
    l.rect(11, y + 6, 1, 2, eye);
    l.rect(15, y + 6, 1, 2, eye);
    l.set(12, y + 6, P.glint);
    l.set(16, y + 6, P.glint);
  }
  l.set(10, y + 8, look.skin[1]!);
  l.set(17, y + 8, look.skin[1]!);
  const mouth = pose === "cheer" || pose === "wave" ? look.skin[0]! : look.skin[1]!;
  l.set(13, y + 9, mouth);
  if (pose === "cheer" || pose === "wave") l.set(14, y + 9, mouth);
  if (look.beard) {
    l.rect(8, y + 8, 11, 3, look.hair[2]!);
    l.rect(9, y + 11, 9, 2, look.hair[2]!);
    l.rect(11, y + 13, 5, 1, look.hair[1]!);
    l.rect(12, y + 9, 3, 1, look.skin[0]!);
    l.rim(look.hair[1]!, 1, 0, look.hair[2]!);
    l.rim(look.hair[3]!, -1, 0, look.hair[2]!);
  }
  return l;
}

/** Hair over the head. Returns [behind-body layer, over-head layer]. */
function hairLayers(look: Look, view: View, b: number): [PixelBuffer, PixelBuffer] {
  const back = layer();
  const front = layer();
  const r = look.hair;
  const y = 4 + OY + b;
  const style = look.hat === "hood" ? "bald" : look.hairStyle;
  if (style === "bald") {
    if (view === "back") {
      front.ellipse(5, y, 14, 12, look.skin[2]!);
      front.rim(look.skin[1]!, 1, 0, look.skin[2]!);
      front.rim(look.skin[1]!, 0, 1, look.skin[2]!);
      if (look.beard) front.rect(7, y + 9, 10, 3, r[2]!);
    }
    return [back, front];
  }
  const cap = layer();
  // Base cap: covers the crown, cut flat above the eyes in front view.
  cap.ellipse(4, y - 2, 16, 13, r[2]!);
  if (view === "back") {
    cap.rect(5, y + 4, 14, 7, r[2]!);
  } else {
    for (let yy = y + 3; yy < y + 13; yy++) for (let x = 7; x < 20; x++) cap.put(x, yy, 0);
    for (let x = 8; x < 19; x++) cap.set(x, y + 3, r[2]!);
    // Sideburn on the far side.
    cap.rect(4, y + 3, 3, 6, r[2]!);
  }
  switch (style) {
    case "spiky":
      for (const [sx, sh] of [
        [6, 3],
        [9, 4],
        [12, 4],
        [15, 3],
        [18, 2],
      ] as [number, number][]) {
        cap.poly(
          [
            [sx - 2, y + 2],
            [sx + 2, y + 2],
            [sx + 1, y - 1 - sh],
          ],
          r[2]!,
        );
      }
      cap.poly(
        [
          [2, y + 5],
          [6, y + 1],
          [6, y + 6],
        ],
        r[2]!,
      );
      if (view === "front")
        for (const [bx, bl] of [
          [9, 2],
          [12, 3],
          [15, 2],
          [18, 2],
        ] as [number, number][])
          cap.poly(
            [
              [bx - 2, y + 3],
              [bx + 2, y + 3],
              [bx, y + 3 + bl],
            ],
            r[2]!,
          );
      break;
    case "long":
      back.rect(3, y + 3, 4, 17, r[2]!);
      back.rect(17, y + 3, 4, 14, r[2]!);
      if (view === "back") cap.rect(4, y + 6, 16, 14, r[2]!);
      if (view === "front") cap.rect(7, y + 3, 11, 2, r[2]!);
      shade(back, r);
      break;
    case "bob":
      cap.rect(4, y + 3, 4, 8, r[2]!);
      cap.rect(18, y + 3, 2, 6, r[2]!);
      if (view === "front") cap.rect(7, y + 3, 11, 2, r[2]!);
      if (view === "back") cap.rect(4, y + 6, 16, 6, r[2]!);
      break;
    case "bun":
      cap.ellipse(9, y - 5, 7, 6, r[2]!);
      if (view === "front") cap.rect(8, y + 3, 9, 1, r[2]!);
      break;
    case "pony":
      back.rect(2, y + 2, 4, 13, r[2]!);
      back.rect(3, y + 14, 3, 2, r[2]!);
      shade(back, r);
      if (view === "front") cap.rect(8, y + 3, 10, 2, r[2]!);
      if (view === "back") cap.rect(10, y + 8, 5, 12, r[2]!);
      break;
    case "curly":
      for (let k = 0; k < 7; k++) cap.ellipse(3 + k * 2.5, y - 3 + (k % 2), 5, 5, r[2]!);
      cap.ellipse(2, y + 2, 5, 7, r[2]!);
      cap.ellipse(17, y + 2, 5, 6, r[2]!);
      if (view === "front") cap.rect(8, y + 3, 10, 1, r[2]!);
      break;
    case "swept":
      cap.poly(
        [
          [4, y + 4],
          [19, y - 2],
          [21, y + 3],
          [12, y + 5],
        ],
        r[2]!,
      );
      if (view === "front") cap.rect(8, y + 3, 6, 2, r[2]!);
      break;
  }
  // Shine and shading.
  cap.rim(r[1]!, 1, 1, r[2]!);
  for (let x = 6; x < 12; x++) if (cap.get(x, y) === r[2]) cap.set(x, y, r[3]!);
  if (cap.get(7, y + 1) === r[2]) cap.set(7, y + 1, r[3]!);
  if (view === "front") {
    // Hair casts a one-pixel shadow onto the forehead.
    for (let x = 6; x < 19; x++)
      for (let yy = y + 2; yy < y + 10; yy++) {
        if (cap.opaque(x, yy) && !cap.opaque(x, yy + 1)) {
          front.set(x, yy + 1, look.skin[1]!);
          break;
        }
      }
  }
  front.blit(cap, 0, 0);
  return [back, front];
}

function hatLayer(look: Look, view: View, b: number): PixelBuffer {
  const l = layer();
  const r = look.hatColor;
  const y = 4 + OY + b;
  switch (look.hat) {
    case "wizard": {
      const brim = layer();
      brim.ellipse(1, y + 1, 22, 5, r[2]!);
      brim.rim(r[1]!, 0, 1, r[2]!);
      const cone = layer();
      cone.poly(
        [
          [5, y + 3],
          [19, y + 3],
          [15, y - 7],
          [20, y - 9],
          [13, y - 8],
        ],
        r[2]!,
      );
      shade(cone, r);
      cone.rect(6, y + 1, 12, 2, look.accent[2]!);
      cone.set(14, y - 3, P.glint);
      cone.set(13, y - 3, look.accent[3]!);
      cone.set(15, y - 3, look.accent[3]!);
      cone.set(14, y - 4, look.accent[3]!);
      cone.set(14, y - 2, look.accent[3]!);
      l.blit(brim, 0, 0);
      l.blit(cone, 0, 0);
      break;
    }
    case "hood": {
      l.ellipse(3, y - 2, 18, 15, r[2]!);
      l.rect(4, y + 8, 16, 6, r[2]!);
      shade(l, r);
      if (view === "front") {
        // Face opening in shadow, with glowing eyes.
        const face = layer();
        face.ellipse(9, y + 3, 11, 10, look.skin[1]!);
        face.rect(9, y + 3, 11, 3, look.skin[0]!);
        l.blit(face, 0, 0);
        l.rect(11, y + 6, 1, 2, P.green[4]!);
        l.rect(15, y + 6, 1, 2, P.green[4]!);
      }
      l.set(11, y - 1, r[3]!);
      l.set(10, y, r[3]!);
      break;
    }
    case "feather": {
      l.ellipse(5, y - 2, 15, 7, r[2]!);
      l.rect(5, y + 2, 15, 2, r[1]!);
      shade(l, r);
      // Feather sweeping back.
      l.poly(
        [
          [7, y - 1],
          [1, y - 7],
          [3, y - 8],
          [9, y - 2],
        ],
        P.gold[4]!,
      );
      l.line(2, y - 7, 8, y - 1, P.gold[2]!);
      break;
    }
    case "goggles": {
      if (view === "front") {
        l.rect(5, y + 3, 14, 2, r[1]!);
        l.ellipse(10, y + 1, 5, 5, P.brass[3]!);
        l.ellipse(14, y + 1, 5, 5, P.brass[3]!);
        l.rect(11, y + 2, 3, 3, P.glass[4]!);
        l.rect(15, y + 2, 3, 3, P.glass[4]!);
        l.set(11, y + 2, P.glint);
        l.set(15, y + 2, P.glint);
      } else {
        l.rect(4, y + 4, 16, 2, r[1]!);
      }
      break;
    }
    case "circlet": {
      if (view === "front") {
        l.rect(6, y + 2, 13, 1, P.gold[3]!);
        l.set(13, y + 1, P.soulfire[3]!);
        l.set(13, y + 2, P.soulfire[2]!);
      } else l.rect(5, y + 2, 15, 1, P.gold[2]!);
      break;
    }
    case "witch": {
      // Wide brim, a tall cone with a crooked tip, and a band with a gold buckle.
      l.ellipse(0, y + 1, 25, 5, r[2]!);
      l.poly(
        [
          [6, y + 3],
          [18, y + 3],
          [13, y - 7],
          [8, y - 13],
          [10, y - 6],
        ],
        r[2]!,
      );
      shade(l, r);
      l.rect(6, y + 1, 12, 2, look.accent[2]!);
      l.hline(6, 17, y + 1, look.accent[3]!);
      l.rect(11, y + 1, 3, 2, P.gold[4]!);
      l.set(12, y + 1, P.ink);
      break;
    }
    case "bandana": {
      l.ellipse(4, y - 1, 16, 8, r[2]!);
      l.rect(4, y + 3, 16, 2, r[2]!);
      shade(l, r);
      l.rect(3, y + 4, 2, 4, r[1]!);
      l.set(9, y + 1, P.glint);
      l.set(14, y, P.glint);
      break;
    }
    default:
      break;
  }
  return l;
}

function torsoLayer(look: Look, view: View, g: Geo): PixelBuffer {
  const l = layer();
  const y = 16 + OY + g.b;
  const top = look.top;
  if (look.outfit === "robe") {
    const bottom = g.sit ? y + 9 : 35 - (g.b < 0 ? 1 : 0);
    for (let yy = y; yy <= bottom; yy++) {
      const t = (yy - y) / Math.max(1, bottom - y);
      const half = 5 + t * 2.5 + (yy === y ? -1 : 0);
      l.hline(Math.round(12 - half), Math.round(11 + half), yy, top[2]!);
    }
    shade(l, top);
    l.hline(Math.round(12 - 7.5), Math.round(11 + 7.5), bottom, look.accent[2]!);
    if (view === "front") {
      l.vline(12, y + 1, bottom - 1, top[1]!);
      l.set(11, y, look.accent[3]!);
      l.set(12, y, look.accent[3]!);
      l.hline(8, 16, y + 5, look.accent[2]!);
    }
    return l;
  }
  l.rect(7, y, 10, 7, top[2]!);
  l.set(7, y, 0);
  l.set(16, y, 0);
  // Skirt of the tunic.
  l.rect(6, y + 5, 12, 3, top[2]!);
  shade(l, top);
  l.hline(7, 16, y + 5, look.accent[1]!);
  l.set(12, y + 5, look.accent[3]!);
  if (view === "front") {
    if (look.outfit === "vest") {
      l.rect(8, y, 3, 6, look.accent[2]!);
      l.rect(14, y, 3, 6, look.accent[2]!);
      l.vline(8, y, y + 5, look.accent[1]!);
      l.rect(11, y, 3, 2, look.skin[2]!);
    } else if (look.outfit === "apron") {
      l.rect(9, y + 1, 7, 9, look.accent[2]!);
      l.vline(15, y + 1, y + 9, look.accent[1]!);
      l.hline(9, 15, y + 9, look.accent[1]!);
      l.set(12, y + 4, P.brass[3]!);
    } else {
      l.set(11, y, top[1]!);
      l.set(12, y + 1, top[1]!);
      l.set(13, y, top[1]!);
    }
  }
  return l;
}

function capeLayer(look: Look, view: View, g: Geo): PixelBuffer {
  const l = layer();
  if (!look.cape) return l;
  const r = look.cape;
  const y = 16 + OY + g.b;
  if (view === "front") {
    l.poly(
      [
        [6, y],
        [9, y],
        [5, y + 12],
        [2, y + 11],
      ],
      r[2]!,
    );
    shade(l, r);
  } else {
    l.poly(
      [
        [6, y - 1],
        [18, y - 1],
        [20, y + 12],
        [4, y + 12],
      ],
      r[2]!,
    );
    shade(l, r);
    for (let x = 7; x < 18; x += 4) l.vline(x, y + 3, y + 11, r[1]!);
  }
  return l;
}

function legsLayer(look: Look, view: View, g: Geo): PixelBuffer {
  const l = layer();
  if (g.sit) {
    // Hips at seat height: thighs forward, shins hanging.
    l.rect(8, 29, 10, 3, look.bottom[2]!);
    l.rect(15, 32, 3, 2, look.bottom[2]!);
    l.rect(15, 34, 4, 2, look.boots[2]!);
    l.set(18, 35, look.boots[1]!);
    return l;
  }
  const robe = look.outfit === "robe";
  for (const [leg, side] of [
    [g.legL, 0],
    [g.legR, 1],
  ] as const) {
    const foot = 36 - leg.lift;
    const top = 31;
    const x = leg.x;
    if (!robe) {
      l.rect(x, top, 3, foot - top - 2, look.bottom[2]!);
      l.set(x + 2, top, look.bottom[1]!);
    }
    l.rect(x, foot - 2, 3, 3, look.boots[2]!);
    if (view === "front") l.set(x + 3, foot, look.boots[2]!);
    l.vline(x + 2, foot - 2, foot, look.boots[1]!);
    l.set(x, foot - 2, look.boots[3]!);
    void side;
  }
  return l;
}

function armLayer(look: Look, g: Geo, near: boolean): PixelBuffer {
  const l = layer();
  const a = near ? g.armNear : g.armFar;
  const y = 17 + OY + g.b + a.dy;
  const sleeve = look.outfit === "robe" ? look.top : look.top;
  if (a.up) {
    const reach = near ? g.armNear.reach : 0;
    const x = near ? 17 + a.dx + Math.min(reach, 1) : 4;
    const hy = y - 7 - (reach > 1 ? 0 : 0);
    l.rect(x, hy + 2, 2, 6, sleeve[2]!);
    l.vline(x + 1, hy + 2, hy + 7, sleeve[1]!);
    l.rect(x, hy, 2, 2, look.skin[2]!);
    l.set(x + 1, hy + 1, look.skin[1]!);
    if (near && reach > 1) {
      l.rect(x + 1, hy - 1, 2, 2, look.skin[2]!);
    }
    return l;
  }
  const x = near ? 17 + a.dx : 5 + a.dx;
  l.rect(x, y, 2, 4, sleeve[2]!);
  l.vline(x + 1, y, y + 3, sleeve[1]!);
  l.set(x, y, sleeve[3]!);
  l.rect(x, y + 4, 2, 2, look.skin[2]!);
  l.set(x + 1, y + 5, look.skin[1]!);
  return l;
}

function itemLayer(look: Look, view: View, g: Geo, pose: Pose, frame: number): { behind: PixelBuffer; front: PixelBuffer } {
  const behind = layer();
  const front = layer();
  const y = 17 + OY + g.b;
  const nearUp = g.armNear.up;
  const hx = 18 + g.armNear.dx;
  const hy = nearUp ? y - 7 : y + 4;
  switch (look.item) {
    case "sword": {
      const t = view === "front" ? front : behind;
      if (nearUp) {
        t.vline(hx + 1, hy - 9, hy - 1, P.iron[5]!);
        t.vline(hx + 2, hy - 8, hy - 1, P.iron[3]!);
        t.rect(hx, hy, 4, 1, P.brass[3]!);
      } else {
        t.line(hx + 2, hy + 1, hx + 6, hy + 5, P.iron[5]!);
        t.line(hx + 3, hy + 1, hx + 7, hy + 5, P.iron[3]!);
        t.rect(hx + 1, hy, 2, 2, P.brass[3]!);
        t.set(hx, hy + 2, P.brass[2]!);
      }
      break;
    }
    case "staff": {
      const t = view === "front" ? front : behind;
      const sx = nearUp ? hx + 1 : hx + 1;
      const top = (nearUp ? hy - 10 : y - 10) | 0;
      t.vline(sx, top + 3, nearUp ? hy + 6 : 36, P.wood[3]!);
      t.vline(sx + 1, top + 4, nearUp ? hy + 6 : 36, P.wood[2]!);
      t.ellipse(sx - 2, top - 2, 6, 6, P.soulfire[2]!);
      t.set(sx - 1, top - 1, P.soulfire[4]!);
      t.set(sx, top - 1, P.soulfire[3]!);
      break;
    }
    case "lute": {
      if (view === "back") {
        front.ellipse(8, y + 1, 9, 10, P.wood[3]!);
        front.ellipse(10, y + 4, 4, 4, P.darkWood[0]!);
        front.line(16, y - 1, 19, y - 7, P.wood[2]!);
      } else {
        behind.line(6, y + 8, 19, y - 6, P.wood[2]!);
        behind.line(7, y + 8, 20, y - 6, P.wood[3]!);
      }
      break;
    }
    case "wrench": {
      if (view !== "front") break;
      front.vline(hx + 1, hy + 1, hy + 6, P.iron[4]!);
      front.rect(hx, hy + 6, 3, 2, P.iron[4]!);
      front.set(hx + 1, hy + 7, 0);
      break;
    }
    case "wand": {
      if (view !== "front") break;
      const wx = hx + 2;
      const wy = nearUp ? hy - 4 : hy - 1;
      front.line(hx + 1, hy + 1, wx, wy, P.darkWood[3]!);
      front.set(wx, wy - 1, P.gold[4]!);
      front.set(wx - 1, wy - 1, P.gold[3]!);
      front.set(wx + 1, wy - 1, P.gold[3]!);
      front.set(wx, wy - 2, P.gold[3]!);
      if (pose === "cast" && frame % 2) {
        front.set(wx + 2, wy - 3, P.glint);
        front.set(wx - 2, wy - 4, P.gold[4]!);
      }
      break;
    }
    case "soulflame": {
      const fx = nearUp ? hx : hx;
      const fy = hy - 1;
      front.ellipse(fx - 1, fy - 3, 4, 4, P.green[3]!);
      front.set(fx, fy - 4, P.green[4]!);
      front.set(fx + 1, fy - 5, P.green[4]!);
      if (frame % 2) front.set(fx - 1, fy - 5, P.green[4]!);
      break;
    }
    case "mug": {
      if (view !== "front" || nearUp) break;
      front.rect(hx, hy - 1, 4, 5, P.wood[3]!);
      front.rect(hx, hy - 2, 4, 1, P.paper[4]!);
      front.vline(hx + 4, hy, hy + 2, P.wood[2]!);
      break;
    }
    case "broom": {
      // Held upright beside the body: a long handle and a straw head on the floor.
      const t = view === "front" ? front : behind;
      const bx = hx + 1;
      const top = Math.round(nearUp ? hy - 8 : y - 12);
      t.vline(bx, top, 31, P.wood[3]!);
      t.vline(bx + 1, top + 1, 31, P.wood[2]!);
      for (let k = -3; k <= 3; k++) t.line(bx, 31, bx + k, 36, P.thatch[3 + (k % 2 === 0 ? 1 : 0)]!);
      t.hline(bx - 1, bx + 2, 31, P.crimson[3]!);
      break;
    }
    default:
      break;
  }
  return { behind, front };
}

/** Draw one frame of a character. Facing right; mirror the result for left. */
export function drawCharacter(look: Look, view: View, pose: Pose, frame: number): PixelBuffer {
  const g = geometry(pose, frame);
  const out = layer();
  const head = headLayer(look, view, g.b);
  const [hairBack, hairFront] = hairLayers(look, view, g.b);
  const hat = hatLayer(look, view, g.b);
  const torso = torsoLayer(look, view, g);
  const cape = capeLayer(look, view, g);
  const legs = legsLayer(look, view, g);
  const armFar = armLayer(look, g, false);
  const armNear = armLayer(look, g, true);
  const items = itemLayer(look, view, g, pose, frame);
  shade(legs, look.bottom);

  if (view === "front") {
    out.blit(hairBack, 0, 0);
    out.blit(cape, 0, 0);
    out.blit(items.behind, 0, 0);
    out.blit(armFar, 0, 0);
    out.blit(legs, 0, 0);
    out.blit(torso, 0, 0);
    out.blit(head, 0, 0);
    out.blit(faceLayer(look, g.b, pose, frame), 0, 0);
    out.blit(hairFront, 0, 0);
    out.blit(hat, 0, 0);
    out.blit(armNear, 0, 0);
    out.blit(items.front, 0, 0);
  } else {
    out.blit(items.behind, 0, 0);
    out.blit(armNear, 0, 0);
    out.blit(legs, 0, 0);
    out.blit(torso, 0, 0);
    out.blit(head, 0, 0);
    out.blit(hairBack, 0, 0);
    out.blit(hairFront, 0, 0);
    out.blit(hat, 0, 0);
    out.blit(cape, 0, 0);
    out.blit(armFar, 0, 0);
    out.blit(items.front, 0, 0);
  }
  out.outline(P.ink);
  return out;
}

/** A head-and-shoulders crop for portraits (front view, idle). */
export function drawPortrait(look: Look): PixelBuffer {
  const full = drawCharacter(look, "front", "idle", 0);
  return full.crop(1, OY - 2, 24, 24);
}

const lookCache = new Map<string, Look>();

/** Turn the Server's description of a character into a Sprite Forge look (cached). */
export function lookFor(a: Appearance): Look {
  const key = `${a.preset ?? ""}|${a.cls}|${a.seed}|${a.hair ?? ""}|${a.hairStyle ?? ""}|${a.skin ?? ""}`;
  const hit = lookCache.get(key);
  if (hit) return hit;
  let look: Look;
  switch (a.preset) {
    case "hero":
      look = LOOKS.hero();
      break;
    case "barkeep":
      look = LOOKS.barkeep();
      break;
    case "hazel":
      look = LOOKS.witch("hazel");
      break;
    case "morwen":
      look = LOOKS.witch("morwen");
      break;
    default: {
      const base = classLook(a.cls, a.seed);
      look = {
        ...base,
        hair: (a.hair && HAIRS[a.hair]) || base.hair,
        hairStyle: a.hairStyle ?? base.hairStyle,
        skin: a.skin !== undefined ? (SKINS[a.skin] ?? base.skin) : base.skin,
      };
    }
  }
  lookCache.set(key, look);
  return look;
}
