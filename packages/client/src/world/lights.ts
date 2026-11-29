import type { AreaLayout, Prop, Theme } from "@reporealm/shared";
import { isoX, isoY } from "../forge/iso.ts";
import { surfaceHeight } from "../forge/index.ts";
import { REPO_COLORS } from "../demo/realm.ts";

export type LightKind = "candle" | "torch" | "fire" | "window" | "magic" | "fill" | "portal" | "lantern";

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
}

export const AMBIENT: Record<Theme, number> = {
  tavern: 0x8c7c8e,
  hall: 0x8a8296,
  crypt: 0x5a6890,
  forest: 0x68788a,
};

const at = (i: number, j: number, z: number) => ({ px: isoX(i, j), py: isoY(i, j, z) });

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
        add({ ...at(wi, wj + (wall.side === "j0" ? 0.2 : 0), 22), radius: 70, color: c, alpha: 0.75, kind: "portal", glow: 0.35 });
      } else if (d.kind === "door" || d.kind === "gate") {
        add({ ...at(wall.side === "j0" ? mid : 0.6, wall.side === "j0" ? 0.6 : mid, 50), radius: 40, color: 0xffb060, alpha: 0.35, kind: "candle" });
      }
    }
  }

  // Broad fills so no corner falls to pure ambient.
  if (layout.theme === "tavern" || layout.theme === "hall") {
    add({ ...at(layout.w / 2, layout.h / 2, 0), radius: Math.max(layout.w, layout.h) * 13, color: 0xffd2a0, alpha: 0.32, kind: "fill" });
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
      add({ ...at(p.i + 0.86, p.j + 0.5, 24), radius: 60, color: 0xffb050, alpha: 0.8, kind: "lantern", glow: 0.3 });
      break;
    case "candelabra":
      add({ ...at(ci, cj, 42), radius: 72, color: 0xffb050, alpha: 0.8, kind: "candle", glow: 0.3 });
      for (const u of [0.25, 0.5, 0.72]) add({ ...at(p.i + u, p.j + 0.5, 40), radius: 1, color: 0, alpha: 0, kind: "candle", flame: "s", ...fxAt(p.i + u, p.j + 0.5, 39), propId: p.id });
      break;
    case "waystone":
      add({ ...at(ci, cj, 40), radius: 60, color: 0x5ad0ff, alpha: 0.75, kind: "magic", glow: 0.35 });
      break;
    case "pillar":
      add({ ...at(ci, cj, 36), radius: 44, color: 0xffa040, alpha: 0.55, kind: "lantern", room: p.room });
      break;
    case "pumpkin":
      if (p.variant === 3) add({ ...at(ci, cj, 6), radius: 30, color: 0xff8a30, alpha: 0.6, kind: "candle", glow: 0.2 });
      break;
    case "mushroom":
      if (p.variant === 2) add({ ...at(ci, cj, 6), radius: 24, color: 0x5ad0ff, alpha: 0.5, kind: "magic", glow: 0.2 });
      break;
    case "hut":
      add({ ...at(p.i + 2.9, p.j + 1.5, 14), radius: 46, color: 0xffa040, alpha: 0.7, kind: "lantern", glow: 0.15 });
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

export function repoColor(repo: string): number {
  return parseInt((REPO_COLORS[repo] ?? "#4aa0ff").slice(1), 16);
}
