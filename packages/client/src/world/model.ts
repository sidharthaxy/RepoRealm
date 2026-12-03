import type { AreaLayout, Entity, FxEvent, KeeperInfo, PortalHealth } from "@reporealm/shared";

export type {
  Bubble,
  CharacterEntity,
  ChestEntity,
  CreatureEntity,
  Entity,
  FamiliarAction,
  FamiliarEntity,
  FxEvent,
  FxKind,
  GhostEntity,
  GremlinEntity,
  HauntEntity,
  LichEntity,
  SpikeEntity,
} from "@reporealm/shared";

/** The world state the renderer draws. The renderer never changes it. */
export interface WorldState {
  layout: AreaLayout;
  entities: Map<string, Entity>;
  selfId: string;
  /** Client clock (seconds since the world view started). */
  time: number;
  fx: FxEvent[];
  /** Room health per Crypt Room id (0 clean … 1 haunted), animated. */
  haunt: Map<string, number>;
  vaultOpen: boolean;
  /** Target highlighted by Roll the Dice or selection. */
  highlight?: string;
  /** Keepers of the Crypts shown here, by place (Requirement 50.3). */
  keepers: Record<string, KeeperInfo>;
  /** Portal glow by Crypt (Requirement 45.2). */
  portals: Record<string, PortalHealth>;
  /** Main is red in this Crypt: green fog (Requirement 43.3). */
  redMain?: boolean;
  /** The Will_o_Wisp leading to a claim or an accepted Join_Card (Requirement 44.1). */
  wisp?: { x: number; y: number };
  /** Whether the local player is a visitor (Foyer only). */
  visitor: boolean;
  epoch: number;
  /** Time of day for this viewer, 0–24. Windows and the outdoors follow it. */
  hour: number;
  /** Where the camera looks when the state has no self character (a History_Replay). */
  focus?: { x: number; y: number };
  /** A History_Replay: drawn in the sepia "memory" style (Requirement 34.4). */
  memory?: boolean;
  /** Proximity voice: who this browser hears speaking right now (local level detection only, never sent). */
  speaking?: ReadonlySet<string>;
  /**
   * Where a mouse walk ends: `exact` when it is the spot clicked, not a nearest stand-in.
   * `at` is when it appeared; `doneAt`, when the walk ended (the marker then fades).
   */
  walkMarker?: { x: number; y: number; exact: boolean; at: number; doneAt?: number };
}
