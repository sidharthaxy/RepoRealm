import type { AreaLayout, Facing } from "../types.ts";
import { LayoutBuilder } from "./builder.ts";

export interface WarRoomInput {
  allianceId: string;
  /** The Alliance's name. */
  name: string;
  /** Its issue label, shown on the sign by the Bounty Board. */
  label?: string;
  /** The two Guilds, in the Alliance's order: a door back to each one's Guild_Hall. */
  guilds: [{ id: string; name: string; color: string }, { id: string; name: string; color: string }];
}

export const WAR_TABLE_ZONE = "war-table";

/**
 * A manual Alliance's War_Room (Requirement 31.2): a lantern-lit map room shared by two
 * Guilds. A war table with seats on a rug, the Alliance's Bounty_Board and a Waystone along
 * the walls, and one door on the top-left wall back to each Guild_Hall, hung with that
 * Guild's banner. No windows, so the lanterns are always the light. Deterministic: the same
 * input gives the same room.
 */
export function generateWarRoomLayout(input: WarRoomInput): AreaLayout {
  const W = 18;
  const H = 15;
  const [ga, gb] = input.guilds;
  const b = new LayoutBuilder(W, H, "hallwood");
  b.fillFloor(0, 10, 4, 3, "stone");

  b.backWalls.push({
    side: "i0",
    from: -0.5,
    to: H,
    height: 72,
    thickness: 0.5,
    decor: [
      { kind: "door", at: 2, width: 2, z0: 0, z1: 46, label: `${ga.name} Guild Hall` },
      { kind: "banner", at: 4.55, width: 0.9, z0: 26, z1: 66, color: ga.color, variant: 2 },
      { kind: "door", at: 7, width: 2, z0: 0, z1: 46, label: `${gb.name} Guild Hall` },
      { kind: "banner", at: 9.55, width: 0.9, z0: 26, z1: 66, color: gb.color, variant: 2 },
      { kind: "shield", at: 11.2, width: 1.1, z0: 36, z1: 54, color: "#922a2a" },
      { kind: "garland", at: 0, width: H, z0: 58, z1: 70 },
    ],
  });
  b.backWalls.push({
    side: "j0",
    from: 0,
    to: W,
    height: 72,
    thickness: 0.5,
    decor: [
      { kind: "shelf", at: 0.8, width: 3.4, z0: 18, z1: 70 },
      { kind: "banner", at: 5.1, width: 0.9, z0: 24, z1: 66, color: ga.color, variant: 1 },
      { kind: "shield", at: 6.4, width: 1.1, z0: 36, z1: 54, color: ga.color },
      { kind: "shield", at: 8.2, width: 1.1, z0: 36, z1: 54, color: gb.color },
      { kind: "banner", at: 9.6, width: 0.9, z0: 24, z1: 66, color: gb.color, variant: 1 },
      { kind: "garland", at: 0, width: W, z0: 58, z1: 70 },
    ],
  });

  // A door back to each Guild_Hall, between a jack-o'-lantern and its signpost.
  b.zone({ id: `exit-${ga.id}`, kind: "exit", i: 0, j: 2, w: 1, d: 2, label: `${ga.name} Guild Hall`, target: { kind: "hall", id: ga.id } });
  b.zone({ id: `exit-${gb.id}`, kind: "exit", i: 0, j: 7, w: 1, d: 2, label: `${gb.name} Guild Hall`, target: { kind: "hall", id: gb.id } });
  for (const j of [1, 6]) b.prop({ kind: "pumpkin", i: 0, j, variant: j % 2 === 0 ? 4 : 3 }, { solid: true });
  b.signpost(`exit-${ga.id}`, 0, 4, `${ga.name} Guild Hall`);
  b.signpost(`exit-${gb.id}`, 0, 9, `${gb.name} Guild Hall`);
  b.prop({ kind: "sconce", i: 0, j: 5.5, facing: "+i" });
  b.prop({ kind: "sconce", i: 0, j: 10.6, facing: "+i" });
  b.prop({ kind: "sconce", i: 4.4, j: 0, facing: "+j" });
  b.prop({ kind: "sconce", i: 11.2, j: 0, facing: "+j" });

  // The war table on a crimson rug, candles and a jack-o'-lantern on the campaign map.
  b.prop({ kind: "rug", i: 4, j: 3, w: 8, d: 6, variant: 0 }, { solid: false });
  const seats: { i: number; j: number; facing: Facing }[] = [
    ...[6, 7, 8, 9].map((i) => ({ i, j: 4, facing: "+j" as const })),
    ...[6, 7, 8, 9].map((i) => ({ i, j: 7, facing: "-j" as const })),
    { i: 5, j: 5, facing: "+i" },
    { i: 10, j: 6, facing: "-i" },
  ];
  b.table(WAR_TABLE_ZONE, 6, 5, 4, 2, seats, { label: "War table", topic: input.name });
  b.prop({ kind: "candle", i: 6, j: 5 });
  b.prop({ kind: "candle", i: 9, j: 6 });
  b.prop({ kind: "pumpkin", i: 8, j: 5, variant: 3 }, { solid: false });
  b.prop({ kind: "food", i: 7, j: 6, variant: 6 });

  // The Alliance's Bounty_Board, its sign, and the Waystone.
  b.prop({ kind: "board", i: 12, j: 1, w: 2, d: 1 });
  b.zone({ id: "warroom-board", kind: "board", i: 11, j: 1, w: 4, d: 2, label: "Bounty Board" });
  b.prop({ kind: "sign", i: 3, j: 1, label: input.label ? `${input.name} · ${input.label}` : input.name });
  b.prop({ kind: "waystone", i: 13, j: 8 });
  b.zone({ id: "warroom-waystone", kind: "waystone", i: 12, j: 7, w: 3, d: 3, label: "Waystone" });

  // Lanterns, candelabras, and Halloween clutter.
  b.prop({ kind: "lantern", i: 15, j: 3 });
  b.prop({ kind: "lantern", i: 15, j: 10 });
  b.prop({ kind: "candelabra", i: 1, j: 11 });
  b.prop({ kind: "candelabra", i: 10, j: 11 });
  b.prop({ kind: "bench", i: 6, j: 11, w: 2, d: 1 });
  b.prop({ kind: "barrel", i: 15, j: 0 });
  b.prop({ kind: "crate", i: 14, j: 0, variant: 1 });
  b.prop({ kind: "crate", i: 0, j: 12 });
  b.prop({ kind: "pumpkin", i: 15, j: 12, variant: 5 }, { solid: true });
  b.prop({ kind: "pumpkin", i: 3, j: 12, variant: 4 }, { solid: true });

  return b.build({
    id: `warroom:${input.allianceId}`,
    kind: "warroom",
    name: `${input.name} War Room`,
    theme: "warroom",
    spawn: { x: 13.5, y: 9.6 },
    arrivals: {
      [`from:hall:${ga.id}`]: { x: 1.5, y: 3.0 },
      [`from:hall:${gb.id}`]: { x: 1.5, y: 8.0 },
      "from:waystone": { x: 13.5, y: 9.6 },
    },
  });
}
