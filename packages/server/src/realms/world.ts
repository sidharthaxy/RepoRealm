import { colorFor, hashString, type RepoFile, type WorldAlliance, type WorldDef, type WorldGuild, type WorldKeeper, type WorldRepo } from "@reporealm/shared";
import type { Db } from "../db.ts";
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
  return { realmId: realm.id, name: realm.name, isDemo: false, guilds, repos, people: [], alliances };
}

export interface PlayerAccess {
  /** Guild slugs, primary first. */
  guilds: string[];
  /** Guilds whose GitHub team this Player maintains (Guildmaster). */
  guildmasterOf: string[];
  /** An owner of the GitHub organization (a Realm admin). */
  admin: boolean;
  /** Repository names GitHub lets the Player read (among this Realm's Crypts). */
  readable: string[];
}

const ACCESS_TTL_MS = 10 * 60_000;

/** Ask GitHub for a Player's permission on a repository and cache the answer. */
export async function readPermission(db: Db, gh: GitHubApi, installationId: number | null, r: GhRepo, player: { id: string; login: string }, now = Date.now()): Promise<GhPermission> {
  const level = installationId ? await gh.permission(installationId, { id: r.id, name: r.name, fullName: r.fullName, defaultBranch: r.defaultBranch, private: r.private }, player.login) : "none";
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
  const memberships = await db.guildMember.findMany({ where: { playerId, guild: { realmId } }, include: { guild: true } });
  // Primary Guild: one the Player leads, else the first by name.
  memberships.sort((a, b) => Number(b.role === "maintainer") - Number(a.role === "maintainer") || a.guild.slug.localeCompare(b.guild.slug));
  const crypts = await db.repo.findMany({ where: { realmId, guilds: { some: {} } } });
  const cached = await db.repoAccess.findMany({ where: { playerId, repoId: { in: crypts.map((r) => r.id) } } });
  const now = Date.now();
  const readable: string[] = [];
  for (const r of crypts) {
    const hit = cached.find((c) => c.repoId === r.id && !opts.fresh && now - c.checkedAt.getTime() < ACCESS_TTL_MS)?.level as GhPermission | undefined;
    const level = hit ?? (await readPermission(db, gh, realm.installationId, r, player, now));
    if (READ_LEVELS.has(level)) readable.push(r.name);
  }
  return { guilds: memberships.map((m) => m.guild.slug), guildmasterOf: memberships.filter((m) => m.role === "maintainer").map((m) => m.guild.slug), admin: member.admin, readable: readable.sort() };
}
