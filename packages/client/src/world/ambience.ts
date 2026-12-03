import { hashString, type AreaLayout } from "@reporealm/shared";
import type { Spookiness } from "../store/prefs.ts";

/**
 * Ambience (Requirement 45.1): where moonlight falls, where floor fog drifts, how many bats fly,
 * how far flames flicker. Pure, capped, and scaled by Spookiness, so Low draws none of it.
 */

/** A window's moonlight: from its place on the wall, down onto the floor. */
export interface Shaft {
  side: "i0" | "j0";
  /** Along the wall, in tiles. */
  at: number;
  z: number;
}

/** Most moonlight shafts drawn in an Area, and fog puffs on its floor. */
export const SHAFTS_MAX = 4;
export const FLOOR_FOG_MAX = 14;

export function shaftsOf(layout: Pick<AreaLayout, "backWalls">): Shaft[] {
  return layout.backWalls.flatMap((w) => w.decor.filter((d) => d.kind === "window").map((d) => ({ side: w.side, at: d.at + d.width / 2, z: (d.z0 + d.z1) / 2 }))).slice(0, SHAFTS_MAX);
}

/** Where low fog drifts in a Hall: the same places every visit, more in a bigger one. */
export function floorFog(layout: Pick<AreaLayout, "id" | "theme" | "w" | "h">): { x: number; y: number }[] {
  if (layout.theme !== "hall") return [];
  const n = Math.min(FLOOR_FOG_MAX, Math.max(6, Math.round((layout.w * layout.h) / 40)));
  return Array.from({ length: n }, (_, k) => ({
    x: 1 + ((hashString(`${layout.id}:mist:${k}`) % 1000) / 1000) * (layout.w - 2),
    y: 1 + ((hashString(`${layout.id}:mist2:${k}`) % 1000) / 1000) * (layout.h - 2),
  }));
}

const BATS: Record<Spookiness, number> = { low: 0, normal: 3, max: 6 };

/** Bats over an Area: outdoors by night, underground always, a stray pair under a Hall's rafters by night. */
export function batsIn(kind: AreaLayout["kind"], night: boolean, s: Spookiness): number {
  if (kind === "crypt") return BATS[s];
  if (kind === "forest") return night ? (s === "normal" ? 6 : BATS[s]) : 0;
  if (kind === "hall") return night ? Math.min(2, BATS[s]) : 0;
  return 0;
}
