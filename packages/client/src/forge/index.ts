import type { AreaLayout, Prop } from "@reporealm/shared";
import { Texture, TextureStyle } from "pixi.js";
import { CHAR_AX, CHAR_AY, drawCharacter, type Look, type Pose, type View } from "./characters.ts";
import { bubble, busyBadge, flame, grabRing, heroArrow, heroRing, moonShaft, ring, shadow, spikeTrap, walkMarker, wisp, type BubbleKind, type FlameSize } from "./fx.ts";
import { banshee, horseman, mummy } from "./haunts.ts";
import { bat, creature, familiar, ghost, gremlin, lich, witchFlying, type CreatureSize, type FamiliarPose } from "./monsters.ts";
import { PixelBuffer } from "./pixel.ts";
import type { Art } from "./props/common.ts";
import { archway, bones, brazier, chest, cobweb, grave, pillar, vaultDoor, wallTorch } from "./props/crypt.ts";
import { broom, bush, campfire, deadTree, fence, hut, lantern, log, mushroom, pine, pumpkin, rock, tree } from "./props/forest.ts";
import { crier, scarecrow } from "./props/haunt.ts";
import { bench, barrel, candelabra, candle, cauldron, chair, counter, crate, firewood, food, plant, signPost, standingBoard, stool, table, velvetRope, waystone } from "./props/tavern.ts";
import { nameBoard, pixelText } from "./text.ts";
import { keeperPortrait } from "./ui.ts";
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
    case "crier":
      return crier();
    case "scarecrow":
      return scarecrow();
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

/** Index of a small (frame, flip) pair in a fast-path array. */
const fi = (frame: number, flip: boolean) => frame * 2 + (flip ? 1 : 0);

/**
 * Texture cache for everything the Sprite Forge makes. The renderer asks for animated art
 * every frame, so those lookups go through small arrays and maps first; only a miss builds
 * the string key (and draws).
 */
export class Forge {
  private cache = new Map<string, SpriteArt>();
  private fast = {
    ch: new Map<string, Map<Pose, SpriteArt[]>>(),
    ghost: [] as SpriteArt[],
    gremlin: [] as SpriteArt[],
    lich: [] as SpriteArt[],
    fam: new Map<FamiliarPose, SpriteArt[]>(),
    cr: new Map<CreatureSize, SpriteArt[]>(),
    haunt: new Map<string, SpriteArt[]>(),
    flame: new Map<FlameSize, SpriteArt[]>(),
    spike: [] as SpriteArt[],
    bubble: new Map<BubbleKind, SpriteArt>(),
    voice: new Map<string, SpriteArt>(),
    ring: [] as SpriteArt[],
    witch: [] as SpriteArt[],
    bat: [] as SpriteArt[],
    text: new Map<C, Map<string, SpriteArt>>(),
  };

  private list<K>(m: Map<K, SpriteArt[]>, k: K): SpriteArt[] {
    let a = m.get(k);
    if (!a) m.set(k, (a = []));
    return a;
  }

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
    let byPose = this.fast.ch.get(id);
    if (!byPose) this.fast.ch.set(id, (byPose = new Map()));
    const list = this.list(byPose, pose);
    const k = fi(frame, flip) * 2 + (view === "back" ? 1 : 0);
    return (list[k] ??= this.art(`ch:${id}:${view}:${pose}:${frame}:${flip ? 1 : 0}`, () => {
      const b = drawCharacter(look, view, pose, frame);
      return { buf: flip ? b.flipX() : b, ax: flip ? b.w - 1 - CHAR_AX : CHAR_AX, ay: CHAR_AY };
    }));
  }

  ghost(frame: number): SpriteArt {
    return (this.fast.ghost[frame] ??= this.art(`ghost:${frame}`, () => ghost(frame)));
  }

  gremlin(frame: number, flip: boolean): SpriteArt {
    return (this.fast.gremlin[fi(frame, flip)] ??= this.art(`gremlin:${frame}:${flip}`, () => {
      const a = gremlin(frame);
      return flip ? { buf: a.buf.flipX(), ax: a.buf.w - 1 - a.ax, ay: a.ay } : a;
    }));
  }

  lich(frame: number): SpriteArt {
    return (this.fast.lich[frame] ??= this.art(`lich:${frame}`, () => lich(frame)));
  }

  familiar(frame: number, pose: FamiliarPose, flip: boolean): SpriteArt {
    return (this.list(this.fast.fam, pose)[fi(frame, flip)] ??= this.art(`fam:${frame}:${pose}:${flip}`, () => {
      const a = familiar(frame, pose);
      return flip ? { buf: a.buf.flipX(), ax: a.buf.w - 1 - a.ax, ay: a.ay } : a;
    }));
  }

  creature(size: CreatureSize, frame: number, flip: boolean): SpriteArt {
    return (this.list(this.fast.cr, size)[fi(frame, flip)] ??= this.art(`cr:${size}:${frame}:${flip}`, () => {
      const a = creature(size, frame);
      return flip ? { buf: a.buf.flipX(), ax: a.buf.w - 1 - a.ax, ay: a.ay } : a;
    }));
  }

  /** A Halloween creature (Requirement 43). */
  haunt(kind: "horseman" | "mummy" | "banshee", frame: number, flip: boolean): SpriteArt {
    return (this.list(this.fast.haunt, kind)[fi(frame, flip)] ??= this.art(`haunt:${kind}:${frame}:${flip}`, () => {
      const a = kind === "horseman" ? horseman(frame) : kind === "mummy" ? mummy(frame) : banshee(frame);
      return flip ? { buf: a.buf.flipX(), ax: a.buf.w - 1 - a.ax, ay: a.ay } : a;
    }));
  }

  flame(size: FlameSize, frame: number): SpriteArt {
    return (this.list(this.fast.flame, size)[frame] ??= this.art(`flame:${size}:${frame}`, () => flame(size, frame)));
  }

  spike(stage: number): SpriteArt {
    return (this.fast.spike[stage] ??= this.art(`spike:${stage}`, () => spikeTrap(stage)));
  }

  bubble(kind: BubbleKind): SpriteArt {
    let a = this.fast.bubble.get(kind);
    if (!a) this.fast.bubble.set(kind, (a = this.art(`bubble:${kind}`, () => bubble(kind))));
    return a;
  }

  busyBadge(): SpriteArt {
    return this.art("busy", () => busyBadge());
  }

  /**
   * Proximity voice over a character's head (Requirement 25): a tiny microphone with sound
   * waves while they speak, or crossed out in red while muted. Anchored at its bottom centre.
   */
  voiceBadge(kind: "speaking" | "muted" | "private"): SpriteArt {
    let a = this.fast.voice.get(kind);
    if (!a) this.fast.voice.set(kind, (a = this.drawVoiceBadge(kind)));
    return a;
  }

  private drawVoiceBadge(kind: "speaking" | "muted" | "private"): SpriteArt {
    // In a private call (Requirement 65): a small gold padlock, so others know not to interrupt.
    if (kind === "private")
      return this.art("voice:private", () => {
        const b = new PixelBuffer(9, 10);
        b.rect(2, 0, 5, 1, P.gold[3]!);
        b.vline(1, 1, 4, P.gold[3]!);
        b.vline(7, 1, 4, P.gold[3]!);
        b.rect(0, 4, 9, 6, P.gold[4]!);
        b.rect(1, 5, 7, 4, P.gold[3]!);
        b.rect(4, 6, 1, 2, P.ink);
        b.outline(P.ink);
        return { buf: b, ax: 5, ay: 10 };
      });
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
    return (this.fast.ring[frame] ??= this.art(`ring:${frame}`, () => ring(frame)));
  }

  witchFlying(frame: number, flip: boolean): SpriteArt {
    return (this.fast.witch[fi(frame, flip)] ??= this.art(`witchfly:${frame}:${flip}`, () => {
      const a = witchFlying(frame);
      return flip ? { buf: a.buf.flipX(), ax: a.buf.w - 1 - a.ax, ay: a.ay } : a;
    }));
  }

  bat(frame: number): SpriteArt {
    return (this.fast.bat[frame] ??= this.art(`bat:${frame}`, () => bat(frame)));
  }

  heroArrow(): SpriteArt {
    return this.art("hero:arrow", () => heroArrow());
  }

  grabRing(frame: number): SpriteArt {
    return this.art(`hero:grab:${frame % 2}`, () => grabRing(frame));
  }

  heroRing(): SpriteArt {
    return this.art("hero:ring", () => heroRing());
  }

  walkMarker(exact: boolean, big: boolean): SpriteArt {
    return this.art(`walk:${exact ? 1 : 0}:${big ? 1 : 0}`, () => walkMarker(exact, big));
  }

  moonShaft(z: number, flip: boolean): SpriteArt {
    return this.art(`moon:${z}:${flip}`, () => {
      const a = moonShaft(z);
      return flip ? { buf: a.buf.flipX(), ax: a.buf.w - 1 - a.ax, ay: a.ay } : a;
    });
  }

  wisp(frame: number): SpriteArt {
    return this.art(`wisp:${frame}`, () => wisp(frame));
  }

  text(str: string, color: C = P.glint): SpriteArt {
    let byStr = this.fast.text.get(color);
    if (!byStr) this.fast.text.set(color, (byStr = new Map()));
    let a = byStr.get(str);
    if (!a)
      byStr.set(
        str,
        (a = this.art(`txt:${color}:${str}`, () => {
          const b = pixelText(str, color);
          return { buf: b, ax: Math.floor(b.w / 2), ay: b.h };
        })),
      );
    return a;
  }

  /** A door's or Portal's name board (Requirement 39.3). */
  board(name: string): SpriteArt {
    return this.art(`board:${name}`, () => {
      const b = nameBoard(name);
      return { buf: b, ax: Math.floor(b.w / 2), ay: b.h };
    });
  }

  keeperPortrait(id: string, look: Look): SpriteArt {
    return this.art(`keeper:${id}:${JSON.stringify(look)}`, () => keeperPortrait(look));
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
