import type { AreaRef } from "./types.ts";

/**
 * Access rules. The only place that decides who may enter an Area (architecture rule 5).
 * Pure: every fact is passed in, derived from GitHub (or the Demo Realm's fixed facts).
 */

export type FoyerSetting = "open" | "knock" | "hidden";

export interface AccessFacts {
  isGuest: boolean;
  /** The Realm this player is in, and whether it is the Demo Realm. */
  realmIsDemo: boolean;
  /** Org membership (or owner of a personal Realm, or any guest of the Demo Realm). */
  realmMember: boolean;
  guildsOf: ReadonlySet<string>;
  readableRepos: ReadonlySet<string>;
  foyer: Readonly<Record<string, FoyerSetting>>;
  admittedByKnock: ReadonlySet<string>;
}

/** An Area as access sees it. A Hall reference with `foyer: true` is a visit to its Foyer only. */
export type AccessTarget = AreaRef & { foyer?: boolean };

export function canEnter(f: AccessFacts, area: AccessTarget): boolean {
  // Guests only ever see the Demo Realm.
  if (f.isGuest && !f.realmIsDemo) return false;
  if (!f.realmMember) return false;
  switch (area.kind) {
    case "tavern":
      return true;
    case "crypt":
      // Only GitHub read access opens a Crypt. Alliances, knocks, and Foyers never do.
      return f.readableRepos.has(area.id);
    case "forest":
      return f.guildsOf.has(area.id);
    case "hall": {
      if (f.guildsOf.has(area.id)) return true;
      if (!area.foyer) return false;
      const setting = f.foyer[area.id] ?? "hidden";
      return setting === "open" || (setting === "knock" && f.admittedByKnock.has(area.id));
    }
  }
}

/**
 * Whether a viewer may see a Guild's leaderboard (Requirement 29.5): its members, and
 * visitors standing in its Foyer only while the Foyer_Setting is `open`.
 */
export function canSeeLeaderboard(f: AccessFacts, guildId: string, inFoyer: boolean): boolean {
  if (f.isGuest && !f.realmIsDemo) return false;
  if (!f.realmMember) return false;
  if (f.guildsOf.has(guildId)) return true;
  return inFoyer && (f.foyer[guildId] ?? "hidden") === "open";
}

/** Whether a Guild appears in the Waystone Directory for this viewer. */
export function canSeeGuild(f: AccessFacts, guildId: string): boolean {
  if (f.guildsOf.has(guildId)) return true;
  return f.realmMember && (f.foyer[guildId] ?? "hidden") !== "hidden";
}
