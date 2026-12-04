import type { Appearance, AreaLayout, DayPhase, KeeperInfo, PortalHealth, Prop } from "@reporealm/shared";
import { daylightAt, hashString, JACK_VARIANTS, lightIsBurning, skyAlphas } from "@reporealm/shared";
import type { SkyKind } from "../forge/decals.ts";
import { Application, ColorMatrixFilter, Container, Graphics, Rectangle, RenderTexture, Sprite, Texture, TilingSprite } from "pixi.js";
import { surroundTile } from "../forge/surroundings.ts";
import { bakeBackdrop, BAKED_PROPS, wallBlock } from "../forge/ground.ts";
import { Forge, fogTexture, lightTexture, propArt, toTexture, type SpriteArt } from "../forge/index.ts";
import { HH, HW, isoX, isoY } from "../forge/iso.ts";
import { boardAt } from "./boards.ts";
import { P } from "../forge/palette.ts";
import { hex } from "../forge/color.ts";
import { ambientFor, AMBIENT, blendColor, FLAME_KINDS, forestVoid, hasDaylight, layoutLights, PORTAL_GLOW, WINDOW_LIGHT, type LightDef, type PhaseColors } from "./lights.ts";
import { batsIn, floorFog, shaftsOf } from "./ambience.ts";
import { spookScale, type Spookiness } from "../store/prefs.ts";
import type { Entity, FxEvent, WorldState } from "./model.ts";
import { lookFor, POSE_FRAMES, type Look } from "../forge/characters.ts";
import type { FamiliarPose } from "../forge/monsters.ts";

/** How far the view may be pushed from the player, in world pixels (about 12 tiles). */
const PAN_LIMIT = 400;

const NATIVE_W = 480;
const NATIVE_H = 270;

interface PropView {
  sprites: Sprite[];
  prop: Prop;
  tall: boolean;
  z: number;
}

interface EntityView {
  root: Container;
  body: Sprite;
  shadow: Sprite;
  name?: Sprite;
  nameText?: string;
  bubble?: Sprite;
  bubbleKind?: string;
  bar?: Graphics;
  badge?: Sprite;
  /** The busy marker: a tiny calendar beside the head (Requirement 36.5). */
  busy?: Sprite;
  /** The red "LIVE" tag of a Terminal_Stream (Requirement 32). */
  live?: Sprite;
  /** Proximity voice: speaking or muted, over the head (Requirement 25.3). */
  voice?: Sprite;
  voiceKind?: string;
  ring?: Sprite;
  /** Your character is being dragged: a green ring at its feet. */
  grab?: Sprite;
  seed: number;
  /** The frame this view was last drawn in (views not drawn this frame are removed). */
  stamp: number;
  nameColor?: number;
}

/** A name tag in `declutterNames`. */
type Tag = Sprite & { wx?: number; wy?: number; dy?: number };
const byDepth = (a: Tag, b: Tag) => b.wy! - a.wy!;

/** Clear colour of the scene pass outside the forest. */
const SCENE_CLEAR: [number, number, number, number] = [0.043, 0.039, 0.063, 1];
const LIGHT_CLEAR: [number, number, number, number] = [0, 0, 0, 1];
/** A colour moved part of the way to white. */
const towardWhite = (c: number, k: number): number => [16, 8, 0].reduce((out, sh) => out | (Math.round(((c >> sh) & 255) + (255 - ((c >> sh) & 255)) * k) << sh), 0);
const SURROUND_CLEAR: [number, number, number, number] = [0, 0, 0, 0];

interface Particle {
  s: Sprite;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  fade: boolean;
  /** Downward acceleration in pixels per second squared (0 for smoke). */
  g: number;
}

interface Floater {
  s: Sprite;
  x: number;
  y: number;
  life: number;
}

interface FlameView {
  s: Sprite;
  light: LightDef;
  size: "s" | "m" | "l" | "hearth";
}

interface Occluder {
  s: Sprite;
  z: number;
  rect: { x: number; y: number; w: number; h: number };
}

/** Draws WorldState. Owns no game state. */
export class IsoRenderer {
  readonly app = new Application();
  readonly forge = new Forge();
  private host!: HTMLElement;
  private dpr = 1;
  private zoomDev = 3;
  zoomBias = 0;
  private viewW = NATIVE_W;
  private viewH = NATIVE_H;

  private sceneRT!: RenderTexture;
  private lightRT!: RenderTexture;
  private view = new Container();
  private sceneSprite!: Sprite;
  private surroundRT!: RenderTexture;
  private surroundSprite!: Sprite;
  /** The world's shape, erased from the ground so the ground shows only around it. */
  private groundHole!: Sprite;
  private lightSprite!: Sprite;
  private glowLayer = new Container();
  private fogLayer = new Container();
  private labelLayer = new Container();

  private world = new Container();
  private backdrop = new Container();
  /** The ground around the Area (Requirement 54), tiled under everything and moving with the world. */
  private surround: TilingSprite | null = null;
  /** A Crypt's lava, glowing on its own. */
  private lavaGlow: TilingSprite | null = null;
  private surroundLayer = new Container();
  /** Ground tiles by theme, made once. */
  private surroundTex = new Map<string, { ground: Texture; lava: Texture | null }>();
  private backFx = new Container();
  private objects = new Container();
  private lightLayer = new Container();
  private ambient = new Sprite(Texture.WHITE);
  private lightTex!: Texture;
  private fogTex!: Texture;

  private layoutId = "";
  private layout: AreaLayout | null = null;
  private props: PropView[] = [];
  private occluders: Occluder[] = [];
  /** Wall blocks and props: they never move, so the ones off screen are skipped each frame. */
  private statics: Sprite[] = [];
  private lights: LightDef[] = [];
  private lightSprites: Sprite[] = [];
  private glowSprites: Sprite[] = [];
  private flames: FlameView[] = [];
  private shafts: Sprite[] = [];
  private overlays: { s: Sprite; frames: Texture[]; fps: number; sky?: SkyKind; portal?: { place: string; frames: (h: PortalHealth) => Texture[] } }[] = [];
  private staticLabels: { s: Sprite; x: number; y: number; near?: { x: number; y: number; r: number }; board?: boolean; zone?: string }[] = [];
  private fog: { s: Sprite; x: number; y: number; room?: string; drift: number; base: number }[] = [];
  private entities = new Map<string, EntityView>();
  private particles: Particle[] = [];
  private particlePool: Sprite[] = [];
  private floaters: Floater[] = [];
  private seenFx = new WeakSet<FxEvent>();
  /** Props whose art changes when their light goes on or off (torches, lanterns, hut windows, jack-o'-lanterns). */
  private switchProps = new Map<string, { view: PropView; lit: boolean }>();
  /** True when this Area gets daylight (outdoors, or indoors with a window). */
  private daylit = false;
  /** Sun strength used for light switching: 0 at night, and always 0 where no daylight reaches. */
  private sun = 0;
  private flyLayer = new Container();
  private vaultViews: PropView[] = [];
  private vaultOpen = false;
  private chestViews = new Map<string, Sprite>();

  camX = 0;
  camY = 0;
  private camInit = false;
  /** Spookiness (Requirement 45.3). */
  spookiness: Spookiness = "normal";

  /** No ambience at all: Low. */
  get reducedEffects(): boolean {
    return this.spookiness === "low";
  }

  /** 0 draws no ambience, 1 the usual, more at Max. */
  get spook(): number {
    return spookScale(this.spookiness);
  }
  /** The click-to-walk marker (in the glow layer, so it reads on dark floors). */
  private walkMarkerSprite: Sprite | null = null;
  showNames = true;
  /** A Blood_Moon_Hunt is on in this Forest: everything turns red. */
  bloodMoon = false;

  /** Rebuild the Area on the next frame (a topic sign changed, or a History_Replay began or ended). */
  invalidate(): void {
    this.layoutId = "";
  }

  /** The sepia "memory" look of a History_Replay (Requirement 34.4); null while live. */
  private memoryFilter: ColorMatrixFilter | null = null;

  private syncMemory(state: WorldState, t: number): void {
    if (!state.memory) {
      if (this.memoryFilter) {
        this.view.filters = [];
        this.memoryFilter.destroy();
        this.memoryFilter = null;
      }
      return;
    }
    if (!this.memoryFilter) {
      this.memoryFilter = new ColorMatrixFilter();
      this.memoryFilter.sepia(false);
      this.memoryFilter.brightness(0.92, true);
      this.view.filters = [this.memoryFilter];
    }
    // A slow flicker, like an old film; held still with reduced effects.
    this.memoryFilter.alpha = this.reducedEffects ? 1 : 0.9 + Math.sin(t * 1.3) * 0.06 + Math.sin(t * 7.1) * 0.02;
  }

  async init(host: HTMLElement): Promise<void> {
    this.host = host;
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    await this.app.init({
      resizeTo: host,
      background: "#0b0a10",
      antialias: false,
      resolution: this.dpr,
      autoDensity: true,
      preference: "webgl",
    });
    host.appendChild(this.app.canvas);
    this.app.canvas.style.imageRendering = "pixelated";

    this.lightTex = Texture.from(lightTexture());
    this.lightTex.source.scaleMode = "linear";
    this.fogTex = Texture.from(fogTexture());
    this.fogTex.source.scaleMode = "linear";

    this.world.addChild(this.backdrop, this.backFx, this.objects);
    this.objects.sortableChildren = true;
    this.lightLayer.addChild(this.ambient);

    this.sceneRT = RenderTexture.create({ width: NATIVE_W + 2, height: NATIVE_H + 2, scaleMode: "nearest" });
    this.lightRT = RenderTexture.create({ width: NATIVE_W + 2, height: NATIVE_H + 2, scaleMode: "nearest" });
    this.surroundRT = RenderTexture.create({ width: NATIVE_W + 2, height: NATIVE_H + 2, scaleMode: "nearest" });
    // These are resized on every zoom and window change. A sprite only notices its texture
    // changing size when the texture is dynamic: without it, the old size stayed, the scene was
    // squeezed and cut at the right and bottom, black showed past the ground, and the name boards
    // (drawn apart) no longer lined up with their doors.
    for (const rt of [this.sceneRT, this.lightRT, this.surroundRT]) rt.dynamic = true;
    this.surroundSprite = new Sprite(this.surroundRT);
    this.sceneSprite = new Sprite(this.sceneRT);
    this.lightSprite = new Sprite(this.lightRT);
    this.lightSprite.blendMode = "multiply";
    // Lights darken the rooms, not the ground around them. The ground is laid over the lit scene
    // with a hole where the world drew (`groundHole` erases it), so the lights multiply as they
    // always did. A mask on the light layer did this before and dimmed every room: a masked
    // sprite loses its multiply blend.
    this.groundHole = new Sprite(this.sceneRT);
    this.groundHole.blendMode = "erase";
    this.glowLayer.blendMode = "add";
    this.view.addChild(this.sceneSprite, this.lightSprite, this.surroundSprite, this.glowLayer, this.fogLayer, this.flyLayer, this.labelLayer);
    this.app.stage.addChild(this.view);
    this.resize();
    window.addEventListener("resize", () => this.resize());
    // The window isn't the only thing that resizes the world (a side pane, the browser's own zoom):
    // without this the canvas kept its old size and the page's black showed at the right and bottom.
    this.resizeObserver = new ResizeObserver(() => {
      this.app.resize();
      this.resize();
    });
    this.resizeObserver.observe(this.host);
  }

  private resizeObserver: ResizeObserver | null = null;

  /* ---------------- Looking around (Requirement 61) ---------------- */

  /** How far the view is pushed from the player, in world pixels. */
  private panX = 0;
  private panY = 0;
  /** A drag is in progress: the view stays where the hand puts it. */
  dragging = false;
  /** Your character is picked up and being dragged (Requirement 61.5). */
  selfGrabbed = false;
  private lastSelf: { x: number; y: number } | null = null;

  /** Move the view by a screen distance (a drag or a two-finger scroll). */
  panBy(dxScreen: number, dyScreen: number): void {
    const z = this.zoom;
    const lim = PAN_LIMIT;
    this.panX = Math.max(-lim, Math.min(lim, this.panX - dxScreen / z));
    this.panY = Math.max(-lim, Math.min(lim, this.panY - dyScreen / z));
  }

  /** Back to the player. */
  recenter(): void {
    this.panX = 0;
    this.panY = 0;
  }

  /** Whether the view has been moved away from the player. */
  get panned(): boolean {
    return Math.abs(this.panX) > 1 || Math.abs(this.panY) > 1;
  }

  private resize(): void {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    const auto = Math.max(2, Math.floor(Math.min((w * this.dpr) / NATIVE_W, (h * this.dpr) / NATIVE_H)));
    this.zoomDev = Math.max(2, auto + this.zoomBias);
    const zoom = this.zoomDev / this.dpr;
    this.viewW = Math.ceil(w / zoom) + 1;
    this.viewH = Math.ceil(h / zoom) + 1;
    this.sceneRT.resize(this.viewW + 2, this.viewH + 2);
    this.surroundRT.resize(this.viewW + 2, this.viewH + 2);
    this.lightRT.resize(this.viewW + 2, this.viewH + 2);
    this.view.scale.set(zoom);
  }

  setZoomBias(delta: number): void {
    this.zoomBias = Math.max(-1, Math.min(3, this.zoomBias + delta));
    this.resize();
  }

  get zoom(): number {
    return this.zoomDev / this.dpr;
  }

  /* ---------------- Area building ---------------- */

  private clearArea(): void {
    this.flyers = [];
    for (const c of [this.backdrop, this.backFx, this.objects, this.glowLayer, this.fogLayer, this.flyLayer, this.labelLayer]) {
      for (const child of c.removeChildren()) child.destroy({ children: true });
    }
    // Both lived in the glow layer, destroyed above: made again when next needed.
    this.walkMarkerSprite = null;
    this.wispSprite = null;
    for (const s of this.lightSprites) s.destroy();
    this.lightSprites = [];
    this.glowSprites = [];
    this.props = [];
    this.occluders = [];
    this.statics = [];
    this.flames = [];
    this.overlays = [];
    this.staticLabels = [];
    this.fog = [];
    this.entities.clear();
    this.particles = [];
    this.floaters = [];
    this.switchProps.clear();
    this.vaultViews = [];
    this.chestViews.clear();
    this.camInit = false;
    this.recenter();
    this.lastSelf = null;
  }

  private buildArea(state: WorldState): void {
    this.clearArea();
    const layout = state.layout;
    this.layout = layout;
    this.layoutId = layout.id;
    this.vaultOpen = state.vaultOpen;
    this.daylit = hasDaylight(layout);
    this.sun = this.daylit ? daylightAt(state.hour).sun : 0;

    // The ground around it.
    let tiles = this.surroundTex.get(layout.theme);
    if (!tiles) {
      const t = surroundTile(layout.theme);
      tiles = { ground: toTexture(t.ground), lava: t.lava ? toTexture(t.lava) : null };
      this.surroundTex.set(layout.theme, tiles);
    }
    this.surroundLayer.removeChildren().forEach((c) => c.destroy());
    this.surround = new TilingSprite({ texture: tiles.ground, width: this.viewW + 2, height: this.viewH + 2 });
    // The lava breathes on top of the ground, under the world, so it never shows through a floor.
    this.lavaGlow = tiles.lava ? new TilingSprite({ texture: tiles.lava, width: this.viewW + 2, height: this.viewH + 2 }) : null;
    if (this.lavaGlow) this.lavaGlow.blendMode = "add";
    this.surroundLayer.addChild(this.surround, ...(this.lavaGlow ? [this.lavaGlow] : []));

    // Backdrop.
    const bd = bakeBackdrop(layout);
    const bdSprite = new Sprite(toTexture(bd.buf));
    bdSprite.position.set(-bd.ox, -bd.oy);
    this.backdrop.addChild(bdSprite);
    for (const o of bd.overlays) {
      const frames = o.frames.map((f) => toTexture(f));
      const s = new Sprite(frames[0]!);
      s.position.set(o.x - bd.ox, o.y - bd.oy);
      if (o.sky) s.alpha = 0;
      this.backFx.addChild(s);
      // A Portal's swirl in its health's colour, drawn the first time it is needed.
      const byHealth: Partial<Record<PortalHealth, Texture[]>> = {};
      const portal = o.portal && { place: o.portal.place, frames: (h: PortalHealth) => (byHealth[h] ??= o.portal!.recolor(`#${PORTAL_GLOW[h].toString(16).padStart(6, "0")}`).map((f) => toTexture(f))) };
      this.overlays.push({ s, frames, fps: o.fps, sky: o.sky, ...(portal ? { portal } : {}) });
    }
    // Moonlight through the windows.
    this.shafts = shaftsOf(layout).map((m) => {
      const art = this.forge.moonShaft(m.z, m.side === "i0");
      const s = new Sprite(art.tex);
      const [i, j] = m.side === "j0" ? [m.at, 0] : [0, m.at];
      s.position.set(Math.round(isoX(i, j) - art.ax), Math.round(isoY(i, j) - art.ay));
      s.alpha = 0;
      this.backFx.addChild(s);
      return s;
    });

    // Free-standing wall blocks (crypt).
    for (let j = 0; j < layout.h; j++)
      for (let i = 0; i < layout.w; i++) {
        if (!layout.wallH[j * layout.w + i]) continue;
        const a = wallBlock(layout, i, j);
        const s = new Sprite(toTexture(a.buf));
        const z = (i + j + 1) * 100;
        s.position.set(Math.round(isoX(i, j) - a.ax), Math.round(isoY(i, j) - a.ay));
        s.zIndex = z;
        this.objects.addChild(s);
        this.statics.push(s);
        if (layout.wallH[j * layout.w + i]! > 20) this.occluders.push({ s, z, rect: { x: s.x, y: s.y, w: a.buf.w, h: a.buf.h } });
      }

    // Props.
    for (const p of layout.props) {
      if (BAKED_PROPS.has(p.kind)) continue;
      this.addProp(p, state);
    }

    // Static lights and flames.
    this.lights = layoutLights(layout);
    for (const l of this.lights) {
      const ls = new Sprite(this.lightTex);
      ls.anchor.set(0.5);
      ls.blendMode = "add";
      ls.tint = l.color;
      this.lightLayer.addChild(ls);
      this.lightSprites.push(ls);
      const gs = new Sprite(this.lightTex);
      gs.anchor.set(0.5);
      gs.tint = l.color;
      gs.visible = !!l.glow;
      this.glowLayer.addChild(gs);
      this.glowSprites.push(gs);
      if (l.flame) {
        const art = this.forge.flame(l.flame, 0);
        const fs = new Sprite(art.tex);
        const fx = l.fx ?? l.px;
        const fy = l.fy ?? l.py;
        fs.position.set(Math.round(fx - art.ax), Math.round(fy - art.ay));
        const owner = l.propId ? this.props.find((v) => v.prop.id === l.propId) : undefined;
        if (owner) {
          fs.zIndex = owner.z + 3;
          this.objects.addChild(fs);
        } else this.backFx.addChild(fs);
        this.flames.push({ s: fs, light: l, size: l.flame });
      }
    }

    // Static world labels: topic signs and Room signs (as you come near), signposts at doors, Portals, and exits (always).
    for (const p of layout.props) {
      if (p.kind === "sign" && p.label) {
        const [x, y] = p.facing ? [isoX(p.i + 0.5, p.j + 1), isoY(p.i + 0.5, p.j + 1, 32)] : [isoX(p.i + 0.5, p.j + 0.5), isoY(p.i + 0.5, p.j + 0.5, 30)];
        if (p.signpost) {
          // The name on a board above its door or Portal, where neighbouring names can't run into each other.
          const zone = layout.zones.find((z) => z.id === p.signpost);
          const board = zone ? boardAt(zone) : { x, y: y - 6 };
          this.addBoard(p.label, board.x, board.y, zone?.target ? zone.id : undefined);
          // What waits inside this Portal's Crypt (Requirement 55.2).
          const inside = state.portalHaunts?.[layout.zones.find((z) => z.id === p.signpost)?.target?.id ?? ""];
          // Shown as you come near, so neighbouring Portals don't talk over each other.
          if (inside) this.addStaticLabel(inside, x, y - 10, hex("#ffb444"), { x: p.i + 0.5, y: p.j + 0.5, r: 4 });
          // Its Keeper's name, as you come near (Requirement 50.3).
          const keeper = state.keepers[layout.zones.find((z) => z.id === p.signpost)?.target?.id ?? ""];
          if (keeper) this.addKeeper(keeper, x, y + 11, { x: p.i + 0.5, y: p.j + 0.5, r: 4.5 }, 34);
        } else if (p.plaque) this.addKeeper(state.keepers[layout.id.slice(6)], x, y, { x: p.i + 0.5, y: p.j + 0.5, r: 5 }, 12);
        else this.addStaticLabel(p.label, x, y, p.facing ? hex("#ffd870") : P.glint, { x: p.i + 0.5, y: p.j + 0.5, r: p.facing ? 7 : 3.5 });
      }
    }

    // Fog.
    const fogCount = layout.theme === "forest" ? 26 : layout.theme === "crypt" ? 0 : 0;
    for (let k = 0; k < fogCount; k++) {
      const i = (hashString(`${layout.id}:fog:${k}`) % 1000) / 1000;
      const j = (hashString(`${layout.id}:fog2:${k}`) % 1000) / 1000;
      this.addFog(isoX(i * layout.w, j * layout.h), isoY(i * layout.w, j * layout.h, 4), 0.16, undefined, k);
    }
    floorFog(layout).forEach((f, k) => this.addFog(isoX(f.x, f.y), isoY(f.x, f.y, 3), 0.2, undefined, k));
    for (const r of layout.rooms) {
      for (let k = 0; k < 5; k++) {
        const h1 = (hashString(`${r.id}:f${k}`) % 1000) / 1000;
        const h2 = (hashString(`${r.id}:g${k}`) % 1000) / 1000;
        this.addFog(isoX(r.i + 1 + h1 * (r.w - 2), r.j + 1 + h2 * (r.d - 2)), isoY(r.i + 1 + h1 * (r.w - 2), r.j + 1 + h2 * (r.d - 2), 3), 0.42, r.id, k);
      }
    }
    this.ambient.tint = AMBIENT[layout.theme];
  }

  private addFog(x: number, y: number, base: number, room: string | undefined, k: number): void {
    const s = new Sprite(this.fogTex);
    s.anchor.set(0.5);
    s.scale.set(1.6 + (k % 3) * 0.5);
    s.tint = room !== undefined ? 0x9ad0a0 : 0xa8b8c8;
    s.alpha = 0;
    this.fogLayer.addChild(s);
    this.fog.push({ s, x, y, room, drift: k * 1.7, base });
  }

  private addStaticLabel(text: string, x: number, y: number, color: number, near?: { x: number; y: number; r: number }): void {
    const art = this.forge.text(text, color);
    const s = new Sprite(art.tex);
    s.anchor.set(0.5, 1);
    this.labelLayer.addChild(s);
    this.staticLabels.push({ s, x, y, near });
  }

  /** A name board, always shown and always readable. */
  private addBoard(text: string, x: number, y: number, zone?: string): void {
    const s = new Sprite(this.forge.board(text).tex);
    s.anchor.set(0.5, 0.5);
    this.labelLayer.addChild(s);
    this.staticLabels.push({ s, x, y, board: true, ...(zone ? { zone } : {}) });
  }

  /** The door or Portal whose name board is under a pointer position, if any (Requirement 59.4). */
  pickBoard(cx: number, cy: number): string | null {
    const zoom = this.zoom;
    const nx = (cx - this.view.x) / zoom;
    const ny = (cy - this.view.y) / zoom;
    for (const l of this.staticLabels) {
      if (!l.zone || !l.s.visible) continue;
      const { width: w, height: h } = l.s.texture;
      if (Math.abs(nx - l.s.x) <= w / 2 + 1 && Math.abs(ny - l.s.y) <= h / 2 + 1) return l.zone;
    }
    return null;
  }

  /** The name board nearest the middle of the screen, in canvas pixels (the tour points at it). */
  nearestBoardRect(): { x: number; y: number; w: number; h: number } | null {
    const zoom = this.zoom;
    const cx = this.app.canvas.clientWidth / 2;
    const cy = this.app.canvas.clientHeight / 2;
    let best: { x: number; y: number; w: number; h: number; d: number } | null = null;
    for (const l of this.staticLabels) {
      if (!l.zone || !l.s.visible) continue;
      const w = l.s.texture.width * zoom;
      const h = l.s.texture.height * zoom;
      const x = this.view.x + l.s.x * zoom - w / 2;
      const y = this.view.y + l.s.y * zoom - h / 2;
      const d = Math.hypot(x + w / 2 - cx, y + h / 2 - cy);
      if (x < 0 || y < 0 || x + w > cx * 2 || y + h > cy * 2) continue;
      if (!best || d < best.d) best = { x, y, w, h, d };
    }
    return best && { x: best.x, y: best.y, w: best.w, h: best.h };
  }

  /** Whether the pointer is over a name board (for the hand cursor). */
  overBoard(cx: number, cy: number): boolean {
    return this.pickBoard(cx, cy) !== null;
  }

  /** A Keeper's name, with their portrait `up` pixels above it. */
  private addKeeper(keeper: KeeperInfo | undefined, x: number, y: number, near: { x: number; y: number; r: number }, up: number): void {
    this.addStaticLabel(`Keeper: ${keeper?.name ?? "none yet"}`, x, y, P.glint, near);
    if (!keeper) return;
    const s = new Sprite(this.forge.keeperPortrait(keeper.id, lookFor(keeper.appearance)).tex);
    s.anchor.set(0.5, 1);
    this.labelLayer.addChild(s);
    this.staticLabels.push({ s, x, y: y - up, near });
  }

  private propZ(p: Prop): number {
    const w = p.w ?? 1;
    const d = p.d ?? 1;
    let z = (p.i + w / 2 + p.j + d / 2) * 100;
    if (p.kind === "chair") z += p.facing === "-j" || p.facing === "-i" ? 20 : -5;
    if (p.kind === "food" || p.kind === "candle") z += 4;
    if (p.kind === "bones" || p.kind === "cobweb") z -= 40;
    if (p.kind === "torch" || p.kind === "sign") z = (p.i + p.j + 1.6) * 100;
    if (p.kind === "vault") z = (p.i + p.j + 1) * 100 + 5;
    if (p.kind === "archway") z = (p.i + p.j + 1) * 100 + 5;
    return z;
  }

  private addProp(p: Prop, state: WorldState): void {
    const layout = state.layout;
    const key = `prop:${layout.id}:${p.kind}:${p.variant ?? 0}:${p.facing ?? ""}:${p.connect ?? 0}:${p.kind === "food" || p.kind === "candle" ? `${p.i},${p.j}` : ""}`;
    const lit = this.isSwitchable(p) ? this.propLit(p, state) : true;
    const open = p.kind === "vault" ? state.vaultOpen : false;
    const art = this.forge.prop(`${key}:${lit}:${open}`, () => propArt(p, layout, { lit, open }));
    if (!art) return;
    const z = this.propZ(p);
    const sprites: Sprite[] = [];
    const baseX = Math.round(isoX(p.i, p.j) - art.ax);
    const baseY = Math.round(isoY(p.i, p.j) - art.ay);
    if (p.kind === "vault" || p.kind === "archway") {
      // Slice wide wall-mounted art into one strip per wall tile so it sorts with the wall.
      const n = p.kind === "vault" ? p.w ?? 3 : p.d ?? 2;
      for (let k = 0; k < n; k++) {
        const [x0, x1] = p.kind === "vault" ? [art.ax + isoX(k, 0) - HW, art.ax + isoX(k + 1, 0) + HW] : [art.ax + isoX(0, k + 1) - 2, art.ax + isoX(0, k) + HW + 4];
        const fx = Math.max(0, Math.floor(x0));
        const fw = Math.min(art.w, Math.ceil(x1)) - fx;
        if (fw <= 0) continue;
        const tex = new Texture({ source: art.tex.source, frame: new Rectangle(fx, 0, fw, art.h) });
        const s = new Sprite(tex);
        s.position.set(baseX + fx, baseY);
        s.zIndex = p.kind === "vault" ? (p.i + k + p.j + 1) * 100 + 5 : (p.i + p.j + k + 1) * 100 + 5;
        this.objects.addChild(s);
        sprites.push(s);
      }
    } else {
      const s = new Sprite(art.tex);
      s.position.set(baseX, baseY);
      s.zIndex = z;
      this.objects.addChild(s);
      sprites.push(s);
    }
    const tall = ["tree", "pine", "deadtree", "pillar", "hut", "board", "waystone", "candelabra", "lantern"].includes(p.kind);
    const view: PropView = { sprites, prop: p, tall, z };
    this.props.push(view);
    for (const s of sprites) this.statics.push(s);
    if (tall) for (const s of sprites) this.occluders.push({ s, z, rect: { x: s.x, y: s.y, w: art.w, h: art.h } });
    if (this.isSwitchable(p)) this.switchProps.set(p.id, { view, lit });
    if (p.kind === "vault") this.vaultViews.push(view);
  }

  private isSwitchable(p: Prop): boolean {
    return p.kind === "torch" || p.kind === "lantern" || p.kind === "hut" || (p.kind === "pumpkin" && JACK_VARIANTS.has(p.variant ?? 0));
  }

  /** Crypt torches follow Room health; everything else burns unless daylight has put it out. */
  private propLit(p: Prop, state: WorldState): boolean {
    if (p.kind === "torch") return (state.haunt.get(p.room ?? "") ?? 0) < 0.5;
    return this.burning(p.id);
  }

  /** Whether a static light is shining right now. */
  private lightOn(l: LightDef, state: WorldState): boolean {
    if (l.kind === "torch" && l.room !== undefined) return (state.haunt.get(l.room) ?? 0) < 0.5;
    if (!FLAME_KINDS.has(l.kind)) return true;
    return this.burning(l.propId ?? (this.seedKeys[l.seed] ??= `light:${l.seed}`));
  }

  private seedKeys: string[] = [];

  /** `lightIsBurning` for the current sun, remembered per key until the sun moves (it hashes the key). */
  private burnSun = -1;
  private burnCache = new Map<string, boolean>();

  private burning(key: string): boolean {
    if (this.sun !== this.burnSun) {
      this.burnSun = this.sun;
      this.burnCache.clear();
    }
    let on = this.burnCache.get(key);
    if (on === undefined) this.burnCache.set(key, (on = lightIsBurning(this.sun, key)));
    return on;
  }

  /** The daylight palette of an untethered fill light, made once per colour. */
  private fillPalettes = new Map<number, PhaseColors>();

  private daylitFill(color: number): PhaseColors {
    let p = this.fillPalettes.get(color);
    if (!p) this.fillPalettes.set(color, (p = { night: color, dawn: 0xffd8c0, day: 0xfff4e4, dusk: 0xffb890 }));
    return p;
  }

  private refreshProp(view: PropView, state: WorldState): void {
    for (const s of view.sprites) s.destroy();
    this.props = this.props.filter((v) => v !== view);
    this.occluders = this.occluders.filter((o) => !view.sprites.includes(o.s));
    this.statics = this.statics.filter((s) => !view.sprites.includes(s));
    this.addProp(view.prop, state);
  }

  /* ---------------- Entities ---------------- */

  private entityView(e: Entity): EntityView {
    let v = this.entities.get(e.id);
    if (v) return v;
    const root = new Container();
    const shadowW = e.kind === "lich" || e.kind === "horseman" ? 30 : e.kind === "creature" && e.size === "L" ? 26 : e.kind === "spike" || e.kind === "chest" ? 0 : 14;
    const shadow = new Sprite(shadowW ? this.forge.shadow(shadowW).tex : Texture.EMPTY);
    shadow.alpha = 0.45;
    if (shadowW) shadow.position.set(-Math.floor(shadowW / 2), -Math.floor(shadowW * 0.21));
    const body = new Sprite(Texture.EMPTY);
    root.addChild(shadow, body);
    this.objects.addChild(root);
    v = { root, body, shadow, seed: hashString(e.id) % 1000, stamp: 0 };
    this.entities.set(e.id, v);
    return v;
  }

  private setBody(v: EntityView, art: SpriteArt, dy = 0): void {
    v.body.texture = art.tex;
    v.body.position.set(-art.ax, -art.ay + Math.round(dy));
  }

  /** Looks by Appearance object: appearances are replaced, never edited, so this skips `lookFor`'s string key every frame. */
  private looks = new WeakMap<Appearance, Look>();
  private frameNo = 0;

  private lookOf(a: Appearance): Look {
    let look = this.looks.get(a);
    if (!look) this.looks.set(a, (look = lookFor(a)));
    return look;
  }

  private syncEntities(state: WorldState): void {
    const t = state.time;
    // Busy times are wall-clock epoch ms, so they are read against this viewer's own clock.
    const wall = Date.now();
    const frameNo = ++this.frameNo;
    const me = state.entities.get(state.selfId);
    const near = (e: Entity, r: number) => !!me && Math.hypot(e.x - me.x, e.y - me.y) < r;
    for (const e of state.entities.values()) {
      const v = this.entityView(e);
      v.stamp = frameNo;
      const px = Math.round(isoX(e.x, e.y));
      const py = Math.round(isoY(e.x, e.y));
      v.root.position.set(px, py);
      v.root.zIndex = (e.x + e.y) * 100 + (e.kind === "spike" ? -40 : 10);
      let label: string | undefined;
      let labelColor = P.glint;
      let labelZ = 34;
      let bubbleKind: string | undefined;
      switch (e.kind) {
        case "player":
        case "npc": {
          const frames = POSE_FRAMES[e.pose];
          const fps = e.pose === "walk" ? 8 : e.pose === "idle" ? 1.6 : e.pose === "sit" ? 1.2 : 6;
          const frame = Math.floor(t * fps + v.seed) % frames;
          this.setBody(v, this.forge.character(e.id, this.lookOf(e.appearance), e.view, e.pose, frame, e.flip));
          label = this.showNames && e.kind === "npc" && (near(e, 2.8) || state.highlight === e.id) ? e.name : undefined;
          labelColor = P.glint;
          v.shadow.visible = e.pose !== "sit";
          if (e.bubble && e.bubble.until > t) bubbleKind = e.bubble.kind;
          if (e.kind === "player") {
            // Green ring at the feet and a bobbing arrow overhead, like the reference HUD.
            if (!v.badge) {
              const ringArt = this.forge.heroRing();
              const ring = new Sprite(ringArt.tex);
              ring.position.set(-ringArt.ax, -ringArt.ay);
              ring.alpha = 0.85;
              v.root.addChildAt(ring, 0);
              const arrowArt = this.forge.heroArrow();
              v.badge = new Sprite(arrowArt.tex);
              v.badge.pivot.set(arrowArt.ax, arrowArt.ay);
              this.labelLayer.addChild(v.badge);
            }
            // Picked up to be dragged (Requirement 61.5): a pulsing green ring and a green glow.
            const grabbed = this.selfGrabbed && e.id === state.selfId;
            if (grabbed && !v.grab) {
              v.grab = new Sprite(this.forge.grabRing(0).tex);
              v.root.addChildAt(v.grab, 0);
            }
            if (v.grab) {
              v.grab.visible = grabbed;
              const g = this.forge.grabRing(Math.floor(t * 4));
              v.grab.texture = g.tex;
              v.grab.position.set(-g.ax, -g.ay);
            }
            v.body.tint = grabbed ? 0x7dff95 : 0xffffff;
            const marker = v.badge as Sprite & { wx?: number; wy?: number };
            marker.wx = px;
            marker.wy = py - 38 - (e.pose === "sit" ? -4 : 0) + Math.round(Math.sin(t * 4) * 1.5);
            marker.visible = !bubbleKind;
          }
          // In a meeting (shared busy time): a small calendar beside the head, below any name tag.
          this.syncBusy(v, (e.busy ?? 0) > wall, px - 7, py - (e.pose === "sit" ? 18 : 22));
          // Streaming a terminal: a small red LIVE tag on the other side of the head, pulsing gently.
          this.syncLive(v, !!e.live, px + 6, py - (e.pose === "sit" ? 18 : 22), t);
          // Proximity voice: a crossed-out microphone while muted or sealed, sound waves while speaking.
          this.syncVoice(v, e.call ? "private" : e.voice && (e.voice === "muted" || e.sealed) ? "muted" : e.voice && state.speaking?.has(e.id) ? "speaking" : undefined, px, py - (e.pose === "sit" ? 26 : 30));
          break;
        }
        case "ghost": {
          const frame = Math.floor(t * 6 + v.seed) % 4;
          const bob = Math.sin(t * 2.2 + v.seed) * 2 - 7;
          this.setBody(v, this.forge.ghost(frame), bob);
          v.body.alpha = 0.9;
          v.shadow.alpha = 0.3;
          label = e.claimant ? "claimed" : undefined;
          labelColor = hex("#9ad8ff");
          labelZ = 34;
          break;
        }
        case "gremlin":
          this.setBody(v, this.forge.gremlin(Math.floor(t * 3 + v.seed) % 2, e.flip));
          label = near(e, 3) || state.highlight === e.id ? `#${e.number}` : undefined;
          labelColor = hex("#9ccb52");
          break;
        case "lich":
          this.setBody(v, this.forge.lich(Math.floor(t * 2) % 2), Math.sin(t * 1.4) * 1.5);
          labelZ = 74;
          break;
        case "spike": {
          const cyc = (t * 0.9 + v.seed / 97) % 2.4;
          const stage = cyc < 1.2 ? 0 : cyc < 1.3 ? 1 : cyc < 2.3 ? 2 : 1;
          this.setBody(v, this.forge.spike(stage));
          v.body.position.set(-this.forge.spike(stage).ax + isoX(-0.5, -0.5), -this.forge.spike(stage).ay + isoY(-0.5, -0.5));
          break;
        }
        case "familiar": {
          const pose: FamiliarPose = e.action === "ask" ? "ask" : e.action === "study" ? "study" : e.action === "cast" ? "cast" : e.action === "attack" ? "attack" : "idle";
          this.setBody(v, this.forge.familiar(Math.floor(t * 8 + v.seed) % 3, pose, e.flip), Math.sin(t * 3 + v.seed) * 2 - 9);
          const lost = e.action === "lost";
          // A Familiar whose bridge dropped fades and flickers for its 30-second grace period.
          v.body.alpha = lost ? 0.35 + Math.abs(Math.sin(t * 2.5)) * 0.2 : 1;
          label = lost ? `${e.name} (lost)` : e.action !== "follow" ? e.name : undefined;
          labelColor = hex(lost ? "#8a8296" : "#b88aff");
          labelZ = 42;
          if (e.bubble && e.bubble.until > t) bubbleKind = e.bubble.kind;
          if (e.action === "ask") bubbleKind = "alert";
          break;
        }
        case "creature":
          this.setBody(v, this.forge.creature(e.size, Math.floor(t * 4 + v.seed) % 2, e.flip), e.size === "S" ? 0 : Math.abs(Math.sin(t * 4 + v.seed)) * -2);
          label = near(e, 3.2) || state.highlight === e.id ? `size ${e.size}` : undefined;
          labelColor = hex("#ffb444");
          labelZ = e.size === "L" ? 34 : 28;
          break;
        case "horseman":
          this.setBody(v, this.forge.haunt("horseman", Math.floor(t * 8) % 4, e.flip));
          label = e.pulls.length > 1 ? `${e.pulls.length} PRs wait for review` : `PR #${e.pulls[0]?.pr ?? ""} waits for review`;
          labelColor = hex("#ffb444");
          labelZ = 62;
          break;
        case "mummy":
          this.setBody(v, this.forge.haunt("mummy", Math.floor(t * 1.5 + v.seed) % 2, e.flip));
          label = `PR #${e.pulls[0]?.pr ?? ""}: dependency update`;
          labelColor = hex("#ece2c8");
          break;
        case "banshee":
          this.setBody(v, this.forge.haunt("banshee", Math.floor(t * 5) % 4, e.flip), Math.sin(t * 1.8) * 2 - 6);
          v.body.alpha = 0.92;
          label = "main is red";
          labelColor = hex("#9ccb52");
          labelZ = 54;
          break;
        case "chest": {
          let s = this.chestViews.get(e.id);
          const art = this.forge.prop(`chest:${e.opened}`, () => propArt({ id: e.id, kind: "chest", i: 0, j: 0 }, state.layout, { open: e.opened }));
          if (art) {
            if (!s) {
              s = v.body;
              this.chestViews.set(e.id, s);
            }
            v.body.texture = art.tex;
            v.body.position.set(-art.ax + isoX(-0.5, -0.5), -art.ay + isoY(-0.5, -0.5));
          }
          break;
        }
      }
      this.syncLabel(v, label, labelColor, px, py - labelZ);
      this.syncBubble(v, bubbleKind, px, py - labelZ - 6);
      this.syncBar(v, e, px, py - labelZ);
      const highlighted = state.highlight === e.id;
      if (highlighted && !v.ring) {
        v.ring = new Sprite(this.forge.ring(0).tex);
        v.ring.position.set(-14, -7);
        v.root.addChildAt(v.ring, 0);
      }
      if (v.ring) {
        v.ring.visible = highlighted;
        v.ring.texture = this.forge.ring(Math.floor(t * 3) % 2).tex;
      }
    }
    for (const [id, v] of this.entities) {
      if (v.stamp === frameNo) continue;
      v.root.destroy({ children: true });
      v.name?.destroy();
      v.bubble?.destroy();
      v.bar?.destroy();
      v.badge?.destroy();
      v.busy?.destroy();
      v.live?.destroy();
      v.voice?.destroy();
      this.entities.delete(id);
    }
  }

  private syncVoice(v: EntityView, kind: "speaking" | "muted" | "private" | undefined, x: number, y: number): void {
    if (!kind) {
      if (v.voice) v.voice.visible = false;
      return;
    }
    const art = this.forge.voiceBadge(kind);
    if (!v.voice) {
      v.voice = new Sprite(art.tex);
      this.labelLayer.addChild(v.voice);
    }
    if (v.voiceKind !== kind) {
      v.voice.texture = art.tex;
      v.voice.pivot.set(art.ax, art.ay);
      v.voiceKind = kind;
    }
    v.voice.visible = true;
    (v.voice as Sprite & { wx?: number; wy?: number }).wx = x;
    (v.voice as Sprite & { wx?: number; wy?: number }).wy = y;
  }

  private syncLive(v: EntityView, on: boolean, x: number, y: number, t: number): void {
    if (!on) {
      if (v.live) v.live.visible = false;
      return;
    }
    if (!v.live) {
      const art = this.forge.liveBadge();
      v.live = new Sprite(art.tex);
      v.live.pivot.set(art.ax, art.ay);
      this.labelLayer.addChild(v.live);
    }
    v.live.visible = true;
    v.live.alpha = this.reducedEffects ? 1 : 0.8 + Math.abs(Math.sin(t * 2)) * 0.2;
    (v.live as Sprite & { wx?: number; wy?: number }).wx = x;
    (v.live as Sprite & { wx?: number; wy?: number }).wy = y;
  }

  private syncBusy(v: EntityView, on: boolean, x: number, y: number): void {
    if (!on) {
      if (v.busy) v.busy.visible = false;
      return;
    }
    if (!v.busy) {
      const art = this.forge.busyBadge();
      v.busy = new Sprite(art.tex);
      v.busy.pivot.set(art.ax, art.ay);
      this.labelLayer.addChild(v.busy);
    }
    v.busy.visible = true;
    (v.busy as Sprite & { wx?: number; wy?: number }).wx = x;
    (v.busy as Sprite & { wx?: number; wy?: number }).wy = y;
  }

  private syncLabel(v: EntityView, text: string | undefined, color: number, x: number, y: number): void {
    if (!text) {
      if (v.name) v.name.visible = false;
      return;
    }
    if (!v.name || v.nameText !== text || v.nameColor !== color) {
      v.name?.destroy();
      const art = this.forge.text(text, color);
      v.name = new Sprite(art.tex);
      v.name.anchor.set(0.5, 1);
      v.nameText = text;
      v.nameColor = color;
      this.labelLayer.addChild(v.name);
    }
    v.name.visible = true;
    (v.name as Sprite & { wx?: number; wy?: number }).wx = x;
    (v.name as Sprite & { wx?: number; wy?: number }).wy = y;
  }

  private syncBubble(v: EntityView, kind: string | undefined, x: number, y: number): void {
    if (!kind) {
      if (v.bubble) v.bubble.visible = false;
      return;
    }
    if (!v.bubble || v.bubbleKind !== kind) {
      v.bubble?.destroy();
      const art = this.forge.bubble(kind as never);
      v.bubble = new Sprite(art.tex);
      v.bubble.pivot.set(art.ax, art.ay);
      v.bubbleKind = kind;
      this.labelLayer.addChild(v.bubble);
    }
    v.bubble.visible = true;
    (v.bubble as Sprite & { wx?: number; wy?: number }).wx = x + 6;
    (v.bubble as Sprite & { wx?: number; wy?: number }).wy = y;
  }

  private syncBar(v: EntityView, e: Entity, x: number, y: number): void {
    if (e.kind !== "lich") return;
    if (!v.bar) {
      v.bar = new Graphics();
      this.labelLayer.addChild(v.bar);
    }
    const w = 40;
    const fill = Math.round((w - 2) * (e.hp / Math.max(1, e.maxHp)));
    v.bar.clear();
    v.bar.rect(0, 0, w, 5).fill(0x1a1220);
    v.bar.rect(1, 1, w - 2, 3).fill(0x3a1a3a);
    if (fill > 0) v.bar.rect(1, 1, fill, 3).fill(0xc040c8);
    if (fill > 0) v.bar.rect(1, 1, fill, 1).fill(0xf08af0);
    (v.bar as Graphics & { wx?: number; wy?: number }).wx = x - w / 2;
    (v.bar as Graphics & { wx?: number; wy?: number }).wy = y - 4;
  }

  /* ---------------- Effects ---------------- */

  /** Particles glow (additive) by default; pass a normal-blend layer for smoke. */
  private spawnParticle(x: number, y: number, vx: number, vy: number, life: number, color: number, size = 1, opts: { layer?: Container; gravity?: number } = {}): void {
    if (this.reducedEffects) return;
    if (this.particles.length > 260) return;
    // Spent particle sprites are kept for reuse rather than destroyed and made again.
    const s = this.particlePool.pop() ?? new Sprite(Texture.WHITE);
    s.width = size;
    s.height = size;
    s.tint = color;
    s.alpha = 1;
    (opts.layer ?? this.glowLayer).addChild(s);
    this.particles.push({ s, x, y, vx, vy, life, max: life, fade: true, g: opts.gravity ?? 6 });
  }

  private floatText(text: string, color: number, x: number, y: number): void {
    const art = this.forge.text(text, color);
    const s = new Sprite(art.tex);
    s.anchor.set(0.5, 1);
    this.labelLayer.addChild(s);
    this.floaters.push({ s, x, y, life: 1.4 });
  }

  private handleFx(state: WorldState): void {
    for (const f of state.fx) {
      if (this.seenFx.has(f)) continue;
      this.seenFx.add(f);
      const x = isoX(f.x, f.y);
      const y = isoY(f.x, f.y, 12);
      const burst = (n: number, color: number, speed: number, life: number) => {
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2 + Math.random() * 0.3;
          this.spawnParticle(x, y, Math.cos(a) * speed * (0.5 + Math.random()), Math.sin(a) * speed * 0.6 - speed * 0.4, life * (0.6 + Math.random() * 0.6), color, k % 4 === 0 ? 2 : 1);
        }
      };
      switch (f.kind) {
        case "banish":
          burst(40, 0xd8f4f4, 38, 1.1);
          burst(16, 0xffd870, 26, 1.3);
          this.floatText(f.text ?? "Banished!", hex("#9ad8ff"), x, y - 18);
          break;
        case "hit":
          burst(22, 0xc040c8, 34, 0.9);
          this.floatText(f.text ?? "-1", hex("#ff6a8a"), x, y - 52);
          break;
        case "teleport":
          for (let k = 0; k < 36; k++) this.spawnParticle(x + Math.cos(k) * 10, y + 10, Math.cos(k) * 4, -20 - Math.random() * 30, 1, 0x5ad0ff, 1);
          break;
        case "sparkle":
        case "highfive":
          burst(24, 0xffd870, 30, 0.9);
          if (f.text) this.floatText(f.text, hex("#ffd870"), x, y - 30);
          break;
        case "vault":
          burst(70, 0xffd870, 50, 1.6);
          this.floatText(f.text ?? "The Vault opens!", hex("#ffd870"), x, y - 40);
          break;
        case "fizzle":
          burst(10, 0x8a8aa0, 14, 0.8);
          this.floatText(f.text ?? "fizzle", hex("#a8a8c0"), x, y - 30);
          break;
        case "claim":
          burst(12, 0xffd870, 20, 0.7);
          this.floatText(f.text ?? "Claimed", hex("#ffd870"), x, y - 30);
          break;
      }
    }
  }

  /* ---------------- Frame ---------------- */

  render(state: WorldState, dt: number): void {
    if (state.layout.id !== this.layoutId) this.buildArea(state);
    const layout = state.layout;
    const t = state.time;

    if (state.vaultOpen !== this.vaultOpen) {
      this.vaultOpen = state.vaultOpen;
      for (const v of [...this.vaultViews]) this.refreshProp(v, state);
      this.vaultViews = this.props.filter((p) => p.prop.kind === "vault");
    }
    // Time of day: only Areas that daylight reaches follow the sun; elsewhere it stays night.
    const dl = daylightAt(state.hour);
    this.sun = this.daylit ? dl.sun : 0;
    for (const sv of this.switchProps.values()) {
      const lit = this.propLit(sv.view.prop, state);
      if (lit !== sv.lit) this.refreshProp(sv.view, state);
    }

    this.syncEntities(state);
    this.handleFx(state);
    this.syncMemory(state, t);

    // Camera follows the player with a little lag (a History_Replay has no player: its focus).
    const self = state.entities.get(state.selfId) ?? state.focus;
    if (self) {
      // Walking brings the view back to the player; a drag holds it where it is.
      const moved = this.lastSelf && Math.hypot(self.x - this.lastSelf.x, self.y - this.lastSelf.y) > 0.001;
      this.lastSelf = { x: self.x, y: self.y };
      if (moved && !this.dragging) {
        const back = Math.exp(-dt * 4);
        this.panX *= back;
        this.panY *= back;
      }
      const tx = isoX(self.x, self.y) + this.panX;
      const ty = isoY(self.x, self.y) - 18 + this.panY;
      if (!this.camInit) {
        this.camX = tx;
        this.camY = ty;
        this.camInit = true;
      } else {
        const k = 1 - Math.exp(-dt * 6);
        this.camX += (tx - this.camX) * k;
        this.camY += (ty - this.camY) * k;
      }
    }
    const ix = Math.floor(this.camX);
    const iy = Math.floor(this.camY);
    const fx = this.camX - ix;
    const fy = this.camY - iy;
    const ox = Math.floor(this.viewW / 2) - ix + 1;
    const oy = Math.floor(this.viewH / 2) - iy + 1;
    this.world.position.set(ox, oy);
    const zoom = this.zoom;
    this.view.position.set(Math.round((-fx - 1) * zoom * this.dpr) / this.dpr, Math.round((-fy - 1) * zoom * this.dpr) / this.dpr);

    // Skip static sprites wholly outside the scene texture (they would draw no pixels).
    const rtW = this.viewW + 2;
    const rtH = this.viewH + 2;
    for (const s of this.statics) {
      const x = s.x + ox;
      const y = s.y + oy;
      s.renderable = x < rtW && y < rtH && x + s.texture.width > 0 && y + s.texture.height > 0;
    }

    // Occluders in front of the player fade out.
    if (self) {
      const sx = isoX(self.x, self.y);
      const sy = isoY(self.x, self.y);
      const sz = (self.x + self.y) * 100 + 10;
      for (const o of this.occluders) {
        const over = o.z > sz && sx > o.rect.x && sx < o.rect.x + o.rect.w && sy - 24 < o.rect.y + o.rect.h && sy > o.rect.y;
        const target = over ? 0.42 : 1;
        o.s.alpha += (target - o.s.alpha) * Math.min(1, dt * 8);
      }
    }

    // Moonlight by night, brighter the spookier; none by day or at Low.
    const moon = Math.min(1, (dl.weights.night + dl.weights.dusk * 0.4 + dl.weights.dawn * 0.3) * 0.75 * this.spook);
    for (const s of this.shafts) {
      s.alpha = moon;
      s.visible = moon > 0.01;
    }
    // Animated overlays; window glass crossfades through the sky keyframes.
    const skyA = skyAlphas(dl.weights);
    for (const o of this.overlays) {
      if (o.sky) {
        o.s.alpha = skyA[o.sky as Exclude<SkyKind, "night">] ?? 0;
        o.s.visible = o.s.alpha > 0.01;
      } else {
        const health = o.portal && state.portals[o.portal.place];
        const frames = health ? o.portal!.frames(health) : o.frames;
        o.s.texture = frames[Math.floor(t * o.fps) % frames.length]!;
      }
    }

    // Room health drives fills, torches, and fog.
    const haunt = state.haunt;
    for (let k = 0; k < this.lights.length; k++) {
      const l = this.lights[k]!;
      const ls = this.lightSprites[k]!;
      const gs = this.glowSprites[k]!;
      let alpha = l.alpha;
      let radius = l.radius;
      let tint = l.color;
      const flick = (Math.sin(t * 9.1 + l.seed * 1.7) * 0.5 + Math.sin(t * 13.7 + l.seed) * 0.5) * this.spook;
      if (FLAME_KINDS.has(l.kind)) {
        alpha *= 0.9 + flick * 0.08;
        radius *= 0.97 + flick * 0.03;
        if (!this.lightOn(l, state)) {
          // A cold hearth or campfire keeps a faint ember glow; everything else goes dark.
          if (l.flame === "hearth" || l.flame === "l") {
            alpha = 0.14 + flick * 0.03;
            radius *= 0.3;
            tint = 0xff5a20;
          } else alpha = 0;
        }
      }
      const health = l.portal !== undefined ? state.portals[l.portal] : undefined;
      if (health) {
        tint = PORTAL_GLOW[health];
        alpha = 0.95;
        radius *= 1.2;
      }
      if (l.kind === "magic" || l.kind === "portal") alpha *= 0.85 + Math.sin(t * 2 + l.seed) * 0.15;
      if (l.kind === "window") {
        tint = blendColor(dl.weights, WINDOW_LIGHT);
        alpha *= 1 + dl.sun * 1.1;
        radius *= 1 + dl.sun * 0.45;
      } else if (l.kind === "fill" && l.room === undefined && this.daylit) {
        tint = blendColor(dl.weights, this.daylitFill(l.color));
      }
      if (l.room !== undefined && l.kind === "fill") {
        const h = haunt.get(l.room) ?? 0;
        alpha *= 1 - h * 0.85;
        if (h > 0.5) tint = 0x7ac0a0;
      }
      ls.tint = tint;
      ls.position.set(Math.round(l.px + ox), Math.round(l.py + oy));
      ls.scale.set((radius * 2) / 128);
      ls.alpha = alpha;
      gs.visible = !!l.glow && !this.reducedEffects && alpha > 0.05;
      if (gs.visible) {
        gs.position.set(Math.round(l.px + this.world.x), Math.round(l.py + this.world.y));
        gs.scale.set((radius * 0.7) / 128);
        if (health) gs.tint = tint;
        gs.alpha = (l.glow ?? 0) * (0.85 + flick * 0.15) * (alpha / l.alpha);
      }
    }
    for (const f of this.flames) {
      f.s.visible = this.lightOn(f.light, state);
      f.s.texture = this.forge.flame(f.size, Math.floor(t * 10 + f.light.seed) % 6).tex;
    }

    // Embers rising from big fires; a thin curl of smoke from cold ones.
    if (!this.reducedEffects) {
      for (const f of this.flames) {
        if (!f.s.visible && (f.size === "hearth" || f.size === "l") && Math.random() < dt * 1.4) {
          const x = (f.light.fx ?? f.light.px) + (Math.random() - 0.5) * 6;
          const y = (f.light.fy ?? f.light.py) - 4;
          this.spawnParticle(x, y, (Math.random() - 0.3) * 4, -9 - Math.random() * 4, 2.4, 0x9a96a8, Math.random() < 0.4 ? 2 : 1, { layer: this.fogLayer, gravity: 0 });
        }
        if (!f.s.visible || (f.size !== "l" && f.size !== "hearth" && f.size !== "m")) continue;
        const rate = f.size === "m" ? 0.6 : 2.2;
        if (Math.random() < rate * dt) {
          const x = (f.light.fx ?? f.light.px) + (Math.random() - 0.5) * 10;
          const y = (f.light.fy ?? f.light.py) - 10;
          this.spawnParticle(x, y, (Math.random() - 0.5) * 6, -14 - Math.random() * 12, 1.4 + Math.random(), 0xffa040, 1);
        }
      }
      // Ghost wisps.
      for (const e of state.entities.values()) {
        if (e.kind === "ghost" && Math.random() < dt * 1.5) this.spawnParticle(isoX(e.x, e.y) + (Math.random() - 0.5) * 14, isoY(e.x, e.y) - 10, 0, -8, 1.2, 0x9ad0d8, 1);
        if (e.kind === "familiar" && Math.random() < dt * 4) this.spawnParticle(isoX(e.x, e.y) + (Math.random() - 0.5) * 8, isoY(e.x, e.y) - 16, 0, -10, 0.8, 0xb88aff, 1);
        // Golden motes rising around a Loot_Buff (Requirement 30.2).
        if ((e.kind === "player" || e.kind === "npc") && e.buff === "loot" && (e.buffUntil ?? 0) > state.time && Math.random() < dt * 5)
          this.spawnParticle(isoX(e.x, e.y) + (Math.random() - 0.5) * 16, isoY(e.x, e.y) - 4 - Math.random() * 18, (Math.random() - 0.5) * 3, -12 - Math.random() * 6, 1, Math.random() < 0.5 ? 0xffd870 : 0xfff2b0, 1, { gravity: 0 });
      }
    }

    // Dynamic lights for magical entities.
    let nDyn = 0;
    for (const e of state.entities.values()) {
      const x = isoX(e.x, e.y);
      const y = isoY(e.x, e.y);
      if (e.kind === "ghost") this.dynLight(nDyn++, x + ox, y - 10 + oy, 40, 0x9ad8e8, 0.55);
      else if (e.kind === "familiar") this.dynLight(nDyn++, x + ox, y - 14 + oy, 56, 0x9046ff, 0.8);
      else if (e.kind === "lich") this.dynLight(nDyn++, x + ox, y - 30 + oy, 90, 0xb050e0, 0.7);
      else if (e.kind === "horseman") this.dynLight(nDyn++, x + (e.flip ? -16 : 16) + ox, y - 48 + oy, 54, 0xff8a30, 0.75);
      else if (e.kind === "banshee") this.dynLight(nDyn++, x + ox, y - 24 + oy, 60, 0x7ad4b0, 0.6);
      else if (e.kind === "creature" && e.size === "M") this.dynLight(nDyn++, x + ox, y - 10 + oy, 34, 0xff8a30, 0.6);
      // A Loot_Buff's golden aura, gently pulsing (Requirement 30.2).
      else if ((e.kind === "player" || e.kind === "npc") && e.buff === "loot" && (e.buffUntil ?? 0) > state.time) this.dynLight(nDyn++, x + ox, y - 14 + oy, 54, 0xffc840, 0.6 + Math.sin(t * 3) * 0.15);
      else if (e.kind === "player") this.dynLight(nDyn++, x + ox, y - 14 + oy, 46, 0xffe0b0, 0.28);
    }
    if (state.wisp) this.dynLight(nDyn++, isoX(state.wisp.x, state.wisp.y) + ox, isoY(state.wisp.x, state.wisp.y) - 18 + oy, 58, 0x7ad4b0, 0.7);
    for (let k = nDyn; k < this.dynSprites.length; k++) this.dynSprites[k]!.visible = false;

    // Fog drift.
    for (const f of this.fog) {
      // Haunted Rooms fill with fog; the forest mist thins out in daylight.
      let h = f.room !== undefined ? haunt.get(f.room) ?? 0 : 1 - this.sun * 0.75;
      if (f.room !== undefined) {
        // A Banshee's green fog fills the whole Crypt while main is red.
        h = Math.max(h, state.redMain ? 0.7 : 0.12);
        f.s.tint = state.redMain ? 0x4ee07a : 0x9ad0a0;
      }
      const target = f.base * h * this.spook;
      f.s.alpha += (target - f.s.alpha) * Math.min(1, dt * 2);
      f.s.visible = f.s.alpha > 0.01;
      f.s.position.set(Math.round(f.x + Math.sin(t * 0.3 + f.drift) * 10 + this.world.x), Math.round(f.y + Math.cos(t * 0.23 + f.drift) * 4 + this.world.y));
    }

    // Particles and floating text.
    // Compacted in place: no new arrays each frame.
    const wx = this.world.x;
    const wy = this.world.y;
    const ps = this.particles;
    let live = 0;
    for (let k = 0; k < ps.length; k++) {
      const p = ps[k]!;
      p.life -= dt;
      if (p.life <= 0) {
        p.s.removeFromParent();
        if (this.particlePool.length < 300) this.particlePool.push(p.s);
        else p.s.destroy();
        continue;
      }
      p.vy += p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.s.position.set(Math.round(p.x + wx), Math.round(p.y + wy));
      p.s.alpha = p.fade ? Math.min(1, p.life / p.max * 1.5) : 1;
      ps[live++] = p;
    }
    ps.length = live;
    const fl = this.floaters;
    live = 0;
    for (let k = 0; k < fl.length; k++) {
      const f = fl[k]!;
      f.life -= dt;
      if (f.life <= 0) {
        f.s.destroy();
        continue;
      }
      f.y -= dt * 14;
      f.s.position.set(Math.round(f.x + wx), Math.round(f.y + wy));
      f.s.alpha = Math.min(1, f.life * 1.5);
      fl[live++] = f;
    }
    fl.length = live;
    this.drawWalkMarker(state, wx, wy);
    this.drawWisp(state, wx, wy);

    // Labels follow the world offset.
    const titleBand = (96 - this.view.y) / this.zoom;
    for (const l of this.staticLabels) {
      let y = l.y + this.world.y;
      // A signpost's name (always shown) dips below the Area title instead of running through it.
      if (!l.near && !l.board && y < titleBand && y > titleBand - 60) y = titleBand;
      l.s.position.set(Math.round(l.x + this.world.x), Math.round(y));
      if (l.near) {
        const vis = !!self && Math.hypot(self.x - l.near.x, self.y - l.near.y) < l.near.r;
        l.s.alpha += ((vis ? 1 : 0) - l.s.alpha) * Math.min(1, dt * 6);
        l.s.visible = l.s.alpha > 0.02;
      }
    }
    this.declutterNames();
    for (const child of this.labelLayer.children) {
      const c = child as Container & { wx?: number; wy?: number; dy?: number };
      if (c.wx !== undefined && c.wy !== undefined) c.position.set(Math.round(c.wx + this.world.x), Math.round(c.wy + (c.dy ?? 0) + this.world.y));
    }

    // Passes: scene → sceneRT, lights → lightRT.
    this.updateFlyers(state, dl.weights);
    this.ambient.width = this.viewW + 2;
    this.ambient.height = this.viewH + 2;
    this.ambient.tint = this.bloodMoon && layout.theme === "forest" ? 0x9a2a3a : ambientFor(layout.theme, this.daylit, dl.weights);
    const clearColor = layout.theme === "forest" ? forestVoid(dl.weights) : SCENE_CLEAR;
    if (this.surround) {
      // Drawn first, as the world moves, so the ground reads as going on past the room.
      this.surround.width = this.viewW + 2;
      this.surround.height = this.viewH + 2;
      this.surround.tilePosition.set(Math.round(this.world.x), Math.round(this.world.y));
    }
    if (this.lavaGlow) {
      this.lavaGlow.width = this.viewW + 2;
      this.lavaGlow.height = this.viewH + 2;
      this.lavaGlow.tilePosition.set(Math.round(this.world.x), Math.round(this.world.y));
      // A slow breath; still at Low Spookiness.
      this.lavaGlow.alpha = (0.3 + 0.25 * Math.sin(t * 0.9)) * this.spook;
      this.lavaGlow.visible = this.lavaGlow.alpha > 0.01;
    }
    // The world on a clear background (outside it, the ground shows through).
    this.app.renderer.render({ container: this.world, target: this.sceneRT, clear: true, clearColor: this.surround ? SURROUND_CLEAR : clearColor });
    // The ground: its own soft light, half way between the Area's ambient and daylight, so it never
    // goes black; with a hole where the world is, so it lies around the rooms and never over them.
    this.surroundSprite.visible = !!this.surround;
    if (this.surround) {
      this.app.renderer.render({ container: this.surroundLayer, target: this.surroundRT, clear: true, clearColor: SURROUND_CLEAR });
      this.app.renderer.render({ container: this.groundHole, target: this.surroundRT, clear: false });
      // Lava rubble glows on its own: it stays close to the Crypt's dark, so it doesn't glare.
      this.surroundSprite.tint = towardWhite(this.ambient.tint as number, layout.theme === "crypt" ? 0.12 : 0.45);
    }
    this.app.renderer.render({ container: this.lightLayer, target: this.lightRT, clear: true, clearColor: LIGHT_CLEAR });
  }

  /** Where a mouse walk ends: it pops in, pulses while you walk, and fades once you arrive. */
  private wispSprite: Sprite | null = null;

  private drawWisp(state: WorldState, wx: number, wy: number): void {
    const w = state.wisp;
    let s = this.wispSprite;
    if (!w) {
      if (s) s.visible = false;
      return;
    }
    if (!s) {
      s = new Sprite();
      this.glowLayer.addChild(s);
      this.wispSprite = s;
    }
    const t = this.reducedEffects ? 0 : state.time;
    const art = this.forge.wisp(Math.floor(t * 6) % 4);
    s.texture = art.tex;
    s.visible = true;
    s.alpha = 0.95;
    s.position.set(Math.round(isoX(w.x, w.y) - art.ax + wx + Math.sin(t * 2.3) * 2), Math.round(isoY(w.x, w.y) - art.ay + wy - 18 + Math.sin(t * 3.1) * 2));
  }

  private drawWalkMarker(state: WorldState, wx: number, wy: number): void {
    const m = state.walkMarker;
    let s = this.walkMarkerSprite;
    if (!m) {
      if (s) s.visible = false;
      return;
    }
    if (!s) {
      s = new Sprite();
      this.glowLayer.addChild(s);
      this.walkMarkerSprite = s;
    }
    const age = state.time - m.at;
    const art = this.forge.walkMarker(m.exact, !this.reducedEffects && age < 0.12);
    s.texture = art.tex;
    s.visible = true;
    s.position.set(Math.round(isoX(m.x, m.y) - art.ax + wx), Math.round(isoY(m.x, m.y) - art.ay + wy));
    let a = this.reducedEffects ? 0.9 : 0.75 + Math.sin(age * 6) * 0.2;
    if (m.doneAt !== undefined) a *= Math.max(0, 1 - (state.time - m.doneAt) / 0.35);
    s.alpha = a;
  }

  private dynSprites: Sprite[] = [];

  /** Light sprite k of this frame's dynamic lights, at lightmap pixel (x, y), made on first use. */
  private dynLight(k: number, x: number, y: number, r: number, c: number, a: number): void {
    let s = this.dynSprites[k];
    if (!s) {
      s = new Sprite(this.lightTex);
      s.anchor.set(0.5);
      s.blendMode = "add";
      this.lightLayer.addChild(s);
      this.dynSprites.push(s);
    }
    s.visible = true;
    s.position.set(Math.round(x), Math.round(y));
    s.scale.set((r * 2) / 128);
    s.tint = c;
    s.alpha = a;
  }

  private flyers: { s: Sprite; kind: "witch" | "bat" | "shadow"; k: number }[] = [];

  /**
   * Cosmetic Halloween flyers, drawn above the lightmap so they read against the dark:
   * a witch crosses the forest sky at night, and bats circle in the forest after dark and
   * always in the Crypts. Paths come from the clock, so they never need state.
   */
  private updateFlyers(state: WorldState, w: Record<DayPhase, number>): void {
    const kind = state.layout.kind;
    const night = w.night + w.dusk * 0.5 > 0.55;
    const showWitch = kind === "forest" && night && !this.reducedEffects;
    const batCount = batsIn(kind, night, this.spookiness);
    if (this.flyers.length === 0) {
      // Her shadow on the ground sells the altitude; it lives in the scene so the lightmap dims it.
      const shadowArt = this.forge.shadow(18);
      const shadow = new Sprite(shadowArt.tex);
      shadow.alpha = 0.35;
      shadow.zIndex = 1e7;
      this.objects.addChild(shadow);
      this.flyers.push({ s: shadow, kind: "shadow", k: 0 });
      const witch = new Sprite(this.forge.witchFlying(0, false).tex);
      this.flyLayer.addChild(witch);
      this.flyers.push({ s: witch, kind: "witch", k: 0 });
      for (let k = 0; k < 6; k++) {
        const s = new Sprite(this.forge.bat(0).tex);
        this.flyLayer.addChild(s);
        this.flyers.push({ s, kind: "bat", k });
      }
    }
    const t = state.time;
    const period = 22;
    const p = (t % period) / 9;
    const leftward = Math.floor(t / period) % 2 === 1;
    const span = this.viewW + 80;
    const wx = this.camX + (leftward ? 1 : -1) * (span / 2 - p * span);
    const wy = this.camY - this.viewH * 0.4 + Math.sin(p * 7) * 4;
    for (const f of this.flyers) {
      if (f.kind === "witch") {
        f.s.visible = showWitch && p < 1;
        if (!f.s.visible) continue;
        const art = this.forge.witchFlying(Math.floor(t * 6) % 2, leftward);
        f.s.texture = art.tex;
        f.s.position.set(Math.round(wx - art.ax + this.world.x), Math.round(wy - art.ay + this.world.y));
      } else if (f.kind === "shadow") {
        f.s.visible = showWitch && p < 1;
        // Ground point well below her, in world pixels (the objects layer is in world space).
        f.s.position.set(Math.round(wx - 9), Math.round(wy + 70));
      } else {
        f.s.visible = f.k < batCount;
        if (!f.s.visible) continue;
        const ang = t * (1.1 + f.k * 0.17) + f.k * 1.3;
        const x = this.camX + Math.cos(ang) * (70 + f.k * 16) + Math.sin(t * 0.3 + f.k) * 30;
        const y = this.camY - 50 + Math.sin(ang * 1.7) * (16 + f.k * 3);
        const art = this.forge.bat(Math.floor(t * 9 + f.k) % 2);
        f.s.texture = art.tex;
        f.s.position.set(Math.round(x - art.ax + this.world.x), Math.round(y - art.ay + this.world.y));
      }
    }
  }

  /**
   * Stop name tags from overlapping. The label nearest the camera keeps its place;
   * any label that collides with one already placed moves up a line.
   */
  private tagBuf: Tag[] = [];
  /** Placed tag boxes, four numbers each (x0, x1, y0, y1). */
  private placedBuf: number[] = [];

  private declutterNames(): void {
    const tags = this.tagBuf;
    tags.length = 0;
    for (const v of this.entities.values()) {
      const n = v.name as Tag | undefined;
      if (n && n.visible && n.wx !== undefined && n.wy !== undefined) tags.push(n);
    }
    tags.sort(byDepth);
    const placed = this.placedBuf;
    placed.length = 0;
    for (const tag of tags) {
      const w = tag.texture.width;
      const h = tag.texture.height;
      const x0 = tag.wx! - w / 2 - 1;
      const x1 = tag.wx! + w / 2 + 1;
      let dy = 0;
      for (let tries = 0; tries < 6; tries++) {
        const y0 = tag.wy! + dy - h;
        const y1 = tag.wy! + dy;
        let hit = false;
        for (let k = 0; k < placed.length && !hit; k += 4) hit = x0 < placed[k + 1]! && x1 > placed[k]! && y0 < placed[k + 3]! && y1 > placed[k + 2]!;
        if (!hit) break;
        dy -= h + 1;
      }
      tag.dy = dy;
      placed.push(x0, x1, tag.wy! + dy - h, tag.wy! + dy);
    }
    tags.length = 0;
  }

  /** Convert a pointer position (CSS pixels in the host) to world tile coordinates. */
  screenToWorld(cx: number, cy: number): { x: number; y: number } {
    const zoom = this.zoom;
    const nx = (cx - this.view.x) / zoom;
    const ny = (cy - this.view.y) / zoom;
    const wx = nx - this.world.x;
    const wy = ny - this.world.y;
    const a = wy / HH;
    const b = wx / HW;
    return { x: (a + b) / 2, y: (a - b) / 2 };
  }

  /** The canvas pixel where a world point (z pixels above the floor) is drawn; the inverse of `screenToWorld`. */
  worldToScreen(x: number, y: number, z = 0): { x: number; y: number } {
    const zoom = this.zoom;
    return { x: (isoX(x, y) + this.world.x) * zoom + this.view.x, y: (isoY(x, y, z) + this.world.y) * zoom + this.view.y };
  }

  /** The entity under a pointer position, if any (topmost first). */
  pick(cx: number, cy: number, state: WorldState): string | null {
    const zoom = this.zoom;
    const nx = (cx - this.view.x) / zoom - this.world.x;
    const ny = (cy - this.view.y) / zoom - this.world.y;
    let best: { id: string; z: number } | null = null;
    for (const e of state.entities.values()) {
      if (e.id === state.selfId) continue;
      const v = this.entities.get(e.id);
      if (!v) continue;
      const bx = v.root.x + v.body.x;
      const by = v.root.y + v.body.y;
      const tex = v.body.texture;
      if (nx >= bx - 2 && nx <= bx + tex.width + 2 && ny >= by - 2 && ny <= by + tex.height + 2) {
        if (!best || v.root.zIndex > best.z) best = { id: e.id, z: v.root.zIndex };
      }
    }
    return best?.id ?? null;
  }
}

