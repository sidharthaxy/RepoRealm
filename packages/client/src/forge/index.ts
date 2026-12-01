import type { AreaLayout, Prop } from "@reporealm/shared";
import { Texture, TextureStyle } from "pixi.js";
import { CHAR_AX, CHAR_AY, drawCharacter, type Look, type Pose, type View } from "./characters.ts";
import { bubble, busyBadge, flame, heroArrow, heroRing, ring, shadow, spikeTrap, type BubbleKind, type FlameSize } from "./fx.ts";
import { bat, creature, familiar, ghost, gremlin, lich, witchFlying, type CreatureSize, type FamiliarPose } from "./monsters.ts";
import { PixelBuffer } from "./pixel.ts";
import type { Art } from "./props/common.ts";
import { archway, bones, brazier, chest, cobweb, grave, pillar, vaultDoor, wallTorch } from "./props/crypt.ts";
import { broom, bush, campfire, deadTree, fence, hut, lantern, log, mushroom, pine, pumpkin, rock, tree } from "./props/forest.ts";
import { bench, barrel, candelabra, candle, cauldron, chair, counter, crate, firewood, food, plant, signPost, standingBoard, stool, table, velvetRope, waystone } from "./props/tavern.ts";
import { pixelText } from "./text.ts";
import { P } from "./palette.ts";
import type { C } from "./color.ts";

TextureStyle.defaultOptions.scaleMode = "nearest";

export interface SpriteArt {
  tex: Texture;
  ax: number;
  ay: number;
  w: number;
  h: number;
}

export function toTexture(buf: PixelBuffer): Texture {
  const tex = Texture.from(buf.toCanvas());
  tex.source.scaleMode = "nearest";
  return tex;
}

/** Height of the surface a small prop stands on (tables, counters). */
export function surfaceHeight(layout: AreaLayout, p: Prop): number {
  for (const q of layout.props) {
    if (q === p) continue;
    if (Math.floor(q.i) === Math.floor(p.i) && Math.floor(q.j) === Math.floor(p.j)) {
      if (q.kind === "table") return 11;
      if (q.kind === "counter") return 19;
    }
  }
  return 0;
}

/** Turn a layout prop into art. Returns null for props drawn elsewhere (baked or animated). */
export function propArt(p: Prop, layout: AreaLayout, state: { lit?: boolean; open?: boolean } = {}): Art | null {
  const v = p.variant ?? 0;
  switch (p.kind) {
    case "table":
      return table(p.connect ?? 0, v);
    case "chair":
      return chair(p.facing ?? "+j", v);
    case "stool":
      return stool();
    case "counter":
      return counter(p.connect ?? 0);
    case "barrel":
      return barrel(v);
    case "crate":
      return crate(v);
    case "candle":
      return candle(surfaceHeight(layout, p));
    case "food":
      return food(v, surfaceHeight(layout, p), Math.floor(p.i * 31 + p.j * 17));
    case "cauldron":
      return cauldron();
    case "firewood":
      return firewood();
    case "sign":
      return p.facing ? null : signPost(Math.floor(p.i + p.j));
    case "waystone":
      return waystone();
    case "board":
      return standingBoard();
    case "torch":
      return wallTorch(p.facing ?? "+i", state.lit ?? true);
    case "pillar":
      return pillar();
    case "grave":
      return grave(v);
    case "bones":
      return bones(v);
    case "cobweb":
      return cobweb(v);
    case "chest":
      return chest(state.open ?? false);
    case "vault":
      return vaultDoor(state.open ?? false);
    case "brazier":
      return brazier();
    case "campfire":
      return campfire(layout.theme === "forest");
    case "tree":
      return tree(v);
    case "pine":
      return pine(v);
    case "deadtree":
      return deadTree(v);
    case "bush":
      return bush(v);
    case "rock":
      return rock(v);
    case "mushroom":
      return mushroom(v);
    case "pumpkin":
      return pumpkin(v, state.lit ?? true, surfaceHeight(layout, p));
    case "broom":
      return broom();
    case "fence":
      return fence(p.facing ?? "+j", v);
    case "hut":
      return hut(v, state.lit ?? true);
    case "lantern":
      return lantern(state.lit ?? true);
    case "log":
      return log(p.facing ?? "+j");
    case "rope":
      return velvetRope(p.facing ?? "+j");
    case "candelabra":
      return candelabra();
    case "bench":
      return bench();
    case "plant":
      return plant();
    case "archway":
      return archway(v);
    default:
      return null;
  }
}

/** Texture cache for everything the Sprite Forge makes. */
export class Forge {
  private cache = new Map<string, SpriteArt>();

  private art(key: string, make: () => { buf: PixelBuffer; ax: number; ay: number }): SpriteArt {
    const hit = this.cache.get(key);
    if (hit) return hit;
    const a = make();
    const s: SpriteArt = { tex: toTexture(a.buf), ax: a.ax, ay: a.ay, w: a.buf.w, h: a.buf.h };
    this.cache.set(key, s);
    return s;
  }

  fromBuffer(key: string, buf: PixelBuffer, ax = 0, ay = 0): SpriteArt {
    return this.art(key, () => ({ buf, ax, ay }));
  }

  character(id: string, look: Look, view: View, pose: Pose, frame: number, flip: boolean): SpriteArt {
    return this.art(`ch:${id}:${view}:${pose}:${frame}:${flip ? 1 : 0}`, () => {
      const b = drawCharacter(look, view, pose, frame);
      return { buf: flip ? b.flipX() : b, ax: flip ? b.w - 1 - CHAR_AX : CHAR_AX, ay: CHAR_AY };
    });
  }

  ghost(frame: number): SpriteArt {
    return this.art(`ghost:${frame}`, () => ghost(frame));
  }

  gremlin(frame: number, flip: boolean): SpriteArt {
    return this.art(`gremlin:${frame}:${flip}`, () => {
      const a = gremlin(frame);
      return flip ? { buf: a.buf.flipX(), ax: a.buf.w - 1 - a.ax, ay: a.ay } : a;
    });
  }

  lich(frame: number): SpriteArt {
    return this.art(`lich:${frame}`, () => lich(frame));
  }

  familiar(frame: number, pose: FamiliarPose, flip: boolean): SpriteArt {
    return this.art(`fam:${frame}:${pose}:${flip}`, () => {
      const a = familiar(frame, pose);
      return flip ? { buf: a.buf.flipX(), ax: a.buf.w - 1 - a.ax, ay: a.ay } : a;
    });
  }

  creature(size: CreatureSize, frame: number, flip: boolean): SpriteArt {
    return this.art(`cr:${size}:${frame}:${flip}`, () => {
      const a = creature(size, frame);
      return flip ? { buf: a.buf.flipX(), ax: a.buf.w - 1 - a.ax, ay: a.ay } : a;
    });
  }

  flame(size: FlameSize, frame: number): SpriteArt {
    return this.art(`flame:${size}:${frame}`, () => flame(size, frame));
  }

  spike(stage: number): SpriteArt {
    return this.art(`spike:${stage}`, () => spikeTrap(stage));
  }

  bubble(kind: BubbleKind): SpriteArt {
    return this.art(`bubble:${kind}`, () => bubble(kind));
  }

  busyBadge(): SpriteArt {
    return this.art("busy", () => busyBadge());
  }

  /**
   * Proximity voice over a character's head (Requirement 25): a tiny microphone with sound
   * waves while they speak, or crossed out in red while muted. Anchored at its bottom centre.
   */
  voiceBadge(kind: "speaking" | "muted"): SpriteArt {
    return this.art(`voice:${kind}`, () => {
      const b = new PixelBuffer(13, 10);
      b.rect(5, 1, 3, 5, P.iron[5]!);
      b.put(6, 0, P.iron[5]!);
      b.rect(4, 4, 1, 2, P.paper[3]!);
      b.rect(8, 4, 1, 2, P.paper[3]!);
      b.hline(5, 7, 6, P.paper[3]!);
      b.vline(6, 7, 8, P.paper[3]!);
      b.hline(5, 7, 8, P.paper[3]!);
      if (kind === "speaking") {
        for (const [x, c] of [[2, P.mana[3]!], [0, P.mana[2]!]] as const) b.vline(x, 2, 5, c);
        for (const [x, c] of [[10, P.mana[3]!], [12, P.mana[2]!]] as const) b.vline(x, 2, 5, c);
      } else for (let k = 0; k < 8; k++) b.put(2 + k, 1 + k, P.crimson[3]!);
      b.outline(P.ink);
      return { buf: b, ax: 6, ay: 9 };
    });
  }

  /** The red "LIVE" tag over a character sharing a Terminal_Stream (Requirement 32). Anchored at its bottom-left corner. */
  liveBadge(): SpriteArt {
    return this.art("live", () => {
      const text = pixelText("LIVE", P.glint, null);
      const b = new PixelBuffer(text.w + 6, text.h + 4);
      b.rect(1, 1, b.w - 2, b.h - 2, P.crimson[3]!);
      b.hline(1, b.w - 2, 1, P.crimson[4]!);
      b.blit(text, 3, 2);
      b.outline(P.ink);
      return { buf: b, ax: 0, ay: b.h - 1 };
    });
  }

  shadow(w: number): SpriteArt {
    return this.art(`shadow:${w}`, () => shadow(w));
  }

  ring(frame: number): SpriteArt {
    return this.art(`ring:${frame}`, () => ring(frame));
  }

  witchFlying(frame: number, flip: boolean): SpriteArt {
    return this.art(`witchfly:${frame}:${flip}`, () => {
      const a = witchFlying(frame);
      return flip ? { buf: a.buf.flipX(), ax: a.buf.w - 1 - a.ax, ay: a.ay } : a;
    });
  }

  bat(frame: number): SpriteArt {
    return this.art(`bat:${frame}`, () => bat(frame));
  }

  heroArrow(): SpriteArt {
    return this.art("hero:arrow", () => heroArrow());
  }

  heroRing(): SpriteArt {
    return this.art("hero:ring", () => heroRing());
  }

  text(str: string, color: C = P.glint): SpriteArt {
    return this.art(`txt:${color}:${str}`, () => {
      const b = pixelText(str, color);
      return { buf: b, ax: Math.floor(b.w / 2), ay: b.h };
    });
  }

  prop(key: string, make: () => Art | null): SpriteArt | null {
    const hit = this.cache.get(key);
    if (hit) return hit;
    const a = make();
    if (!a) return null;
    return this.art(key, () => a);
  }
}

export { lightTexture, fogTexture } from "./fx.ts";
export type { Look, Pose, View } from "./characters.ts";
