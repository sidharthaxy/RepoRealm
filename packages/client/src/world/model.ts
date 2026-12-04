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
  /** In a Hall: what waits inside each readable Crypt ("1 Horseman · main is red"). */
  portalHaunts?: Record<string, string>;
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

/** What waits inside each Crypt a Hall's Portals lead to, as its signpost says it (Requirement 55.2). */
export function portalHaunts(c: { horsemen: { repo: string }[]; mummies: { repo: string }[]; bansheeIn?: string[] }): Record<string, string> {
  const words = new Map<string, string[]>();
  const say = (repo: string, text: string) => words.set(repo, [...(words.get(repo) ?? []), text]);
  const count = (xs: { repo: string }[], one: string, many: string) => {
    const n = new Map<string, number>();
    for (const x of xs) n.set(x.repo, (n.get(x.repo) ?? 0) + 1);
    for (const [repo, k] of n) say(repo, k === 1 ? `1 ${one}` : `${k} ${many}`);
  };
  for (const repo of c.bansheeIn ?? []) say(repo, "main is red");
  count(c.horsemen, "Horseman", "Horsemen");
  count(c.mummies, "Mummy", "Mummies");
  return Object.fromEntries([...words].map(([repo, w]) => [repo, w.join(" · ")]));
}
