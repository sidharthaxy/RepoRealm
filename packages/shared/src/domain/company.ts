import { canAddRepo, canAllowSignIn, canPlaceRepo, canManageCompany, canManageGuild, canManageMembers, canManageProject, canRemoveFromGuild, canRemoveFromRealm, canSetAdmin, canSetLead, canSetManager, type CompanyGuild, type CompanyRoles } from "../access.ts";

/**
 * The company behind a Realm (Requirements 51–53): Projects with their managers, the Guilds made
 * in them, who belongs where, which repositories a Project has, and open invites (Ravens).
 * Pure: `applyCompany` decides and returns the next state, the Server persists it, and the
 * Demo_Realm keeps it in memory. Nothing here opens a repository: `readableIn` only narrows
 * what GitHub allows (Property 22). Holds decisions only, never activity.
 */

export interface CompanyPerson {
  id: string;
  name: string;
  login: string;
  admin: boolean;
  /** An organization owner: demoted or removed only on GitHub. */
  owner: boolean;
}

export interface CompanyProject {
  id: string;
  name: string;
  archived: boolean;
  /** Player ids. */
  managers: string[];
}

export interface CompanyTeam {
  /** The Guild's id (slug). */
  id: string;
  name: string;
  source: "github" | "realm";
  projectId: string | null;
  archived: boolean;
  /** A secret GitHub team: shown to its members only. */
  secret?: boolean;
  members: { id: string; lead: boolean }[];
}

export type InviteStatus = "open" | "waiting" | "accepted" | "refused" | "revoked";

export interface CompanyInvite {
  id: string;
  guildId: string;
  /** The only GitHub login that may use it (lowercase). */
  login: string | null;
  createdById: string;
  expiresAt: number;
  status: InviteStatus;
  /** Who opened it, while it waits for a confirmation or after. */
  usedById: string | null;
  usedByName?: string;
}

/** Someone who may sign in with Google (Requirement 57): one address, or a whole domain. */
export interface CompanyAllow {
  id: string;
  /** "someone@company.com", or "@company.com" for a whole domain (lowercase). */
  pattern: string;
  /** The Guild they land in, or null for the Realm alone. */
  guildId: string | null;
  addedById: string;
  at: number;
  /** Players let in through it, each once (Requirement 57.4). */
  usedBy: string[];
}

export interface CompanyState {
  /**
   * "company" (Requirement 60): Projects decide who enters a Crypt and managers place any repository
   * the company's App reads. "github" (or unset): GitHub decides, as before.
   */
  mode?: "company" | "github";
  people: Record<string, CompanyPerson>;
  projects: Record<string, CompanyProject>;
  teams: Record<string, CompanyTeam>;
  /** Every repository of the Realm and its Project. */
  repos: Record<string, { name: string; projectId: string | null }>;
  invites: Record<string, CompanyInvite>;
  /** Who may sign in with Google. */
  allowed: Record<string, CompanyAllow>;
  /** The latest role changes, newest first. */
  log: { by: string; text: string; projectId: string | null; at: number }[];
}

export const EMPTY_COMPANY: CompanyState = { people: {}, projects: {}, teams: {}, repos: {}, invites: {}, allowed: {}, log: [] };

export type CompanyChange =
  | { t: "project:create"; name: string }
  | { t: "project:edit"; projectId: string; name?: string; archived?: boolean }
  | { t: "project:manager"; projectId: string; playerId: string; on: boolean }
  | { t: "team:create"; projectId: string; name: string }
  | { t: "team:edit"; guildId: string; name?: string; archived?: boolean }
  | { t: "team:add"; guildId: string; playerId: string }
  | { t: "team:remove"; guildId: string; playerId: string }
  | { t: "team:lead"; guildId: string; playerId: string; on: boolean }
  | { t: "repo:set"; repo: string; projectId: string | null }
  | { t: "admin:set"; playerId: string; on: boolean }
  | { t: "member:remove"; playerId: string }
  | { t: "invite:create"; guildId: string; login?: string }
  | { t: "invite:revoke"; inviteId: string }
  | { t: "invite:answer"; inviteId: string; accept: boolean }
  | { t: "allow:add"; pattern: string; guildId?: string | null }
  | { t: "allow:remove"; allowId: string };

/** What a change needs from outside: the time, a fresh id, and GitHub's answer for `repo:set`. */
export interface CompanyContext {
  now: number;
  /** A fresh unique id for a new Project or invite. */
  newId: string;
  /** The actor's GitHub permission on the repository of a `repo:set`. */
  githubLevel?: string;
}

export type CompanyResult = { ok: true; state: CompanyState } | { ok: false; why: string };

export const COMPANY_LIMITS = { projects: 50, teams: 100, openInvites: 50, allowed: 300, log: 50, inviteTtlMs: 7 * 24 * 3_600_000 } as const;

/** Domains anyone can get an address at: never allowed whole (Requirement 57.1). */
export const PUBLIC_MAIL_DOMAINS: ReadonlySet<string> = new Set(["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "yahoo.com", "ymail.com", "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com", "pm.me", "gmx.com", "gmx.net", "mail.com", "zoho.com", "yandex.com", "yandex.ru", "qq.com", "163.com", "rediffmail.com", "hey.com", "fastmail.com", "tutanota.com", "duck.com"]);

/** An allowed sign-in as typed: "someone@company.com" or "@company.com", lowercased, or null. */
export function cleanSignIn(raw: string): { pattern: string; domain: boolean } | null {
  const s = raw.trim().toLowerCase();
  if (s.length > 254) return null;
  const domain = /^@?((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63})$/.exec(s);
  if (domain && s.startsWith("@")) return { pattern: `@${domain[1]}`, domain: true };
  const email = /^([a-z0-9!#$%&'*+/=?^_`{|}~.-]{1,64})@((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63})$/.exec(s);
  if (!email || email[1]!.startsWith(".") || email[1]!.endsWith(".") || email[1]!.includes("..")) return null;
  return { pattern: `${email[1]}@${email[2]}`, domain: false };
}

/** Entries that match a verified email: the address itself, or its domain. */
export function signInMatches(s: CompanyState, email: string): CompanyAllow[] {
  const e = email.trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at < 1) return [];
  const domain = e.slice(at);
  return Object.values(s.allowed).filter((a) => a.pattern === e || a.pattern === domain);
}

const NOT_ALLOWED = "You can't change that.";
const no = (why: string = NOT_ALLOWED): CompanyResult => ({ ok: false, why });

/** Someone's roles, from the state. Nobody has any in an archived Project or Guild. */
export function companyRoles(s: CompanyState, playerId: string): CompanyRoles {
  const me = s.people[playerId];
  if (!me) return { admin: false, managerOf: new Set(), leadOf: new Set(), memberOf: new Set() };
  const teams = Object.values(s.teams).filter((t) => !t.archived);
  return {
    admin: me.admin,
    owner: me.owner,
    managerOf: new Set(Object.values(s.projects).filter((p) => !p.archived && p.managers.includes(playerId)).map((p) => p.id)),
    leadOf: new Set(teams.filter((t) => t.members.some((m) => m.id === playerId && m.lead)).map((t) => t.id)),
    memberOf: new Set(teams.filter((t) => t.members.some((m) => m.id === playerId)).map((t) => t.id)),
  };
}

const asGuild = (t: CompanyTeam): CompanyGuild => ({ id: t.id, source: t.source, projectId: t.projectId });

/** One line, 2 to 40 characters, or null. */
export function cleanName(raw: string): string | null {
  const s = raw.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ").replace(/\s+/g, " ").trim();
  return s.length >= 2 && s.length <= 40 ? s : null;
}

/** A new Guild's id: the name as a slug, numbered when taken (archived Guilds keep theirs). */
export function teamSlug(name: string, taken: (slug: string) => boolean): string {
  const base = name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "guild";
  let s = base;
  for (let k = 2; taken(s); k++) s = `${base}-${k}`;
  return s;
}

const without = <T>(r: Record<string, T>, id: string): Record<string, T> => {
  const { [id]: _gone, ...rest } = r;
  void _gone;
  return rest;
};

/** Take someone out of Guilds and Projects (`where`); their waiting and open invites there end too. */
function strip(s: CompanyState, playerId: string, teams: (t: CompanyTeam) => boolean, projects: (p: CompanyProject) => boolean): CompanyState {
  return {
    ...s,
    teams: Object.fromEntries(Object.entries(s.teams).map(([id, t]) => [id, teams(t) ? { ...t, members: t.members.filter((m) => m.id !== playerId) } : t])),
    projects: Object.fromEntries(Object.entries(s.projects).map(([id, p]) => [id, projects(p) ? { ...p, managers: p.managers.filter((m) => m !== playerId) } : p])),
  };
}

/** Invites that lost their footing (their maker can't invite there any more, or the Guild is archived) are revoked. */
function pruneInvites(s: CompanyState): CompanyState {
  const stale = Object.values(s.invites).filter((i) => (i.status === "open" || i.status === "waiting") && (!s.teams[i.guildId] || s.teams[i.guildId]!.archived || !canManageMembers(companyRoles(s, i.createdById), asGuild(s.teams[i.guildId]!))));
  if (!stale.length) return s;
  return { ...s, invites: { ...s.invites, ...Object.fromEntries(stale.map((i) => [i.id, { ...i, status: "revoked" as const }])) } };
}

/** Whether an invite may still be used or confirmed. */
export const inviteLive = (i: CompanyInvite, now: number): boolean => (i.status === "open" || i.status === "waiting") && now < i.expiresAt;

/** Apply one change by one Player, or say why not. A refusal never says whether a hidden thing exists. */
export function applyCompany(s: CompanyState, byId: string, c: CompanyChange, ctx: CompanyContext): CompanyResult {
  const me = s.people[byId];
  if (!me) return no();
  const by = companyRoles(s, byId);
  const nameOf = (id: string) => s.people[id]?.name ?? "someone";
  const done = (next: CompanyState, text: string, projectId: string | null): CompanyResult => ({ ok: true, state: pruneInvites({ ...next, log: [{ by: me.name, text, projectId, at: ctx.now }, ...s.log].slice(0, COMPANY_LIMITS.log) }) });
  const project = (id: string) => (Object.hasOwn(s.projects, id) ? s.projects[id]! : undefined);
  const team = (id: string) => (Object.hasOwn(s.teams, id) ? s.teams[id]! : undefined);
  const person = (id: string) => (Object.hasOwn(s.people, id) ? s.people[id]! : undefined);
  const sameName = (xs: { id: string; name: string }[], name: string, id?: string) => xs.some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase());

  switch (c.t) {
    case "project:create": {
      if (!canManageCompany(by)) return no();
      const name = cleanName(c.name);
      if (!name) return no("A name needs 2 to 40 characters.");
      if (sameName(Object.values(s.projects), name)) return no("There is already a project with that name.");
      if (Object.values(s.projects).length >= COMPANY_LIMITS.projects) return no("That's as many projects as a Realm can have.");
      return done({ ...s, projects: { ...s.projects, [ctx.newId]: { id: ctx.newId, name, archived: false, managers: [] } } }, `created the project ${name}`, ctx.newId);
    }
    case "project:edit": {
      const p = project(c.projectId);
      if (!p || !canManageCompany(by)) return no();
      const name = c.name === undefined ? p.name : cleanName(c.name);
      if (!name) return no("A name needs 2 to 40 characters.");
      if (sameName(Object.values(s.projects), name, p.id)) return no("There is already a project with that name.");
      const archived = c.archived ?? p.archived;
      let next: CompanyState = { ...s, projects: { ...s.projects, [p.id]: { ...p, name, archived } } };
      if (archived && !p.archived) {
        // Its Guilds leave the world, and its repositories are nobody's in particular again.
        next = {
          ...next,
          teams: Object.fromEntries(Object.entries(next.teams).map(([id, t]) => [id, t.projectId === p.id ? { ...t, archived: true, members: [] } : t])),
          repos: Object.fromEntries(Object.entries(next.repos).map(([id, r]) => [id, r.projectId === p.id ? { ...r, projectId: null } : r])),
        };
      }
      return done(next, archived !== p.archived ? `${archived ? "archived" : "reopened"} the project ${name}` : `renamed the project ${p.name} to ${name}`, p.id);
    }
    case "project:manager": {
      const p = project(c.projectId);
      const who = person(c.playerId);
      if (!p || p.archived || !who || !canSetManager(by, c.playerId === byId)) return no(c.playerId === byId && by.admin ? "You can't change your own role." : NOT_ALLOWED);
      const managers = p.managers.filter((m) => m !== who.id);
      return done({ ...s, projects: { ...s.projects, [p.id]: { ...p, managers: c.on ? [...managers, who.id] : managers } } }, `${c.on ? "made" : "took back"} ${who.name} ${c.on ? "a" : "as"} manager of ${p.name}`, p.id);
    }
    case "team:create": {
      const p = project(c.projectId);
      if (!p || p.archived || !canManageProject(by, p.id)) return no();
      const name = cleanName(c.name);
      if (!name) return no("A name needs 2 to 40 characters.");
      if (sameName(Object.values(s.teams).filter((t) => !t.archived), name)) return no("There is already a Guild with that name.");
      if (Object.values(s.teams).filter((t) => t.source === "realm" && !t.archived).length >= COMPANY_LIMITS.teams) return no("That's as many Guilds as a Realm can have.");
      const id = teamSlug(name, (x) => Object.hasOwn(s.teams, x));
      return done({ ...s, teams: { ...s.teams, [id]: { id, name, source: "realm", projectId: p.id, archived: false, members: [] } } }, `founded the Guild ${name} in ${p.name}`, p.id);
    }
    case "team:edit": {
      const t = team(c.guildId);
      if (!t || !canManageGuild(by, asGuild(t))) return no();
      const name = c.name === undefined ? t.name : cleanName(c.name);
      if (!name) return no("A name needs 2 to 40 characters.");
      const archived = c.archived ?? t.archived;
      if (!archived && sameName(Object.values(s.teams).filter((x) => !x.archived), name, t.id)) return no("There is already a Guild with that name.");
      if (t.archived && !archived && (!t.projectId || s.projects[t.projectId]?.archived !== false)) return no("Reopen its project first.");
      return done({ ...s, teams: { ...s.teams, [t.id]: { ...t, name, archived, members: archived ? [] : t.members } } }, archived !== t.archived ? `${archived ? "archived" : "reopened"} the Guild ${name}` : `renamed the Guild ${t.name} to ${name}`, t.projectId);
    }
    case "team:add": {
      const t = team(c.guildId);
      const who = person(c.playerId);
      if (!t || t.archived || !who || !canManageMembers(by, asGuild(t))) return no();
      if (t.members.some((m) => m.id === who.id)) return no(`${who.name} is already in ${t.name}.`);
      return done({ ...s, teams: { ...s.teams, [t.id]: { ...t, members: [...t.members, { id: who.id, lead: false }] } } }, `added ${who.name} to ${t.name}`, t.projectId);
    }
    case "team:remove": {
      const t = team(c.guildId);
      const who = t?.members.find((m) => m.id === c.playerId);
      if (!t || !who || !canRemoveFromGuild(by, companyRoles(s, c.playerId), asGuild(t), c.playerId === byId)) return no();
      const self = c.playerId === byId;
      return done(strip(s, c.playerId, (x) => x.id === t.id, () => false), self ? `left ${t.name}` : `removed ${nameOf(c.playerId)} from ${t.name}`, t.projectId);
    }
    case "team:lead": {
      const t = team(c.guildId);
      if (!t || t.archived || !canSetLead(by, companyRoles(s, c.playerId), asGuild(t), c.playerId === byId)) return no(c.playerId === byId ? "You can't change your own role." : NOT_ALLOWED);
      return done({ ...s, teams: { ...s.teams, [t.id]: { ...t, members: t.members.map((m) => (m.id === c.playerId ? { ...m, lead: c.on } : m)) } } }, `${c.on ? "made" : "took back"} ${nameOf(c.playerId)} ${c.on ? "a" : "as"} Guildmaster of ${t.name}`, t.projectId);
    }
    case "repo:set": {
      const r = Object.hasOwn(s.repos, c.repo) ? s.repos[c.repo]! : undefined;
      if (!r) return no();
      if (c.projectId === null) {
        if (!r.projectId || !canManageProject(by, r.projectId)) return no();
        return done({ ...s, repos: { ...s.repos, [r.name]: { ...r, projectId: null } } }, `took a repository out of ${s.projects[r.projectId]?.name ?? "its project"}`, r.projectId);
      }
      const p = project(c.projectId);
      if (!p || p.archived) return no();
      if (s.mode === "company" ? !canPlaceRepo(by, p.id, r.projectId) : !canAddRepo(by, p.id, ctx.githubLevel ?? "none", r.projectId)) return no(s.mode === "company" ? NOT_ALLOWED : "You need to manage the project, and have maintain or admin access to that repository on GitHub.");
      return done({ ...s, repos: { ...s.repos, [r.name]: { ...r, projectId: p.id } } }, `added a repository to ${p.name}`, p.id);
    }
    case "admin:set": {
      const who = person(c.playerId);
      if (!who || !canSetAdmin(by, companyRoles(s, c.playerId), c.playerId === byId)) return no(who?.owner && by.admin ? "An organization owner's role changes on GitHub." : c.playerId === byId && by.admin ? "You can't change your own role." : NOT_ALLOWED);
      return done({ ...s, people: { ...s.people, [who.id]: { ...who, admin: c.on } } }, `${c.on ? "made" : "took back"} ${who.name} ${c.on ? "a" : "as"} company admin`, null);
    }
    case "member:remove": {
      const who = person(c.playerId);
      if (!who || !canRemoveFromRealm(by, companyRoles(s, c.playerId), c.playerId === byId)) return no(who?.owner && by.admin ? "Remove an organization owner on GitHub." : NOT_ALLOWED);
      const next = strip(s, who.id, () => true, () => true);
      // An invite of theirs waiting for a confirmation would let them straight back in.
      const invites = Object.fromEntries(Object.entries(next.invites).map(([id, i]) => [id, i.status === "waiting" && i.usedById === who.id ? { ...i, status: "refused" as const } : i]));
      return done({ ...next, invites, people: without(next.people, who.id) }, `removed ${who.name} from the company`, null);
    }
    case "invite:create": {
      const t = team(c.guildId);
      if (!t || t.archived || !canManageMembers(by, asGuild(t))) return no();
      const login = c.login?.trim().replace(/^@/, "").toLowerCase() || null;
      if (login && !/^[a-z0-9](?:[a-z0-9-]{0,38})$/.test(login)) return no("That isn't a GitHub username.");
      if (Object.values(s.invites).filter((i) => i.createdById === byId && inviteLive(i, ctx.now)).length >= COMPANY_LIMITS.openInvites) return no("You have too many open invites. Cancel some first.");
      return done({ ...s, invites: { ...s.invites, [ctx.newId]: { id: ctx.newId, guildId: t.id, login, createdById: byId, expiresAt: ctx.now + COMPANY_LIMITS.inviteTtlMs, status: "open", usedById: null } } }, `sent an invite to ${t.name}${login ? ` for ${login}` : ""}`, t.projectId);
    }
    case "invite:revoke":
    case "invite:answer": {
      const i = Object.hasOwn(s.invites, c.inviteId) ? s.invites[c.inviteId]! : undefined;
      const t = i && team(i.guildId);
      if (!i || !t || !inviteLive(i, ctx.now) || !canManageMembers(by, asGuild(t))) return no();
      if (c.t === "invite:revoke") return done({ ...s, invites: { ...s.invites, [i.id]: { ...i, status: "revoked" } } }, `cancelled an invite to ${t.name}`, t.projectId);
      if (i.status !== "waiting" || !i.usedById) return no();
      if (!c.accept) return done({ ...s, invites: { ...s.invites, [i.id]: { ...i, status: "refused" } } }, `turned down ${i.usedByName ?? "someone"} for ${t.name}`, t.projectId);
      const joined = join(s, t, { id: i.usedById, name: i.usedByName ?? "New adventurer", login: "" });
      return done({ ...joined, invites: { ...joined.invites, [i.id]: { ...i, status: "accepted" } } }, `let ${i.usedByName ?? "someone"} into ${t.name}`, t.projectId);
    }
    case "allow:add": {
      const clean = cleanSignIn(c.pattern);
      if (!clean) return no("Enter an email address, or @ and your company's domain.");
      if (clean.domain && PUBLIC_MAIL_DOMAINS.has(clean.pattern.slice(1))) return no("Anyone can get an address there. Add people one by one, or use your company's own domain.");
      const t = c.guildId ? team(c.guildId) : undefined;
      if (c.guildId && (!t || t.archived)) return no();
      if (t && t.source !== "realm") return no("People join a GitHub team on GitHub. Pick a team made in a project.");
      if (!canAllowSignIn(by, { domain: clean.domain, guild: t ? asGuild(t) : null })) return no(clean.domain && !by.admin ? "Only a company admin can allow a whole domain." : NOT_ALLOWED);
      const guildId = t?.id ?? null;
      if (Object.values(s.allowed).some((a) => a.pattern === clean.pattern && a.guildId === guildId)) return no("That's already on the list.");
      if (Object.keys(s.allowed).length >= COMPANY_LIMITS.allowed) return no("The list is full. Remove some first.");
      const entry: CompanyAllow = { id: ctx.newId, pattern: clean.pattern, guildId, addedById: byId, at: ctx.now, usedBy: [] };
      return done({ ...s, allowed: { ...s.allowed, [entry.id]: entry } }, `let ${clean.pattern} sign in${t ? ` to ${t.name}` : ""}`, t?.projectId ?? null);
    }
    case "allow:remove": {
      const a = Object.hasOwn(s.allowed, c.allowId) ? s.allowed[c.allowId]! : undefined;
      const t = a?.guildId ? team(a.guildId) : undefined;
      if (!a || !canAllowSignIn(by, { domain: a.pattern.startsWith("@"), guild: t ? asGuild(t) : null })) return no();
      return done({ ...s, allowed: without(s.allowed, a.id) }, `stopped ${a.pattern} signing in${t ? ` to ${t.name}` : ""}`, t?.projectId ?? null);
    }
  }
}

/** Whether an entry still lets people in: its Guild is open and its maker may still add it (Requirement 57.3). */
export function allowLive(s: CompanyState, a: CompanyAllow): boolean {
  const t = a.guildId ? s.teams[a.guildId] : undefined;
  if (a.guildId && (!t || t.archived)) return false;
  return canAllowSignIn(companyRoles(s, a.addedById), { domain: a.pattern.startsWith("@"), guild: t ? asGuild(t) : null });
}

/**
 * Someone signed in with a verified email (Requirement 57.4): every good entry that matches and
 * hasn't let them in before makes them a member and puts them in its Guild. Someone removed from
 * the Realm needs an entry made after the removal. `ok: false` when no entry lets them in.
 */
export function admitBySignIn(s: CompanyState, who: { id: string; name: string; login: string }, email: string, ctx: { now: number; removedAt: number | null }): { ok: true; state: CompanyState; guilds: string[]; joined: boolean } | { ok: false } {
  const good = signInMatches(s, email).filter((a) => !a.usedBy.includes(who.id) && allowLive(s, a) && (ctx.removedAt === null || a.at > ctx.removedAt));
  if (!good.length) return { ok: false };
  const joined = !s.people[who.id];
  let next: CompanyState = joined ? { ...s, people: { ...s.people, [who.id]: { id: who.id, name: who.name, login: who.login, admin: false, owner: false } } } : s;
  const guilds: string[] = [];
  let projectId: string | null = null;
  for (const a of good) {
    const t = a.guildId ? next.teams[a.guildId] : undefined;
    if (!t || t.members.some((m) => m.id === who.id)) continue;
    next = join(next, t, who);
    guilds.push(t.name);
    projectId ??= t.projectId;
  }
  next = { ...next, allowed: { ...next.allowed, ...Object.fromEntries(good.map((a) => [a.id, { ...a, usedBy: [...a.usedBy, who.id] }])) } };
  if (joined || guilds.length) next = { ...next, log: [{ by: who.name, text: `joined ${guilds.length ? guilds.join(", ") : "the company"} with an allowed email`, projectId, at: ctx.now }, ...s.log].slice(0, COMPANY_LIMITS.log) };
  return { ok: true, state: next, guilds, joined };
}

/** Make someone a member of the Realm (if they aren't one) and of a Guild. */
function join(s: CompanyState, t: CompanyTeam, who: { id: string; name: string; login: string }): CompanyState {
  const people = s.people[who.id] ? s.people : { ...s.people, [who.id]: { id: who.id, name: who.name, login: who.login, admin: false, owner: false } };
  return { ...s, people, teams: { ...s.teams, [t.id]: { ...t, members: t.members.some((m) => m.id === who.id) ? t.members : [...t.members, { id: who.id, lead: false }] } } };
}

/**
 * Someone signed in opened an invite link (Requirement 52.2). With their login on it they are in
 * at once; without one it waits for a confirmation. Its maker must still be allowed to invite
 * there, and only an admin's invite brings back someone who was removed from the Realm.
 */
export function openInvite(s: CompanyState, inviteId: string, who: { id: string; name: string; login: string }, ctx: { now: number; removed: boolean }): (CompanyResult & { ok: true; outcome: "joined" | "waiting" }) | { ok: false; why: string } {
  const bad = { ok: false as const, why: "This invite isn't valid any more. Ask for a new one." };
  const i = Object.hasOwn(s.invites, inviteId) ? s.invites[inviteId]! : undefined;
  const t = i && s.teams[i.guildId];
  if (!i || !t || t.archived || !inviteLive(i, ctx.now)) return bad;
  const maker = companyRoles(s, i.createdById);
  if (!canManageMembers(maker, asGuild(t)) || (ctx.removed && !maker.admin)) return bad;
  if (i.status === "waiting") return i.usedById === who.id ? { ok: true, state: s, outcome: "waiting" } : bad;
  if (i.login && i.login !== who.login.toLowerCase()) return { ok: false, why: "This invite is for another GitHub account." };
  if (!i.login) return { ok: true, outcome: "waiting", state: { ...s, invites: { ...s.invites, [i.id]: { ...i, status: "waiting", usedById: who.id, usedByName: who.name } } } };
  const next = join(s, t, who);
  return { ok: true, outcome: "joined", state: { ...next, invites: { ...next.invites, [i.id]: { ...i, status: "accepted", usedById: who.id, usedByName: who.name } }, log: [{ by: who.name, text: `joined ${t.name} with an invite`, projectId: t.projectId, at: ctx.now }, ...s.log].slice(0, COMPANY_LIMITS.log) } };
}

/* ---------------- What one Player sees of it ---------------- */

export interface CompanyViewMember {
  id: string;
  name: string;
  lead: boolean;
  /** What the viewer may do. */
  can: { remove: boolean; lead: boolean };
}

export interface CompanyViewTeam {
  id: string;
  name: string;
  source: "github" | "realm";
  archived: boolean;
  members: CompanyViewMember[];
  can: { edit: boolean; invite: boolean };
}

export interface CompanyViewProject {
  id: string;
  name: string;
  archived: boolean;
  managers: { id: string; name: string }[];
  teams: CompanyViewTeam[];
  /** Repositories in it that the viewer can read. */
  repos: string[];
  can: { edit: boolean; manage: boolean };
}

export interface CompanyView {
  /** The viewer's id. */
  you: string;
  admin: boolean;
  /** Whether the viewer manages anything (the panel shows its tools). */
  manages: boolean;
  projects: CompanyViewProject[];
  /** The viewer's GitHub teams: shown, never changed here. */
  github: CompanyViewTeam[];
  /** Members of the Realm, for someone who manages something. */
  people: { id: string; name: string; admin: boolean; can: { admin: boolean; remove: boolean } }[];
  /** Readable repositories and their Project, for someone who manages a Project. */
  repos: { name: string; projectId: string | null }[];
  invites: { id: string; guildName: string; login: string | null; status: "open" | "waiting"; who?: string; expiresAt: number }[];
  log: { by: string; text: string; at: number }[];
  /** Allowed sign-ins the viewer may see and remove (Requirement 57.6). */
  allowed: { id: string; pattern: string; guildId: string | null; guildName: string | null; by: string; live: boolean; used: number }[];
  /** Guilds the viewer may let people sign in to; an admin may also allow the Realm alone and whole domains. */
  allowTo: { id: string; name: string }[];
  /** A Guest's own copy to try out (Demo_Realm). */
  sandbox?: boolean;
  /** Company mode: repositories are placed in Projects here, and Projects open Crypts (Requirement 60). */
  companyMode?: boolean;
}

/** The company as one Player may see it: everything for an admin, their own Projects and Guilds for others. */
export function companyView(s: CompanyState, viewerId: string, readable: ReadonlySet<string>, now: number): CompanyView {
  const me = companyRoles(s, viewerId);
  const manages = me.admin || me.managerOf.size > 0 || Object.values(s.teams).some((t) => canManageMembers(me, asGuild(t)) && !t.archived);
  const teamView = (t: CompanyTeam): CompanyViewTeam => ({
    id: t.id,
    name: t.name,
    source: t.source,
    archived: t.archived,
    members: t.members
      .flatMap((m) => {
        const p = s.people[m.id];
        if (!p) return [];
        const r = companyRoles(s, m.id);
        return [{ id: m.id, name: p.name, lead: m.lead, can: { remove: canRemoveFromGuild(me, r, asGuild(t), m.id === viewerId), lead: canSetLead(me, r, asGuild(t), m.id === viewerId) } }];
      })
      .sort((a, b) => Number(b.lead) - Number(a.lead) || a.name.localeCompare(b.name)),
    can: { edit: canManageGuild(me, asGuild(t)), invite: !t.archived && canManageMembers(me, asGuild(t)) },
  });
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  const projects = Object.values(s.projects)
    .map((p): CompanyViewProject => {
      const manage = canManageProject(me, p.id) && (!p.archived || me.admin);
      const teams = Object.values(s.teams).filter((t) => t.projectId === p.id && (manage || (!t.archived && me.memberOf.has(t.id))));
      return { id: p.id, name: p.name, archived: p.archived, managers: p.managers.flatMap((m) => (s.people[m] ? [{ id: m, name: s.people[m]!.name }] : [])), teams: teams.map(teamView).sort(byName), repos: Object.values(s.repos).filter((r) => r.projectId === p.id && (readable.has(r.name) || (s.mode === "company" && manage))).map((r) => r.name).sort(), can: { edit: canManageCompany(me), manage: manage && !p.archived } };
    })
    .filter((p) => p.can.edit || p.can.manage || p.teams.length > 0)
    .sort((a, b) => Number(a.archived) - Number(b.archived) || byName(a, b));
  return {
    you: viewerId,
    ...(s.mode === "company" ? { companyMode: true } : {}),
    admin: me.admin,
    manages,
    projects,
    github: Object.values(s.teams).filter((t) => t.source === "github" && me.memberOf.has(t.id)).map(teamView).sort(byName),
    people: manages ? Object.values(s.people).map((p) => ({ id: p.id, name: p.name, admin: me.admin && p.admin, can: { admin: canSetAdmin(me, companyRoles(s, p.id), p.id === viewerId), remove: canRemoveFromRealm(me, companyRoles(s, p.id), p.id === viewerId) } })).sort(byName) : [],
    // In company mode a manager may place any repository the App reads (Requirement 60.2).
    repos: me.admin || me.managerOf.size > 0 ? Object.values(s.repos).filter((r) => s.mode === "company" || readable.has(r.name)).map((r) => ({ name: r.name, projectId: r.projectId && canManageProject(me, r.projectId) ? r.projectId : null })).sort(byName) : [],
    invites: Object.values(s.invites)
      .filter((i) => inviteLive(i, now) && s.teams[i.guildId] && canManageMembers(me, asGuild(s.teams[i.guildId]!)))
      .map((i) => ({ id: i.id, guildName: s.teams[i.guildId]!.name, login: i.login, status: i.status as "open" | "waiting", ...(i.status === "waiting" ? { who: i.usedByName ?? "Someone" } : {}), expiresAt: i.expiresAt }))
      .sort((a, b) => Number(b.status === "waiting") - Number(a.status === "waiting") || a.expiresAt - b.expiresAt),
    log: s.log.filter((l) => me.admin || (l.projectId !== null && me.managerOf.has(l.projectId))).map(({ by, text, at }) => ({ by, text, at })),
    allowed: Object.values(s.allowed)
      .filter((a) => {
        const t = a.guildId ? s.teams[a.guildId] : undefined;
        return canAllowSignIn(me, { domain: a.pattern.startsWith("@"), guild: t ? asGuild(t) : null });
      })
      .map((a) => ({ id: a.id, pattern: a.pattern, guildId: a.guildId, guildName: a.guildId ? (s.teams[a.guildId]?.name ?? null) : null, by: s.people[a.addedById]?.name ?? "someone who left", live: allowLive(s, a), used: a.usedBy.length }))
      .sort((a, b) => Number(a.pattern.startsWith("@")) - Number(b.pattern.startsWith("@")) || a.pattern.localeCompare(b.pattern)),
    allowTo: Object.values(s.teams)
      .filter((t) => !t.archived && canAllowSignIn(me, { domain: false, guild: asGuild(t) }) && t.source === "realm")
      .map((t) => ({ id: t.id, name: t.name }))
      .sort(byName),
  };
}
