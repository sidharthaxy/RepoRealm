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

/* ---------------- Company, projects, and teams (Requirements 51–53) ---------------- */

/** A Guild as the role rules see it. Only Guilds made in RepoRealm are managed here; a GitHub team is managed on GitHub. */
export interface CompanyGuild {
  id: string;
  source: "github" | "realm";
  projectId: string | null;
}

/** One Player's roles in a Realm. Guild and Project ids. */
export interface CompanyRoles {
  /** A Realm admin: an organization owner, or made one by another admin. */
  admin: boolean;
  /** An organization owner: an admin whom only GitHub can demote or remove. */
  owner?: boolean;
  managerOf: ReadonlySet<string>;
  leadOf: ReadonlySet<string>;
  memberOf: ReadonlySet<string>;
}

/**
 * The two keys (Requirement 53.1): of the repositories GitHub lets a Player read, those they
 * may enter in RepoRealm. A repository in a Project is only for that Project's people and
 * Realm admins. The result is always a subset of what GitHub allows (Property 22).
 */
export function readableIn(githubReadable: Iterable<string>, projectOf: (repo: string) => string | null | undefined, inProjects: ReadonlySet<string>, admin: boolean): string[] {
  return [...githubReadable].filter((r) => {
    const project = projectOf(r);
    return !project || admin || inProjects.has(project);
  });
}

/**
 * Company mode (Requirement 60): the company's GitHub App reads the code, so no one's own GitHub
 * access is asked and the Project alone decides. A repository is for the people of its Project
 * and for admins; one in no Project is for nobody until an admin or manager places it. Never more
 * than the Realm's repositories (Property 23).
 */
export function readableInCompany(repos: Iterable<string>, projectOf: (repo: string) => string | null | undefined, inProjects: ReadonlySet<string>, admin: boolean): string[] {
  return [...repos].filter((r) => {
    const project = projectOf(r);
    return !!project && (admin || inProjects.has(project));
  });
}

/** The Projects someone belongs to: those they manage, and those of their Guilds. */
export function projectsOf(r: Pick<CompanyRoles, "managerOf" | "memberOf">, guilds: readonly CompanyGuild[]): Set<string> {
  const out = new Set(r.managerOf);
  for (const g of guilds) if (g.projectId && r.memberOf.has(g.id)) out.add(g.projectId);
  return out;
}

/** Realm admin 3, Project_Manager of the Guild's Project 2, its Guildmaster 1, anyone else 0. */
export function rankIn(r: CompanyRoles, g: CompanyGuild): 0 | 1 | 2 | 3 {
  return r.admin ? 3 : g.projectId && r.managerOf.has(g.projectId) ? 2 : r.leadOf.has(g.id) ? 1 : 0;
}

/** Create, rename, and archive Projects; see the whole company. */
export const canManageCompany = (r: CompanyRoles): boolean => r.admin;

/** Guilds and repositories of a Project. */
export const canManageProject = (r: CompanyRoles, projectId: string): boolean => r.admin || r.managerOf.has(projectId);

/** Rename and archive a Guild made in RepoRealm, and choose its Guildmasters. */
export const canManageGuild = (r: CompanyRoles, g: CompanyGuild): boolean => g.source === "realm" && rankIn(r, g) >= 2;

/** Invite people to a Guild made in RepoRealm, and remove them. */
export const canManageMembers = (r: CompanyRoles, g: CompanyGuild): boolean => g.source === "realm" && rankIn(r, g) >= 1;

/** Take someone out of a Guild: yourself (leaving), or someone of a lower rank (an admin: anyone). */
export function canRemoveFromGuild(by: CompanyRoles, target: CompanyRoles, g: CompanyGuild, self: boolean): boolean {
  if (g.source !== "realm") return false;
  return self || (canManageMembers(by, g) && (by.admin || rankIn(by, g) > rankIn(target, g)));
}

/** Make a Guild member its Guildmaster, or not any more. Never yourself, never someone of a higher rank. */
export function canSetLead(by: CompanyRoles, target: CompanyRoles, g: CompanyGuild, self: boolean): boolean {
  return !self && canManageGuild(by, g) && target.memberOf.has(g.id) && (by.admin || rankIn(target, g) < 2);
}

/**
 * Add or remove an allowed sign-in (Requirement 57): a whole domain, or an email for the Realm
 * alone, only as an admin; an email for a Guild made in a Project as that Project's manager.
 * Letting someone sign in never opens a repository: GitHub still decides that (Property 22).
 */
export function canAllowSignIn(by: CompanyRoles, entry: { domain: boolean; guild: CompanyGuild | null }): boolean {
  if (by.admin) return true;
  const g = entry.guild;
  return !entry.domain && !!g && g.source === "realm" && !!g.projectId && by.managerOf.has(g.projectId);
}

/** Choose a Project's managers. */
export const canSetManager = (by: CompanyRoles, self: boolean): boolean => by.admin && !self;

/** Make a member a Realm admin, or not any more. An organization owner stops being one only on GitHub. */
export const canSetAdmin = (by: CompanyRoles, target: CompanyRoles, self: boolean): boolean => by.admin && !self && !target.owner;

/** Remove someone from the Realm. An organization owner is removed on GitHub. */
export const canRemoveFromRealm = (by: CompanyRoles, target: CompanyRoles, self: boolean): boolean => by.admin && !self && !target.owner;

/**
 * Company mode (Requirement 60.2): an admin or the Project's manager places any repository the
 * company's App can read; moving one out of another Project needs a say there too.
 */
export function canPlaceRepo(by: CompanyRoles, projectId: string, currentProject: string | null): boolean {
  return canManageProject(by, projectId) && (!currentProject || canManageProject(by, currentProject));
}

/**
 * Put a repository in a Project (Requirement 51.3): its manager, or an admin, whose own GitHub
 * permission on it is maintain or admin. Moving one out of another Project needs a say there too.
 */
export function canAddRepo(by: CompanyRoles, projectId: string, githubLevel: string, currentProject: string | null): boolean {
  return canManageProject(by, projectId) && (githubLevel === "admin" || githubLevel === "maintain") && (!currentProject || canManageProject(by, currentProject));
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
