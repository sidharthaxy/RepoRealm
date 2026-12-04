import { colorFor, hashString, projectsOf, readableIn, readableInCompany, type CompanyGuild, type CompanyRoles, type RepoFile, type WorldAlliance, type WorldDef, type WorldGuild, type WorldKeeper, type WorldRepo } from "@reporealm/shared";
import type { Db } from "../db.ts";
import { loadCompany } from "./company.ts";
import { READ_LEVELS, type GhPermission, type GhRepo, type GitHubApi } from "../github/api.ts";

/** A Player as a Keeper, drawn like their character in the world. */
export function keeperOf(p: { id: string; name: string | null; login: string }): WorldKeeper {
  return { id: p.id, name: p.name || p.login, cls: "ghost-hunter", appearance: { cls: "ghost-hunter", seed: p.id } };
}

/** A synced Realm as the simulation sees it. */
export async function buildWorld(db: Db, realmId: string): Promise<WorldDef | null> {
  const realm = await db.realm.findUnique({
    where: { id: realmId },
    include: {
      guilds: { where: { archivedAt: null }, include: { repos: { include: { repo: true } } }, orderBy: { slug: "asc" } },
      repos: { orderBy: { name: "asc" }, include: { keeper: { select: { id: true, name: true, login: true } } } },
      trophies: { orderBy: { createdAt: "asc" } },
      alliances: { where: { status: "active" }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
    },
  });
  if (!realm) return null;
  const repos: Record<string, WorldRepo> = {};
  for (const r of realm.repos) {
    if (!Array.isArray(r.tree)) continue;
    const files = (r.tree as unknown as RepoFile[]).filter((f) => f && typeof f.path === "string");
    repos[r.name] = { name: r.name, fullName: r.fullName, color: colorFor(r.fullName), files, at: r.treeAt?.getTime() ?? Date.now(), ...(r.keeper ? { keeper: keeperOf(r.keeper) } : {}) };
  }
  const guilds: WorldGuild[] = realm.guilds.map((g) => ({
    id: g.slug,
    name: g.name,
    color: g.color,
    emblem: hashString(g.slug) % 6,
    foyer: g.foyer === "knock" || g.foyer === "hidden" ? g.foyer : "open",
    secret: g.privacy === "secret",
    repos: g.repos.map((gr) => gr.repo.name).filter((n) => repos[n]).sort(),
    motto: "",
    trophies: realm.trophies.filter((t) => t.guildSlug === g.slug).map((t) => t.title),
    slack: g.slackUrl ?? "",
    openLabels: g.openLabels,
    leaderboard: g.leaderboard,
  }));
  // Active manual Alliances whose two Guilds are still GitHub teams here (Requirement 31).
  const slugs = new Set(guilds.map((g) => g.id));
  const alliances: WorldAlliance[] = realm.alliances
    .filter((a) => a.guildA !== a.guildB && slugs.has(a.guildA) && slugs.has(a.guildB))
    .map((a) => ({ id: a.id, name: a.name, guilds: [a.guildA, a.guildB], ...(a.label ? { label: a.label } : {}) }));
  return { realmId: realm.id, name: realm.name, isDemo: false, guilds, repos, people: [], alliances, company: await loadCompany(db, realmId) };
}

export interface PlayerAccess {
  /** Guild slugs, primary first. */
  guilds: string[];
  /** Guilds whose GitHub team this Player maintains (Guildmaster). */
  guildmasterOf: string[];
  /** A Realm admin: an owner of the GitHub organization, or made one in RepoRealm. */
  admin: boolean;
  /** Repository names GitHub lets the Player read and their Projects let them enter (among this Realm's Crypts). */
  readable: string[];
}

const ACCESS_TTL_MS = 10 * 60_000;

/**
 * Ask GitHub for a Player's permission on a repository and cache the answer. In company mode
 * (Requirement 60) nobody's own GitHub access is asked: the company's App reads the code for
 * everyone, so this is "read", and the Project decides (`readableInCompany`).
 */
export async function readPermission(db: Db, gh: GitHubApi, realm: { installationId: number | null; accessMode: string }, r: GhRepo, player: { id: string; login: string }, now = Date.now()): Promise<GhPermission> {
  if (realm.accessMode === "company") return "read";
  const installationId = realm.installationId;
  // A Google account has no GitHub login: GitHub grants it nothing, and its name is never asked about (Requirement 56.2).
  const level = isGoogleLogin(player.login) ? "none" : installationId ? await gh.permission(installationId, { id: r.id, name: r.name, fullName: r.fullName, defaultBranch: r.defaultBranch, private: r.private }, player.login) : "none";
  const at = new Date(now);
  await db.repoAccess.upsert({ where: { playerId_repoId: { playerId: player.id, repoId: r.id } }, create: { playerId: player.id, repoId: r.id, level, checkedAt: at }, update: { level, checkedAt: at } });
  return level;
}

/**
 * A Player's Guilds and readable Crypts in a Realm. Repository permissions come from
 * GitHub's collaborator-permission endpoint and are cached for 10 minutes.
 */
export async function playerAccess(db: Db, gh: GitHubApi, realmId: string, playerId: string, opts: { fresh?: boolean } = {}): Promise<PlayerAccess | null> {
  const realm = await db.realm.findUnique({ where: { id: realmId } });
  const member = await db.orgMember.findUnique({ where: { realmId_playerId: { realmId, playerId } } });
  const player = await db.player.findUnique({ where: { id: playerId } });
  if (!realm || !member || !player) return null;
  const memberships = await db.guildMember.findMany({ where: { playerId, guild: { realmId, archivedAt: null } }, include: { guild: true } });
  // Primary Guild: one the Player leads, else the first by name.
  memberships.sort((a, b) => Number(b.role === "maintainer") - Number(a.role === "maintainer") || a.guild.slug.localeCompare(b.guild.slug));
  const crypts = await db.repo.findMany({ where: { realmId, guilds: { some: {} } } });
  const cached = await db.repoAccess.findMany({ where: { playerId, repoId: { in: crypts.map((r) => r.id) } } });
  const now = Date.now();
  const readable: string[] = [];
  for (const r of crypts) {
    const hit = cached.find((c) => c.repoId === r.id && !opts.fresh && now - c.checkedAt.getTime() < ACCESS_TTL_MS)?.level as GhPermission | undefined;
    const level = hit ?? (await readPermission(db, gh, realm, r, player, now));
    if (READ_LEVELS.has(level)) readable.push(r.name);
  }
  // The second key (Requirement 53.1): a Project's repositories are for its people and admins.
  const roles = await rolesOf(db, realmId, playerId);
  const project = new Map(crypts.map((r) => [r.name, r.projectId]));
  const mine = projectsOf(roles, memberships.map((m) => companyGuild(m.guild)));
  const narrow = realm.accessMode === "company" ? readableInCompany : readableIn;
  return { guilds: memberships.map((m) => m.guild.slug), guildmasterOf: [...roles.leadOf], admin: roles.admin, readable: narrow(readable, (r) => project.get(r), mine, roles.admin).sort() };
}

/** Logins of Google players: the colon can't be in a GitHub username, so one never names a GitHub account. */
export const GOOGLE_LOGIN_PREFIX = "google:";
export const isGoogleLogin = (login: string): boolean => login.startsWith(GOOGLE_LOGIN_PREFIX);

export const companyGuild = (g: { slug: string; source: string; projectId: string | null }): CompanyGuild => ({ id: g.slug, source: g.source === "realm" ? "realm" : "github", projectId: g.projectId });

/** A Player's roles in a Realm, as the role rules in `access.ts` take them. Nothing for someone who isn't a member. */
export async function rolesOf(db: Pick<Db, "orgMember" | "projectManager" | "guildMember">, realmId: string, playerId: string): Promise<CompanyRoles> {
  const member = await db.orgMember.findUnique({ where: { realmId_playerId: { realmId, playerId } } });
  if (!member) return { admin: false, managerOf: new Set(), leadOf: new Set(), memberOf: new Set() };
  const managed = await db.projectManager.findMany({ where: { playerId, project: { realmId, archivedAt: null } }, select: { projectId: true } });
  const guilds = await db.guildMember.findMany({ where: { playerId, guild: { realmId, archivedAt: null } }, select: { role: true, guild: { select: { slug: true } } } });
  return {
    admin: member.admin || member.adminGrant,
    owner: member.admin,
    managerOf: new Set(managed.map((m) => m.projectId)),
    leadOf: new Set(guilds.filter((g) => g.role === "maintainer").map((g) => g.guild.slug)),
    memberOf: new Set(guilds.map((g) => g.guild.slug)),
  };
}

/** Whether someone may enter a repository's Crypt as far as its Project goes (GitHub's key is checked apart). */
export async function inProjectOf(db: Pick<Db, "repo" | "orgMember" | "projectManager" | "guildMember">, realmId: string, repoId: number, playerId: string): Promise<boolean> {
  const repo = await db.repo.findUnique({ where: { id: repoId }, select: { name: true, projectId: true, realm: { select: { accessMode: true } } } });
  if (!repo) return false;
  // In company mode a repository in no Project is nobody's (Requirement 60.3).
  if (!repo.projectId) return repo.realm?.accessMode !== "company";
  const roles = await rolesOf(db, realmId, playerId);
  const guilds = await db.guildMember.findMany({ where: { playerId, guild: { realmId, archivedAt: null } }, select: { guild: { select: { slug: true, source: true, projectId: true } } } });
  return readableIn([repo.name], () => repo.projectId, projectsOf(roles, guilds.map((g) => companyGuild(g.guild))), roles.admin).length > 0;
}
