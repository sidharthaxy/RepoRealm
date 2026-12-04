import type { ClassName, Facing } from "./types.ts";

/**
 * World entities, shared by the Server (authority), the offline demo, and the Client
 * (mirror). Times (`until`, `at`) are in simulation seconds of the host that made them;
 * the Client converts them with the clock offset it learns from each message.
 */

export type Pose = "idle" | "walk" | "sit" | "cast" | "cheer" | "wave";
export type HairStyle = "spiky" | "long" | "bob" | "bun" | "pony" | "bald" | "curly" | "swept";
export type BubbleKind = "dots" | "alert" | "question" | "heart" | "note" | "scroll" | "sword";
export type FamiliarPose = "idle" | "ask" | "study" | "cast" | "attack";
export type CreatureSize = "S" | "M" | "L";
export type View = "front" | "back";

/** How a character looks. The Client turns this into pixels with the Sprite Forge. */
export interface Appearance {
  /** Named looks for special characters; otherwise built from the Class and seed. */
  preset?: "hero" | "barkeep" | "hazel" | "morwen";
  cls: ClassName;
  /** Seed for hair and skin when not given explicitly. */
  seed: string;
  hair?: string;
  hairStyle?: HairStyle;
  skin?: number;
}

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
  appearance: Appearance;
  guild: string;
  view: View;
  flip: boolean;
  pose: Pose;
  bubble?: Bubble;
  /** Seated at a Table: the seat's facing. */
  seat?: { zone: string; facing: Facing };
  /** Pose a stationary resident holds when idle (a witch casting over her cauldron). */
  idlePose?: Pose;
  /** In a Sealed_Chamber: focus mode, no social prompts (Requirement 12.7). */
  sealed?: boolean;
  /** A Loot_Buff (Requirement 30.2): golden aura, Spike_Traps don't hurt, until `buffUntil` (host seconds). */
  buff?: "loot";
  buffUntil?: number;
  /**
   * In a calendar event until then (Requirement 36.5, opt-in). Unlike the other times here this
   * is wall-clock epoch ms, so the Client compares it with its own clock and never converts it.
   */
  busy?: number;
  /** Sharing a Terminal_Stream (Requirement 32): the stream's id, for viewers in the same Room. */
  live?: string;
  /** In proximity voice (Requirement 25): `muted` while the microphone is off. Live presence only, never stored. */
  voice?: "on" | "muted";
  /** In a private call (Requirement 65): others see a lock and hear nothing. Never who with. */
  call?: true;
  // Simulation-only fields (stripped from the wire):
  vx: number;
  vy: number;
  path?: { x: number; y: number }[];
  poseUntil?: number;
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
  /** The issue on GitHub. */
  url?: string;
}

export interface LichEntity extends Base {
  kind: "lich";
  repo: string;
  pr: number;
  title: string;
  hp: number;
  maxHp: number;
  failing: string[];
  /** The pull request on GitHub. */
  url?: string;
}

export interface SpikeEntity extends Base {
  kind: "spike";
  repo: string;
  file: string;
  errors: number;
  room: string;
}

export type FamiliarAction = "follow" | "walk" | "study" | "plan" | "ask" | "cast" | "attack" | "channel" | "success" | "fizzle" | "lost";

export interface FamiliarEntity extends Base {
  kind: "familiar";
  owner: string;
  name: string;
  action: FamiliarAction;
  pose: FamiliarPose;
  title?: string;
  room?: string;
  bubble?: Bubble;
  flip: boolean;
  path?: { x: number; y: number }[];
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
  /** A Loot_Chest left by a green commit (Requirement 30.1); each Player may open it once. */
  loot?: boolean;
}

/** A Halloween creature (Requirement 43). The Client makes these itself from `AreaCreatures`; they never go over the wire. */
export interface HauntEntity extends Base {
  kind: "horseman" | "mummy" | "banshee";
  repo: string;
  pulls: { repo: string; pr: number; title: string; url: string }[];
  flip: boolean;
}

export type Entity = CharacterEntity | GhostEntity | GremlinEntity | LichEntity | SpikeEntity | FamiliarEntity | CreatureEntity | ChestEntity | HauntEntity;

export type FxKind = "banish" | "hit" | "teleport" | "sparkle" | "vault" | "highfive" | "fizzle" | "claim";

export interface FxEvent {
  kind: FxKind;
  x: number;
  y: number;
  text?: string;
  at: number;
}

/** Fields that exist only inside the simulation and never go over the wire. */
export const SIM_ONLY_KEYS = ["vx", "vy", "path", "poseUntil", "home", "nextWander"] as const;

/** The wire form of an entity: the same object without simulation-only fields. */
export function toWire(e: Entity): Entity {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(e)) {
    if ((SIM_ONLY_KEYS as readonly string[]).includes(k) || v === undefined) continue;
    out[k] = v;
  }
  if (out.kind === "player" || out.kind === "npc") {
    out.vx = 0;
    out.vy = 0;
  }
  return out as unknown as Entity;
}
