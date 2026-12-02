import type { MapPlace, MapView } from "../protocol.ts";
import type { AreaRef } from "../types.ts";

/**
 * Where each place goes on the Realm_Map (Requirement 37.3), laid out like a Guild_Hall seen
 * from inside: Crypts in a row along the back wall in Portal order; the Tavern, Forest, and
 * War_Room doors down the left wall in wall order; the Player's Halls on the floor between
 * them; other Guilds down the right side. Pure and deterministic: the order places arrive in
 * never matters.
 */

export interface MapCell {
  /** `mapKey` of the place. */
  key: string;
  place: MapPlace;
  col: number;
  row: number;
}

export interface MapGrid {
  cols: number;
  rows: number;
  cells: MapCell[];
}

export function mapKey(ref: AreaRef): string {
  return `${ref.kind}:${ref.id}`;
}

/** Places per row in the Halls' part of the floor. */
const HALLS_PER_ROW = 2;

export function mapLayout(view: Pick<MapView, "places">): MapGrid {
  const of = (group: MapPlace["group"]) =>
    view.places
      .filter((p) => p.group === group)
      .sort((a, b) => a.order - b.order || (mapKey(a.ref) < mapKey(b.ref) ? -1 : 1));
  const crypts = of("crypt");
  const halls = of("hall");
  const left = [...of("tavern"), ...of("forest"), ...of("warroom")];
  const guilds = of("guild");
  const cells: MapCell[] = [];
  const put = (place: MapPlace, col: number, row: number) => cells.push({ key: mapKey(place.ref), place, col, row });

  // Column 0 is the left wall, row 0 the back wall; the corner between them stays empty.
  crypts.forEach((p, k) => put(p, 1 + k, 0));
  left.forEach((p, k) => put(p, 0, 1 + k));
  halls.forEach((p, k) => put(p, 1 + (k % HALLS_PER_ROW), 1 + Math.floor(k / HALLS_PER_ROW)));
  const floor = Math.max(1, crypts.length, Math.min(HALLS_PER_ROW, halls.length));
  guilds.forEach((p, k) => put(p, 1 + floor, 1 + k));

  return {
    cols: 1 + floor + (guilds.length > 0 ? 1 : 0),
    rows: 1 + Math.max(1, left.length, Math.ceil(halls.length / HALLS_PER_ROW), guilds.length),
    cells,
  };
}
