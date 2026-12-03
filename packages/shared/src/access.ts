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
  /**
   * War_Rooms this Player may enter: ids of the manual Alliances of their Guilds (see
   * `warRoomsOf`; Requirement 31.2). It opens only `warroom` Areas, never a Crypt or a Hall.
   */
  warRooms?: ReadonlySet<string>;
}

/** The manual Alliances (War_Rooms) of a Player's Guilds: those with one of them as a side. */
export function warRoomsOf(guildsOf: ReadonlySet<string>, alliances: readonly { id: string; guilds: readonly [string, string] }[]): Set<string> {
  return new Set(alliances.filter((a) => guildsOf.has(a.guilds[0]) || guildsOf.has(a.guilds[1])).map((a) => a.id));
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
    case "warroom":
      // Members of the Alliance's two Guilds (GitHub teams) only.
      return f.warRooms?.has(area.id) ?? false;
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

/**
 * Whether someone may change a Crypt's Keeper (Requirement 50.2): a Guildmaster of a Guild that
 * can read the repository, or a Realm admin, and only for a Crypt they can enter themselves.
 * Being a Keeper grants nothing: no rule here ever looks at who it is (Property 21).
 */
export function canSetKeeper(f: AccessFacts, who: { guildmasterOf: readonly string[]; realmAdmin: boolean }, repo: string, guildsOfRepo: readonly string[]): boolean {
  if (!canEnter(f, { kind: "crypt", id: repo })) return false;
  return who.realmAdmin || guildsOfRepo.some((g) => f.guildsOf.has(g) && who.guildmasterOf.includes(g));
}

/** Whether someone may post to a Guild's notice board (Requirement 46.3): its members only. Visiting a Foyer is not enough. */
export function canPostNotice(f: AccessFacts, guildId: string): boolean {
  if (f.isGuest || !f.realmMember) return false;
  return f.guildsOf.has(guildId);
}

/** A RepoRealm calendar event as access sees it (Requirement 36.3). */
export interface CalendarAccessTarget {
  scope: "me" | "guild";
  /** The Guild of a Guild event. */
  guildId?: string | null;
  /** The Player who created it. */
  ownerId: string;
}

/**
 * Whether a viewer sees a RepoRealm calendar event: a personal one only its owner, a Guild's
 * only that Guild's members (GitHub team membership; Alliances and Foyers never count). Guests
 * and the Demo_Realm keep their calendars in the browser, so they see none on the Server.
 */
export function canSeeCalendarEvent(f: AccessFacts, viewerId: string, e: CalendarAccessTarget): boolean {
  if (f.isGuest || f.realmIsDemo || !f.realmMember) return false;
  if (e.scope === "me") return e.ownerId === viewerId;
  return !!e.guildId && f.guildsOf.has(e.guildId);
}

/** Whether a viewer may add an event: a personal one always, a Guild's only as its member. */
export function canAddCalendarEvent(f: AccessFacts, e: { scope: "me" | "guild"; guildId?: string | null }): boolean {
  if (f.isGuest || f.realmIsDemo || !f.realmMember) return false;
  return e.scope === "me" || (!!e.guildId && f.guildsOf.has(e.guildId));
}

/**
 * Whether a viewer may change or delete a calendar event: one they can see, as its creator or
 * as a Guildmaster of its Guild (`guildmasterOf`: the Guilds whose GitHub team they maintain).
 */
export function canEditCalendarEvent(f: AccessFacts, viewerId: string, guildmasterOf: ReadonlySet<string>, e: CalendarAccessTarget): boolean {
  if (!canSeeCalendarEvent(f, viewerId, e)) return false;
  return e.ownerId === viewerId || (e.scope === "guild" && !!e.guildId && guildmasterOf.has(e.guildId));
}

/**
 * Whether every member of the Realm may see a Guild, so it can be named on shared world
 * state (entities aren't per viewer): exactly when a member of no Guild could see it.
 */
export function guildIsPublic(foyer: Readonly<Record<string, FoyerSetting>>, guildId: string): boolean {
  return canSeeGuild({ isGuest: false, realmIsDemo: false, realmMember: true, guildsOf: new Set(), readableRepos: new Set(), foyer, admittedByKnock: new Set() }, guildId);
}
