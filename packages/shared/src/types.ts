/**
 * Shared contracts for RepoRealm.
 *
 * World coordinates: an Area is a grid of `w × h` tiles. Tile (i, j) covers
 * [i, i + 1) × [j, j + 1). Characters move continuously in (x, y) on that grid.
 * The client projects (i, j) isometrically; nothing here knows about pixels
 * except heights, which are given in art pixels.
 */

/** `warroom`: a manual Alliance's War_Room (Requirement 31), `warroom:<allianceId>`. */
export type AreaKind = "hall" | "crypt" | "tavern" | "forest" | "warroom";
export type Theme = "tavern" | "hall" | "crypt" | "forest" | "warroom";

export type ClassName = "ghost-hunter" | "illusionist" | "warlock" | "artificer" | "bard" | "oracle";

export const CLASS_LABEL: Record<ClassName, string> = {
  "ghost-hunter": "Ghost Hunter",
  illusionist: "Illusionist",
  warlock: "Warlock",
  artificer: "Artificer",
  bard: "Bard",
  oracle: "Oracle",
};

export type FloorKind = "none" | "stone" | "wood" | "crypt" | "grass" | "dirt" | "hallwood";

export interface AreaRef {
  kind: AreaKind;
  id: string;
}

export type WallSide = "i0" | "j0";

export type WallDecorKind =
  | "window"
  | "door"
  | "banner"
  | "shelf"
  | "board"
  | "shield"
  | "portal"
  | "trophies"
  | "gate"
  | "garland"
  /** The Guild_Hall's wall calendar: it opens the Almanac (Requirement 36.3). */
  | "calendar";

export interface WallDecor {
  kind: WallDecorKind;
  /** Start along the wall, in tiles. */
  at: number;
  /** Width along the wall, in tiles. */
  width: number;
  /** Bottom and top heights in art pixels. */
  z0: number;
  z1: number;
  color?: string;
  label?: string;
  variant?: number;
}

/** A full-height wall baked into the backdrop along the top-left (i0) or top-right (j0) edge. */
export interface BackWall {
  side: WallSide;
  from: number;
  to: number;
  height: number;
  thickness: number;
  decor: WallDecor[];
}

export type PropKind =
  | "table"
  | "chair"
  | "stool"
  | "counter"
  | "barrel"
  | "crate"
  | "candle"
  | "food"
  | "rug"
  | "fireplace"
  | "cauldron"
  | "firewood"
  | "sign"
  | "waystone"
  | "board"
  | "sconce"
  | "torch"
  | "pillar"
  | "grave"
  | "bones"
  | "cobweb"
  | "chest"
  | "vault"
  | "brazier"
  | "campfire"
  | "tree"
  | "pine"
  | "deadtree"
  | "bush"
  | "rock"
  | "mushroom"
  | "pumpkin"
  | "fence"
  | "hut"
  | "lantern"
  | "log"
  | "rope"
  | "candelabra"
  | "bench"
  | "plant"
  | "archway"
  | "broom"
  /** The Town Crier, a witch at the Tavern's notice board (Requirement 44.2). */
  | "crier"
  /** Beside each Forest's Bounty_Board (Requirement 44.3). */
  | "scarecrow";

/**
 * Pumpkin variants: 0–2 plain (small to large), 3 small jack-o'-lantern,
 * 4 big jack-o'-lantern, 5 pile of pumpkins with a jack-o'-lantern on top.
 */
export const JACK_VARIANTS: ReadonlySet<number> = new Set([3, 4, 5]);

export type Facing = "+i" | "-i" | "+j" | "-j";

export interface Prop {
  id: string;
  kind: PropKind;
  i: number;
  j: number;
  /** Footprint along i and j in tiles (default 1). */
  w?: number;
  d?: number;
  facing?: Facing;
  variant?: number;
  /** Bitmask of connected neighbours for tables and counters: 1 = -i, 2 = +i, 4 = -j, 8 = +j. */
  connect?: number;
  label?: string;
  color?: string;
  /** The Table zone a topic sign belongs to. */
  zone?: string;
  /** A signpost: the door, Portal, or exit zone whose destination its label names, always readable (Requirement 39.3). */
  signpost?: string;
  /** The Lobby plaque naming the Crypt's Keeper (Requirement 50.3); the name comes with the Area, not the layout. */
  plaque?: boolean;
  /** Crypt Room id this prop belongs to (torches use it for Room health). */
  room?: string;
  /** The repository file a Pillar or Gravestone stands for (Diff_View "Latest change"). */
  path?: string;
}

export type ZoneKind = "door" | "portal" | "waystone" | "board" | "table" | "vault" | "exit" | "foyer" | "notice" | "leaderboard" | "keeper" | "crier";

export interface Zone {
  id: string;
  kind: ZoneKind;
  i: number;
  j: number;
  w: number;
  d: number;
  label: string;
  target?: AreaRef;
  /** A Portal to a repository the viewer can't read (Requirement 50.5): it names no repository. */
  locked?: boolean;
  topic?: string;
  /** Seats for Tables: positions and the direction a seated character faces. */
  seats?: { x: number; y: number; facing: Facing }[];
}

export interface RoomInfo {
  id: string;
  label: string;
  i: number;
  j: number;
  w: number;
  d: number;
}

export interface AreaLayout {
  id: string;
  kind: AreaKind;
  name: string;
  theme: Theme;
  w: number;
  h: number;
  /** Floor per tile, index j * w + i. */
  floor: FloorKind[];
  /** 1 where movement is blocked, index j * w + i. */
  solid: number[];
  /** Height in art pixels of free-standing wall blocks (crypt), 0 for none. */
  wallH: number[];
  backWalls: BackWall[];
  props: Prop[];
  zones: Zone[];
  rooms: RoomInfo[];
  spawn: { x: number; y: number };
  /** Spawn points by arrival source, e.g. "from:tavern". */
  arrivals: Record<string, { x: number; y: number }>;
  slabDepth: number;
}

/* ---------- Repository data used by the crypt generator ---------- */

export interface RepoFile {
  path: string;
  bytes: number;
  /** Epoch ms of the last commit touching the file. */
  lastModified: number;
}
