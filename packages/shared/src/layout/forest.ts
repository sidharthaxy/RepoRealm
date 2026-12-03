import { hashString, hash3 } from "../hash.ts";
import type { AreaLayout, PropKind } from "../types.ts";
import { LayoutBuilder } from "./builder.ts";

/**
 * The Haunted Forest outside a Guild Hall: a clearing with a campfire, huts, a pumpkin
 * patch, a small graveyard, lantern-lit paths, and dense trees at the edges. Seeded by
 * the Guild id, so each Guild has its own forest and it never changes between visits.
 */
export function generateForestLayout(guildId: string): AreaLayout {
  const W = 34;
  const H = 30;
  const seed = hashString(`forest:${guildId}`);
  const b = new LayoutBuilder(W, H, "grass");
  const reserved = new Set<string>();
  const key = (i: number, j: number) => `${i},${j}`;
  const reserve = (i0: number, j0: number, w: number, d: number) => {
    for (let j = j0; j < j0 + d; j++) for (let i = i0; i < i0 + w; i++) reserved.add(key(i, j));
  };

  const cx = 17;
  const cy = 15;

  // Paths: gate → clearing, clearing → huts. Dirt with a slight wobble.
  const path = (ax: number, ay: number, bx: number, by: number) => {
    const steps = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
    for (let s = 0; s <= steps; s++) {
      const t = s / Math.max(1, steps);
      const wob = Math.round((hash3(s, 7, seed) - 0.5) * 1.2);
      const x = Math.round(ax + (bx - ax) * t);
      const y = Math.round(ay + (by - ay) * t);
      const horizontal = Math.abs(bx - ax) >= Math.abs(by - ay);
      for (let k = 0; k < 2; k++) {
        const pi = horizontal ? x : x + k + wob;
        const pj = horizontal ? y + k + wob : y;
        b.setFloor(pi, pj, "dirt");
        reserve(pi - 1, pj - 1, 3, 3);
      }
    }
  };
  path(0, 14, cx, 14);
  path(cx, cy, 9, 8);
  path(cx, cy, 25, 9);
  path(cx, cy, 24, 23);
  path(cx, cy, 10, 22);

  // Clearing.
  for (let j = cy - 5; j <= cy + 5; j++)
    for (let i = cx - 6; i <= cx + 6; i++) {
      const dx = (i - cx) / 6;
      const dy = (j - cy) / 5;
      const d = dx * dx + dy * dy;
      if (d < 0.55) b.setFloor(i, j, "dirt");
      else if (d < 1 && hash3(i, j, seed) < 0.45) b.setFloor(i, j, "dirt");
      if (d < 1.1) reserved.add(key(i, j));
    }

  // Campfire and logs.
  b.prop({ kind: "campfire", i: cx, j: cy });
  b.prop({ kind: "log", i: cx - 2, j: cy - 1, facing: "+j" });
  b.prop({ kind: "log", i: cx + 2, j: cy + 1, facing: "+j" });
  b.prop({ kind: "log", i: cx - 1, j: cy + 2, facing: "+i" });

  // Huts.
  const huts: [number, number, number][] = [
    [6, 4, 0],
    [24, 5, 1],
    [23, 22, 2],
  ];
  for (const [hi, hj, v] of huts) {
    b.prop({ kind: "hut", i: hi, j: hj, w: 3, d: 3, variant: v, facing: "+j" });
    reserve(hi - 1, hj - 1, 5, 6);
    b.prop({ kind: "lantern", i: hi + 3, j: hj + 3 });
    // A jack-o'-lantern by every door.
    b.prop({ kind: "pumpkin", i: hi - 1, j: hj + 3, variant: 4 }, { solid: true });
  }
  // The witch's hut: a broom by the door.
  b.prop({ kind: "broom", i: 26, j: 25, facing: "+j" }, { solid: false });

  // Pumpkin patch with a fence.
  const pi0 = 11;
  const pj0 = 3;
  for (let i = pi0; i < pi0 + 5; i++) {
    b.prop({ kind: "fence", i, j: pj0, facing: "+j" });
    b.prop({ kind: "fence", i, j: pj0 + 4, facing: "+j", variant: i === pi0 + 2 ? 1 : 0 }, { solid: i !== pi0 + 2 });
  }
  for (let j = pj0 + 1; j < pj0 + 4; j++) {
    b.prop({ kind: "fence", i: pi0, j, facing: "+i" });
    b.prop({ kind: "fence", i: pi0 + 4, j, facing: "+i" });
  }
  for (let j = pj0 + 1; j < pj0 + 4; j++)
    for (let i = pi0 + 1; i < pi0 + 4; i++) {
      b.setFloor(i, j, "dirt");
      if (hash3(i, j, seed + 3) < 0.75) b.prop({ kind: "pumpkin", i, j, variant: Math.floor(hash3(i, j, seed + 4) * 4) }, { solid: false });
    }
  reserve(pi0 - 1, pj0 - 1, 7, 7);
  b.prop({ kind: "pumpkin", i: pi0 - 1, j: pj0 + 5, variant: 5 }, { solid: true });

  // Small graveyard.
  const gi0 = 4;
  const gj0 = 20;
  for (let k = 0; k < 6; k++) {
    const gi = gi0 + (k % 3) * 2;
    const gj = gj0 + Math.floor(k / 3) * 2;
    b.prop({ kind: "grave", i: gi, j: gj, variant: k % 3 });
  }
  b.prop({ kind: "deadtree", i: gi0 + 6, j: gj0 + 1 });
  reserve(gi0 - 1, gj0 - 1, 9, 6);

  // Lanterns along the main path, the Bounty Board by the gate.
  for (const [li, lj] of [
    [4, 12],
    [10, 17],
    [22, 12],
    [13, 11],
  ] as [number, number][]) {
    b.prop({ kind: "lantern", i: li, j: lj });
    reserved.add(key(li, lj));
  }
  // Small jack-o'-lanterns along the paths (path-side tiles are already reserved).
  for (const [ji, jj] of [
    [7, 12],
    [11, 17],
    [21, 16],
    [20, 11],
  ] as [number, number][]) {
    if (b.isFree(ji, jj)) b.prop({ kind: "pumpkin", i: ji, j: jj, variant: 3 }, { solid: true });
  }
  b.prop({ kind: "board", i: 3, j: 10, w: 2, d: 1 });
  // A Scarecrow minds it: asking him opens the board too (Requirement 44.3).
  b.prop({ kind: "scarecrow", i: 5, j: 9 });
  reserve(2, 9, 5, 3);
  b.zone({ id: "forest-scarecrow", kind: "board", i: 5, j: 9, w: 2, d: 2, label: "Scarecrow" });
  b.zone({ id: "forest-board", kind: "board", i: 2, j: 10, w: 4, d: 3, label: "Bounty Board" });

  // Gate back to the Guild Hall.
  b.prop({ kind: "archway", i: 0, j: 14, w: 1, d: 2, facing: "+i", label: "Guild Hall", variant: 1 }, { solid: false });
  b.zone({ id: "forest-gate", kind: "exit", i: 0, j: 14, w: 1, d: 2, label: "Back to the Guild Hall", target: { kind: "hall", id: "home" } });
  b.signpost("forest-gate", 0, 13, "Guild Hall");
  reserve(0, 12, 3, 6);

  // Trees: dense at the edges, sparse inside.
  const kinds: PropKind[] = ["tree", "pine", "tree", "deadtree", "pine", "tree"];
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      if (reserved.has(key(i, j)) || !b.isFree(i, j)) continue;
      const edge = Math.min(i, j, W - 1 - i, H - 1 - j);
      const r = hash3(i, j, seed + 11);
      const pick = kinds[Math.floor(hash3(i, j, seed + 12) * kinds.length)]!;
      if (edge < 3 && r < 0.42 && (i + j) % 2 === 0) {
        b.prop({ kind: pick, i, j, variant: Math.floor(hash3(i, j, seed + 13) * 4) });
      } else if (edge >= 3 && r < 0.035) {
        b.prop({ kind: pick, i, j, variant: Math.floor(hash3(i, j, seed + 13) * 4) });
      } else if (r > 0.965) {
        b.prop({ kind: "bush", i, j, variant: Math.floor(hash3(i, j, seed + 14) * 3) }, { solid: false });
      } else if (r > 0.95) {
        b.prop({ kind: "mushroom", i, j, variant: Math.floor(hash3(i, j, seed + 15) * 3) }, { solid: false });
      } else if (r > 0.94 && edge >= 2) {
        b.prop({ kind: "rock", i, j, variant: Math.floor(hash3(i, j, seed + 16) * 3) });
      }
    }

  return b.build({
    id: `forest:${guildId}`,
    kind: "forest",
    name: "The Haunted Forest",
    theme: "forest",
    spawn: { x: 1.6, y: 15 },
    arrivals: { "from:hall": { x: 1.6, y: 15 } },
    slabDepth: 22,
  });
}

/** Open spots in the forest where creatures can appear, in a stable order. */
export function forestSpawnPoints(layout: AreaLayout, guildId: string, count: number): { x: number; y: number }[] {
  const seed = hashString(`spawn:${guildId}`);
  const cells: { x: number; y: number; r: number }[] = [];
  for (let j = 4; j < layout.h - 4; j++)
    for (let i = 4; i < layout.w - 4; i++) {
      if (layout.solid[j * layout.w + i] !== 0) continue;
      const dx = i - 17;
      const dy = j - 15;
      const d2 = dx * dx + dy * dy;
      if (d2 < 16) continue;
      cells.push({ x: i + 0.5, y: j + 0.5, r: hash3(i, j, seed) });
    }
  cells.sort((a, b) => a.r - b.r);
  const out: { x: number; y: number }[] = [];
  for (const c of cells) {
    if (out.every((o) => Math.abs(o.x - c.x) + Math.abs(o.y - c.y) > 4)) out.push({ x: c.x, y: c.y });
    if (out.length >= count) break;
  }
  return out;
}
