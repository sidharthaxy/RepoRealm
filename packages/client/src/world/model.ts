import type { AreaLayout, ClassName, Facing } from "@reporealm/shared";
import type { Look, Pose } from "../forge/characters.ts";
import type { BubbleKind } from "../forge/fx.ts";
import type { CreatureSize, FamiliarPose } from "../forge/monsters.ts";

export interface Bubble {
  kind: BubbleKind;
  until: number;
}

interface Base {
  id: string;
  x: number;
  y: number;
}

export interface CharacterEntity extends Base {
  kind: "player" | "npc";
  name: string;
  cls: ClassName;
  look: Look;
  guild: string;
  view: "front" | "back";
  flip: boolean;
  pose: Pose;
  vx: number;
  vy: number;
  bubble?: Bubble;
  /** Seated at a Table: the seat's facing. */
  seat?: { zone: string; facing: Facing };
  path?: { x: number; y: number }[];
  /** Pose held until this time (emotes). */
  poseUntil?: number;
  /** Pose a stationary resident holds when idle (a witch casting over her cauldron). */
  idlePose?: Pose;
  /** Wander home and radius for idle NPCs. */
  home?: { x: number; y: number; r: number };
  nextWander?: number;
}

export interface GhostEntity extends Base {
  kind: "ghost";
  repo: string;
  testId: string;
  testFile: string;
  message: string;
  room: string;
  claimant?: string;
}

export interface GremlinEntity extends Base {
  kind: "gremlin";
  repo: string;
  number: number;
  title: string;
  labels: string[];
  room: string;
  claimant?: string;
  flip: boolean;
}

export interface LichEntity extends Base {
  kind: "lich";
  repo: string;
  pr: number;
  title: string;
  hp: number;
  maxHp: number;
  failing: string[];
}

export interface SpikeEntity extends Base {
  kind: "spike";
  repo: string;
  file: string;
  errors: number;
  room: string;
}

export type FamiliarAction = "follow" | "walk" | "study" | "plan" | "ask" | "cast" | "attack" | "success" | "fizzle";

export interface FamiliarEntity extends Base {
  kind: "familiar";
  owner: string;
  name: string;
  action: FamiliarAction;
  pose: FamiliarPose;
  title?: string;
  room?: string;
  path?: { x: number; y: number }[];
  bubble?: Bubble;
  flip: boolean;
}

export interface CreatureEntity extends Base {
  kind: "creature";
  size: CreatureSize;
  itemKey: string;
  title: string;
  repo: string;
  source: "issue" | "ghost";
  ref: string;
  flip: boolean;
  home: { x: number; y: number };
  claimant?: string;
}

export interface ChestEntity extends Base {
  kind: "chest";
  opened: boolean;
}

export type Entity = CharacterEntity | GhostEntity | GremlinEntity | LichEntity | SpikeEntity | FamiliarEntity | CreatureEntity | ChestEntity;

export type FxKind = "banish" | "hit" | "teleport" | "sparkle" | "vault" | "highfive" | "fizzle" | "claim";

export interface FxEvent {
  kind: FxKind;
  x: number;
  y: number;
  text?: string;
  at: number;
}

/** The world state the renderer draws. The renderer never changes it. */
export interface WorldState {
  layout: AreaLayout;
  entities: Map<string, Entity>;
  selfId: string;
  time: number;
  fx: FxEvent[];
  /** Room health per Crypt Room id (0 clean … 1 haunted), animated. */
  haunt: Map<string, number>;
  vaultOpen: boolean;
  /** Target highlighted by Roll the Dice or selection. */
  highlight?: string;
  /** Whether the local player is a visitor (Foyer only). */
  visitor: boolean;
  epoch: number;
  /** Time of day for this viewer, 0–24. Windows and the outdoors follow it. */
  hour: number;
}
