import type { FoyerSetting } from "../access.ts";
import { DEMO_ALLIANCES, DEMO_NOW, GUILDS, PEOPLE, REPO_COLORS, REPOS, type DemoPerson } from "../demo/data.ts";
import type { WorldAlliance } from "../domain/alliance.ts";
import { hashString } from "../hash.ts";
import type { RepoFile } from "../types.ts";

/**
 * What a Realm is made of, independent of where it came from: the bundled Demo_Realm, or a
 * GitHub organization synced into the database. `RealmSim` builds every Area from this.
 */

export interface WorldGuild {
  id: string;
  name: string;
  color: string;
  emblem: number;
  foyer: FoyerSetting;
  /** A secret GitHub team: hidden from everyone outside it, whatever its Foyer_Setting. */
  secret?: boolean;
  /** Crypts of this Guild: repository names (the Area id is `crypt:<name>`). */
  repos: string[];
  motto: string;
  trophies: string[];
  slack: string;
  /** Labels that put an issue in the Haunted Forest (default `good first issue`, `help wanted`). */
  openLabels?: string[];
  /** The Guild's leaderboard is on (default); a Guildmaster can turn it off (Requirement 29.4). */
  leaderboard?: boolean;
}

export interface WorldRepo {
  name: string;
  /** `owner/name` on GitHub (the Demo_Realm uses its plain name). */
  fullName: string;
  color: string;
  files: RepoFile[];
  /** The time the file tree was read (epoch ms), for Gravestones. */
  at: number;
}

export interface WorldDef {
  realmId: string;
  name: string;
  isDemo: boolean;
  guilds: WorldGuild[];
  repos: Record<string, WorldRepo>;
  /** Colleagues who live in the world without a browser: the Demo_Realm's cast. */
  people: DemoPerson[];
  /** Active manual Alliances, each with a War_Room (Requirement 31). None when absent. */
  alliances?: WorldAlliance[];
}

/** Foyer settings by Guild as access sees them: a secret GitHub team stays hidden whatever its setting (Requirement 2.5). */
export function foyerSettings(guilds: readonly WorldGuild[]): Record<string, FoyerSetting> {
  const foyer: Record<string, FoyerSetting> = {};
  for (const g of guilds) foyer[g.id] = g.secret ? "hidden" : g.foyer;
  return foyer;
}

const PALETTE = ["#4aa0ff", "#b06bff", "#ff8a3d", "#3ddc97", "#ff5c8a", "#e8c547", "#5ce1e6", "#a3e635"];

/** A stable colour for a repository or Guild without one. */
export function colorFor(key: string): string {
  return PALETTE[hashString(key) % PALETTE.length]!;
}

export function demoWorld(): WorldDef {
  const repos: Record<string, WorldRepo> = {};
  for (const [name, files] of Object.entries(REPOS)) repos[name] = { name, fullName: name, color: REPO_COLORS[name] ?? colorFor(name), files, at: DEMO_NOW };
  return {
    realmId: "demo",
    name: "Hollowmere Inc.",
    isDemo: true,
    guilds: GUILDS.map((g) => ({ ...g, repos: [...g.repos], trophies: [...g.trophies] })),
    repos,
    people: PEOPLE,
    alliances: DEMO_ALLIANCES.map((a) => ({ ...a, guilds: [...a.guilds] })),
  };
}
