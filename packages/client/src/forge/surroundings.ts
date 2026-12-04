import type { Theme } from "@reporealm/shared";
import { pick, scale, type C } from "./color.ts";
import { HH, HW } from "./iso.ts";
import { dirt, flagstones, grass } from "./materials.ts";
import { fbm, hash3 } from "./noise.ts";
import { P } from "./palette.ts";
import { PixelBuffer } from "./pixel.ts";

/**
 * The ground around an Area (Requirement 54): instead of a flat colour, a tile that fits the place, drawn
 * in isometric space with the same floor shaders as the rooms so it reads as the world going on. A Crypt
 * sits in rubble with lava in its cracks; the lava is also returned on its own, for a glow that pulses.
 * Deterministic, made once per theme, and tiled by the renderer.
 */

/** Tiles across, in each direction: big enough that the repeat isn't noticed. */
const N = 12;
export const SURROUND_W = 2 * HW * N;
export const SURROUND_H = 2 * HH * N;
/** Pixels at each edge blended with the opposite edge, so the tile repeats without a seam. */
const SEAM = 24;

const LAVA = [P.fire[0]!, P.fire[1]!, P.fire[2]!, P.fire[3]!];

/** Where lava runs: thin, winding ridges of noise. 0 for none, up to 1 at a crack's heart. */
function lavaAt(i: number, j: number): number {
  const r = Math.abs(fbm(i * 0.55, j * 0.55, 71) - 0.5);
  return r < 0.03 ? 1 - r / 0.03 : 0;
}

function groundAt(theme: Theme, i: number, j: number, px: number, py: number): C {
  switch (theme) {
    case "forest": {
      const c = grass(i, j, px, py, 301);
      // A few flowers and toadstools in the grass.
      const h = hash3(Math.floor(i * 4), Math.floor(j * 4), 302);
      if (h > 0.9985) return pick(P.pumpkin, 2);
      if (h > 0.9975) return pick(P.bone, 2);
      return scale(c, 0.78);
    }
    case "crypt": {
      const glow = lavaAt(i, j);
      if (glow > 0) return LAVA[Math.min(3, Math.floor(glow * 4))]!;
      // Rubble cooling near the lava.
      const near = Math.abs(fbm(i * 0.55, j * 0.55, 71) - 0.5) < 0.06;
      const c = flagstones(i, j, px, py, P.coldStone, 2, 303, { cracks: true });
      return near ? scale(pick(P.autumn, 0), 1) : scale(c, 0.62);
    }
    case "tavern":
    case "hall": {
      const c = flagstones(i * 1.4, j * 1.4, px, py, P.warmStone, 1, theme === "hall" ? 304 : 305, { moss: true });
      // Puddles catch the light.
      if (fbm(i * 0.4, j * 0.4, 306) > 0.74) return scale(pick(P.glass, 1), 0.9);
      return scale(c, theme === "hall" ? 0.5 : 0.58);
    }
    case "warroom":
      return scale(dirt(i, j, px, py, 307), 0.6);
  }
}

/** One theme's ground tile, and the lava on its own (a Crypt only). */
export function surroundTile(theme: Theme): { ground: PixelBuffer; lava: PixelBuffer | null } {
  const ground = new PixelBuffer(SURROUND_W, SURROUND_H);
  const lava = theme === "crypt" ? new PixelBuffer(SURROUND_W, SURROUND_H) : null;
  const at = (x: number, y: number): [number, number] => [(x / HW + y / HH) / 2, (y / HH - x / HW) / 2];
  const base = (x: number, y: number) => {
    const [i, j] = at(x, y);
    return groundAt(theme, i, j, x, y);
  };
  for (let y = 0; y < SURROUND_H; y++)
    for (let x = 0; x < SURROUND_W; x++) {
      let c = base(x, y);
      // Blend each edge with what lies past the opposite one: the tile then wraps without a seam.
      const tx = x < SEAM ? 0.5 - (x / SEAM) * 0.5 : 0;
      const ty = y < SEAM ? 0.5 - (y / SEAM) * 0.5 : 0;
      if (tx > 0 && hash3(x, y, 308) < tx) c = base(x + SURROUND_W, y);
      if (ty > 0 && hash3(x, y, 309) < ty) c = base(x, y + SURROUND_H);
      ground.put(x, y, c);
      if (lava) {
        const [i, j] = at(x, y);
        const g = lavaAt(i, j);
        if (g > 0) lava.put(x, y, LAVA[Math.min(3, Math.floor(g * 4))]!);
      }
    }
  return { ground, lava };
}
