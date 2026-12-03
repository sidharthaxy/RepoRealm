import { JACK_VARIANTS, type AreaLayout, type DayPhase, type PortalHealth, type Prop, type Theme } from "@reporealm/shared";
import { isoX, isoY } from "../forge/iso.ts";
import { surfaceHeight } from "../forge/index.ts";

export type LightKind = "candle" | "torch" | "fire" | "window" | "magic" | "fill" | "portal" | "lantern" | "jack";

export interface LightDef {
  /** World pixel position (already projected). */
  px: number;
  py: number;
  radius: number;
  color: number;
  alpha: number;
  kind: LightKind;
  seed: number;
  room?: string;
  /** Show an additive glow halo on top (flames, magic). */
  glow?: number;
  /** Flame sprite to animate at this light. */
  flame?: "s" | "m" | "l" | "hearth";
  /** Flame anchor in world pixels when it differs from the light centre. */
  fx?: number;
  fy?: number;
  propId?: string;
  /** The Crypt behind a Portal, for its health glow. */
  portal?: string;
}

export const AMBIENT: Record<Theme, number> = {
  tavern: 0x8c7c8e,
  hall: 0x8a8296,
  crypt: 0x5a6890,
  forest: 0x68788a,
  // A War_Room has no windows: dim and warm, lit by its lanterns and candles.
  warroom: 0x7a6a78,
};

const at = (i: number, j: number, z: number) => ({ px: isoX(i, j), py: isoY(i, j, z) });

/* ---------------- Time of day ---------------- */

export type PhaseColors = Record<DayPhase, number>;

/** The sky phases in blend order (blended every frame, so not a fresh array each call). */
const PHASES: readonly DayPhase[] = ["night", "dawn", "day", "dusk"];

/** Blend per-phase colours by the sky weights (which sum to 1). */
export function blendColor(w: Record<DayPhase, number>, c: PhaseColors): number {
  let r = 0;
  let g = 0;
  let b = 0;
  for (const p of PHASES) {
    const k = w[p];
    if (!k) continue;
    r += ((c[p] >> 16) & 255) * k;
    g += ((c[p] >> 8) & 255) * k;
    b += (c[p] & 255) * k;
  }
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
}

/** Ambient light by phase for Areas that get daylight. The night values match AMBIENT. */
const AMBIENT_BY_PHASE: Record<Theme, PhaseColors> = {
  tavern: { night: 0x8c7c8e, dawn: 0xd0b0b4, day: 0xfaf2e4, dusk: 0xc49a90 },
  hall: { night: 0x8a8296, dawn: 0xccb2ba, day: 0xf6f0e6, dusk: 0xc0989a },
  crypt: { night: 0x5a6890, dawn: 0x5a6890, day: 0x5a6890, dusk: 0x5a6890 },
  forest: { night: 0x5c6c86, dawn: 0xe8b8b8, day: 0xfff8ea, dusk: 0xe09a7c },
  warroom: { night: 0x7a6a78, dawn: 0x7a6a78, day: 0x7a6a78, dusk: 0x7a6a78 },
};

/** Light falling through windows: moonlight at night, warm sun by day. */
export const WINDOW_LIGHT: PhaseColors = { night: 0x6a8ad8, dawn: 0xffb8a0, day: 0xfff2d6, dusk: 0xff9a5a };

/** Background beyond the forest's edges. */
const FOREST_VOID: Record<DayPhase, [number, number, number]> = {
  night: [0.035, 0.05, 0.04],
  dawn: [0.13, 0.09, 0.1],
  day: [0.11, 0.15, 0.1],
  dusk: [0.12, 0.07, 0.07],
};

/** Outdoor Areas, and indoor Areas with at least one window, follow the time of day. */
export function hasDaylight(layout: AreaLayout): boolean {
  return layout.kind === "forest" || layout.backWalls.some((w) => w.decor.some((d) => d.kind === "window"));
}

export function ambientFor(theme: Theme, daylit: boolean, w: Record<DayPhase, number>): number {
  return daylit ? blendColor(w, AMBIENT_BY_PHASE[theme]) : AMBIENT[theme];
}

export function forestVoid(w: Record<DayPhase, number>): [number, number, number, number] {
  const out: [number, number, number, number] = [0, 0, 0, 1];
  for (const p of PHASES) for (let k = 0; k < 3; k++) out[k] += FOREST_VOID[p][k]! * w[p];
  return out;
}

/** Light kinds that are real flames and go out by day where daylight reaches. */
export const FLAME_KINDS: ReadonlySet<LightKind> = new Set<LightKind>(["candle", "torch", "fire", "lantern", "jack"]);

/** A Portal glows green for a clean Crypt and purple for a haunted one (Requirement 45.2); its own colour when not known. */
export const PORTAL_GLOW: Record<PortalHealth, number> = { clean: 0x58e07a, haunted: 0xa050f0 };

/** Static lights derived from the layout's props and wall decorations. */
export function layoutLights(layout: AreaLayout): LightDef[] {
  const out: LightDef[] = [];
  let seed = 1;
  const add = (l: Omit<LightDef, "seed">) => out.push({ ...l, seed: seed++ });
  for (const p of layout.props) lightsForProp(layout, p, add);

  for (const wall of layout.backWalls) {
    for (const d of wall.decor) {
      const mid = d.at + d.width / 2;
      const [wi, wj] = wall.side === "j0" ? [mid, 0] : [0, mid];
      const [fi, fj] = wall.side === "j0" ? [mid + 0.4, 1.6] : [1.6, mid + 0.4];
      if (d.kind === "window") {
        add({ ...at(wi, wj, (d.z0 + d.z1) / 2), radius: 34, color: 0x8ab0ff, alpha: 0.55, kind: "window" });
        add({ ...at(fi, fj, 0), radius: 74, color: 0x6a8ad8, alpha: 0.45, kind: "window" });
      } else if (d.kind === "portal") {
        const c = parseInt((d.color ?? "#4aa0ff").slice(1), 16);
        add({ ...at(wi, wj + (wall.side === "j0" ? 0.2 : 0), 22), radius: 70, color: c, alpha: 0.75, kind: "portal", glow: 0.35, ...(d.label ? { portal: d.label } : {}) });
      } else if (d.kind === "door" || d.kind === "gate") {
        add({ ...at(wall.side === "j0" ? mid : 0.6, wall.side === "j0" ? 0.6 : mid, 50), radius: 40, color: 0xffb060, alpha: 0.35, kind: "candle" });
      }
    }
  }

  // Broad fills so no corner falls to pure ambient.
  if (layout.theme === "tavern" || layout.theme === "hall") {
    add({ ...at(layout.w / 2, layout.h / 2, 0), radius: Math.max(layout.w, layout.h) * 13, color: 0xffd2a0, alpha: 0.32, kind: "fill" });
  }
  if (layout.theme === "warroom") {
    // Lantern light pooled over the war table, dimmer at the walls.
    const table = layout.zones.find((z) => z.kind === "table");
    const [ci, cj] = table ? [table.i + table.w / 2, table.j + table.d / 2] : [layout.w / 2, layout.h / 2];
    add({ ...at(ci, cj, 0), radius: Math.max(layout.w, layout.h) * 9, color: 0xffc078, alpha: 0.42, kind: "fill" });
    add({ ...at(layout.w / 2, layout.h / 2, 0), radius: Math.max(layout.w, layout.h) * 13, color: 0xffd2a0, alpha: 0.18, kind: "fill" });
  }
  if (layout.theme === "crypt") {
    for (const r of layout.rooms)
      add({ ...at(r.i + r.w / 2, r.j + r.d / 2, 0), radius: Math.max(r.w, r.d) * 13, color: 0xffc890, alpha: 0.5, kind: "fill", room: r.id });
  }
  return out;
}

function lightsForProp(layout: AreaLayout, p: Prop, add: (l: Omit<LightDef, "seed">) => void): void {
  const ci = p.i + (p.w ?? 1) / 2;
  const cj = p.j + (p.d ?? 1) / 2;
  switch (p.kind) {
    case "candle": {
      const z = surfaceHeight(layout, p) + 9;
      add({ ...at(p.i + 0.5, p.j + 0.5, z), radius: 36, color: 0xffb050, alpha: 0.7, kind: "candle", glow: 0.25, flame: "s", propId: p.id });
      break;
    }
    case "sconce": {
      const [i, j] = p.facing === "+i" ? [0.14, p.j] : [p.i, 0.14];
      add({ ...at(i, j, 47), radius: 58, color: 0xffa850, alpha: 0.75, kind: "candle", glow: 0.3, flame: "s", propId: p.id });
      break;
    }
    case "fireplace":
      add({ ...at(p.i + 1.5, p.j + 1.2, 10), radius: 150, color: 0xff8a30, alpha: 1, kind: "fire", glow: 0.5, flame: "hearth", ...fxAt(p.i + 1.5, p.j + 0.83, 2), propId: p.id });
      break;
    case "cauldron":
      add({ ...at(ci, cj, 14), radius: 30, color: 0x6aff6a, alpha: 0.45, kind: "magic", glow: 0.2 });
      break;
    case "torch": {
      const [i, j] = p.facing === "+i" ? [p.i + 1.18, p.j + 0.5] : [p.i + 0.5, p.j + 1.18];
      add({ ...at(i, j, 40), radius: 70, color: 0xffa040, alpha: 0.85, kind: "torch", glow: 0.35, flame: "m", ...fxAt(i, j, 34), room: p.room, propId: p.id });
      break;
    }
    case "brazier":
      add({ ...at(ci, cj, 26), radius: 80, color: 0xff9a38, alpha: 0.9, kind: "fire", glow: 0.4, flame: "m", ...fxAt(ci, cj, 19), room: p.room, propId: p.id });
      break;
    case "campfire":
      add({ ...at(ci, cj, 10), radius: layout.theme === "forest" ? 150 : 90, color: 0xff8a30, alpha: 1, kind: "fire", glow: 0.5, flame: "l", ...fxAt(ci, cj, 2), propId: p.id });
      break;
    case "lantern":
      add({ ...at(p.i + 0.86, p.j + 0.5, 24), radius: 60, color: 0xffb050, alpha: 0.8, kind: "lantern", glow: 0.3, propId: p.id });
      break;
    case "candelabra":
      add({ ...at(ci, cj, 42), radius: 72, color: 0xffb050, alpha: 0.8, kind: "candle", glow: 0.3, propId: p.id });
      for (const u of [0.25, 0.5, 0.72]) add({ ...at(p.i + u, p.j + 0.5, 40), radius: 1, color: 0, alpha: 0, kind: "candle", flame: "s", ...fxAt(p.i + u, p.j + 0.5, 39), propId: p.id });
      break;
    case "waystone":
      add({ ...at(ci, cj, 40), radius: 60, color: 0x5ad0ff, alpha: 0.75, kind: "magic", glow: 0.35 });
      break;
    case "pillar":
      add({ ...at(ci, cj, 36), radius: 44, color: 0xffa040, alpha: 0.55, kind: "lantern", room: p.room });
      break;
    case "pumpkin": {
      const v = p.variant ?? 0;
      if (!JACK_VARIANTS.has(v)) break;
      const z = surfaceHeight(layout, p) + (v === 4 ? 8 : v === 5 ? 12 : 5);
      add({ ...at(ci, cj, z), radius: v === 3 ? 30 : 42, color: 0xff8a30, alpha: 0.7, kind: "jack", glow: 0.22, propId: p.id });
      break;
    }
    case "mushroom":
      if (p.variant === 2) add({ ...at(ci, cj, 6), radius: 24, color: 0x5ad0ff, alpha: 0.5, kind: "magic", glow: 0.2 });
      break;
    case "hut":
      add({ ...at(p.i + 2.9, p.j + 1.5, 14), radius: 46, color: 0xffa040, alpha: 0.7, kind: "lantern", glow: 0.15, propId: p.id });
      break;
    case "archway":
      if (p.variant !== 1) add({ ...at(p.i + 1.1, p.j + 1, 18), radius: 50, color: 0xffd090, alpha: 0.5, kind: "fill" });
      break;
    default:
      break;
  }
}

function fxAt(i: number, j: number, z: number): { fx: number; fy: number } {
  return { fx: isoX(i, j), fy: isoY(i, j, z) };
}
