import type { AreaLayout } from "../types.ts";
import { LayoutBuilder } from "./builder.ts";

export const TAVERN_TOPICS = ["Halloween party", "Vitest tips", "Rust vs Go", "We're hiring", "Pair on bugs"] as const;

/**
 * The Haunted Tavern: a fixed, hand-designed layout. One door (on the top-left wall),
 * a bar with bottle shelves, a hearth, windows, a feast table on a crimson rug,
 * five small Tables with topic signs, a notice board, and a Waystone.
 */
export function generateTavernLayout(realmId: string): AreaLayout {
  const W = 22;
  const H = 18;
  const b = new LayoutBuilder(W, H, "stone");

  // Wooden platform behind and around the bar.
  b.fillFloor(0, 0, 5, 10, "wood");

  // Back walls.
  b.backWalls.push({
    side: "i0",
    from: -0.5,
    to: H,
    height: 72,
    thickness: 0.5,
    decor: [
      { kind: "shelf", at: 0.6, width: 7.2, z0: 18, z1: 70 },
      { kind: "shield", at: 9.1, width: 1.1, z0: 38, z1: 56, color: "#922a2a" },
      { kind: "door", at: 11, width: 2, z0: 0, z1: 46, label: "Guild Hall" },
      { kind: "board", at: 14.4, width: 2.2, z0: 22, z1: 52 },
      // Listed last so every other decoration draws over it.
      { kind: "garland", at: 0, width: H, z0: 54, z1: 66 },
    ],
  });
  b.backWalls.push({
    side: "j0",
    from: 0,
    to: W,
    height: 72,
    thickness: 0.5,
    decor: [
      { kind: "banner", at: 2.1, width: 0.9, z0: 24, z1: 66, color: "#922a2a", variant: 0 },
      { kind: "window", at: 12, width: 1.6, z0: 16, z1: 62 },
      { kind: "window", at: 15, width: 1.6, z0: 16, z1: 62 },
      { kind: "banner", at: 18.2, width: 0.9, z0: 24, z1: 66, color: "#5a3a82", variant: 1 },
      { kind: "shield", at: 20.2, width: 1.1, z0: 36, z1: 54, color: "#3a5a8a" },
      { kind: "garland", at: 0, width: W, z0: 54, z1: 66 },
    ],
  });

  // Bar counter along the top-left wall, with stools and barrels.
  for (let j = 1; j <= 8; j++) {
    let connect = 0;
    if (j > 1) connect |= 4;
    if (j < 8) connect |= 8;
    b.prop({ kind: "counter", i: 3, j, connect });
  }
  b.prop({ kind: "food", i: 3, j: 2, variant: 7 });
  b.prop({ kind: "food", i: 3, j: 5, variant: 4 });
  b.prop({ kind: "candle", i: 3, j: 7 });
  for (const j of [2, 4, 6]) b.prop({ kind: "stool", i: 4, j });
  b.prop({ kind: "barrel", i: 0, j: 0 });
  b.prop({ kind: "barrel", i: 1, j: 0, variant: 1 });
  b.prop({ kind: "crate", i: 0, j: 8 });
  b.prop({ kind: "barrel", i: 0, j: 9, variant: 2 });

  // Hearth on the top-right wall.
  b.prop({ kind: "fireplace", i: 7, j: 0, w: 3, d: 1 });
  b.prop({ kind: "firewood", i: 6, j: 0 });
  // Hazel the Hedge Witch brews here; her broom leans on the wall.
  b.prop({ kind: "cauldron", i: 10, j: 1 });
  b.prop({ kind: "broom", i: 10, j: 0, facing: "+j" }, { solid: false });

  // Halloween: jack-o'-lanterns on the bar, by the door, and a pumpkin pile in the corner.
  b.prop({ kind: "pumpkin", i: 3, j: 8, variant: 3 }, { solid: false });
  b.prop({ kind: "pumpkin", i: 0, j: 10, variant: 4 }, { solid: true });
  b.signpost("tavern-door", 0, 13, "Your Guild Hall");
  b.prop({ kind: "pumpkin", i: 21, j: 2, variant: 5 }, { solid: true });

  // Wall candles.
  b.prop({ kind: "sconce", i: 0, j: 10.4, facing: "+i" });
  b.prop({ kind: "sconce", i: 0, j: 13.6, facing: "+i" });
  b.prop({ kind: "sconce", i: 5, j: 0, facing: "+j" });
  b.prop({ kind: "sconce", i: 11.4, j: 0, facing: "+j" });
  b.prop({ kind: "sconce", i: 17.4, j: 0, facing: "+j" });

  // Feast table (Table 1) on a rug.
  b.prop({ kind: "rug", i: 7, j: 5, w: 8, d: 4, variant: 0 }, { solid: false });
  b.table(
    "table-1",
    8,
    6,
    6,
    2,
    [
      { i: 8, j: 5, facing: "+j" },
      { i: 10, j: 5, facing: "+j" },
      { i: 12, j: 5, facing: "+j" },
      { i: 9, j: 8, facing: "-j" },
      { i: 11, j: 8, facing: "-j" },
      { i: 13, j: 8, facing: "-j" },
      { i: 7, j: 6, facing: "+i" },
      { i: 14, j: 7, facing: "-i" },
    ],
    { label: "Feast table", topic: "Lich watch party" },
  );
  const feast: [number, number, number][] = [
    [8, 6, 1],
    [9, 6, 2],
    [10, 6, 0],
    [11, 7, 3],
    [12, 6, 4],
    [13, 7, 1],
    [9, 7, 5],
    [12, 7, 2],
  ];
  for (const [i, j, v] of feast) b.prop({ kind: "food", i, j, variant: v });
  b.prop({ kind: "candle", i: 10, j: 7 });
  b.prop({ kind: "candle", i: 13, j: 6 });
  b.prop({ kind: "pumpkin", i: 11, j: 6, variant: 3 }, { solid: false });
  b.prop({ kind: "pumpkin", i: 8, j: 7, variant: 3 }, { solid: false });

  // Small Tables with topic signs.
  const small: { id: string; i: number; j: number; sign: [number, number] }[] = [
    { id: "table-2", i: 15, j: 2, sign: [17, 2] },
    { id: "table-3", i: 18, j: 8, sign: [20, 7] },
    { id: "table-4", i: 6, j: 12, sign: [8, 11] },
    { id: "table-5", i: 12, j: 13, sign: [14, 12] },
    { id: "table-6", i: 17, j: 13, sign: [19, 12] },
  ];
  small.forEach((t, k) => {
    const topic = TAVERN_TOPICS[k] ?? "Open table";
    b.table(
      t.id,
      t.i,
      t.j,
      2,
      1,
      [
        { i: t.i, j: t.j - 1, facing: "+j" },
        { i: t.i + 1, j: t.j + 1, facing: "-j" },
      ],
      { label: `Table ${k + 2}`, topic },
      1,
    );
    b.prop({ kind: "candle", i: t.i + 1, j: t.j });
    b.prop({ kind: "food", i: t.i, j: t.j, variant: 4 + (k % 3) });
    b.prop({ kind: "sign", i: t.sign[0], j: t.sign[1], label: topic, zone: t.id });
  });

  // Corners and the Waystone.
  b.prop({ kind: "barrel", i: 20, j: 0, variant: 1 });
  b.prop({ kind: "barrel", i: 21, j: 0 });
  b.prop({ kind: "crate", i: 21, j: 1 });
  b.prop({ kind: "plant", i: 6, j: 1 });
  b.prop({ kind: "crate", i: 0, j: 16 });
  b.prop({ kind: "barrel", i: 0, j: 17, variant: 2 });
  b.prop({ kind: "waystone", i: 20, j: 15 });
  // The Town Crier, by the notice board (Requirement 44.2).
  b.prop({ kind: "crier", i: 1, j: 16 });

  // Zones.
  b.zone({ id: "tavern-door", kind: "door", i: 0, j: 11, w: 1, d: 2, label: "Your Guild Hall", target: { kind: "hall", id: "home" } });
  b.zone({ id: "tavern-waystone", kind: "waystone", i: 19, j: 14, w: 3, d: 3, label: "Waystone" });
  b.zone({ id: "tavern-crier", kind: "crier", i: 1, j: 15, w: 2, d: 3, label: "Town Crier" });
  b.zone({ id: "tavern-notice", kind: "notice", i: 0, j: 14, w: 1, d: 3, label: "Notice board" });

  return b.build({
    id: `tavern:${realmId}`,
    kind: "tavern",
    name: "The Haunted Tavern",
    theme: "tavern",
    spawn: { x: 1.4, y: 12.0 },
    arrivals: { "from:door": { x: 1.4, y: 12.0 } },
  });
}
