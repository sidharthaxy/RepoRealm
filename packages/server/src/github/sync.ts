import { CODEOWNERS_PATHS, colorFor } from "@reporealm/shared";
import type { Db } from "../db.ts";
import { refreshKeepers } from "../realms/keepers.ts";
import type { GhRepo, GhUser, GitHubApi } from "./api.ts";

/**
 * Realm sync (Requirement 2.1): a GitHub installation becomes a Realm; its members become
 * Players; its teams become Guilds (maintainers are Guildmasters); each team's repositories
 * that the App can read become that Guild's Crypts. A personal account becomes a Realm with
 * one Guild holding every installed repository.
 */

export const realmIdFor = (accountId: number) => `gh-${accountId}`;

export interface SyncResult {
  realmId: string;
  /** Repositories whose default-branch tree was (re)read. */
  treesRead: string[];
  /** Repositories whose Keeper couldn't be read this time (the one they had stays). */
  keepersFailed: string[];
}

export async function upsertPlayer(db: Db, u: GhUser): Promise<string> {
  const p = await db.player.upsert({
    where: { githubId: u.id },
    create: { githubId: u.id, login: u.login, name: u.name, avatarUrl: u.avatarUrl },
    // Member lists don't include display names; keep the one from sign-in.
    update: { login: u.login, ...(u.name ? { name: u.name } : {}), ...(u.avatarUrl ? { avatarUrl: u.avatarUrl } : {}) },
  });
  return p.id;
}

export async function syncRealm(db: Db, gh: GitHubApi, installationId: number): Promise<SyncResult> {
  const { account } = await gh.installation(installationId);
  const realmId = realmIdFor(account.id);
  await db.realm.upsert({
    where: { id: realmId },
    create: { id: realmId, kind: account.type === "User" ? "user" : "org", githubAccountId: account.id, login: account.login, name: account.name || account.login, installationId },
    update: { kind: account.type === "User" ? "user" : "org", login: account.login, name: account.name || account.login, installationId },
  });

  // Repositories the installation can read.
  const repos = await gh.installationRepos(installationId);
  const readable = new Map(repos.map((r) => [r.id, r]));
  for (const r of repos) {
    await db.repo.upsert({
      where: { id: r.id },
      create: { id: r.id, realmId, name: r.name, fullName: r.fullName, defaultBranch: r.defaultBranch, private: r.private },
      update: { realmId, name: r.name, fullName: r.fullName, defaultBranch: r.defaultBranch, private: r.private },
    });
  }
  await db.repo.deleteMany({ where: { realmId, id: { notIn: repos.map((r) => r.id) } } });

  // Members.
  const members = await gh.members(installationId, account);
  const playerIds = new Map<number, string>();
  for (const u of members) playerIds.set(u.id, await upsertPlayer(db, u));
  const admins = members.flatMap((m) => (m.admin ? [playerIds.get(m.id)!] : []));
  await db.$transaction([
    db.orgMember.deleteMany({ where: { realmId, playerId: { notIn: [...playerIds.values()] } } }),
    db.orgMember.createMany({ data: [...playerIds.values()].map((playerId) => ({ realmId, playerId })), skipDuplicates: true }),
    // Organization owners are Realm admins (Requirement 50.2).
    db.orgMember.updateMany({ where: { realmId }, data: { admin: false } }),
    db.orgMember.updateMany({ where: { realmId, playerId: { in: admins } }, data: { admin: true } }),
  ]);

  // Guilds.
  type GuildIn = { slug: string; name: string; teamId: number | null; privacy: "closed" | "secret"; members: { id: number; role: "member" | "maintainer" }[]; repos: GhRepo[] };
  const guilds: GuildIn[] = [];
  if (account.type === "User") {
    guilds.push({ slug: slugify(account.login), name: account.name || account.login, teamId: null, privacy: "closed", members: members.map((m) => ({ id: m.id, role: "maintainer" as const })), repos });
  } else {
    for (const t of await gh.teams(installationId, account.login)) {
      const tm = await gh.teamMembers(installationId, account.login, t.slug);
      // Team members who aren't org members (outside collaborators can't be) are skipped.
      for (const m of tm) if (!playerIds.has(m.user.id)) playerIds.set(m.user.id, await upsertPlayer(db, m.user));
      const tr = (await gh.teamRepos(installationId, account.login, t.slug)).filter((r) => readable.has(r.id));
      guilds.push({ slug: t.slug, name: t.name, teamId: t.id, privacy: t.privacy, members: tm.map((m) => ({ id: m.user.id, role: m.role })), repos: tr });
    }
  }
  const keep: string[] = [];
  for (const g of guilds) {
    const row = await db.guild.upsert({
      where: { realmId_slug: { realmId, slug: g.slug } },
      create: { realmId, slug: g.slug, name: g.name, githubTeamId: g.teamId, privacy: g.privacy, color: colorFor(`${realmId}/${g.slug}`), foyer: g.privacy === "secret" ? "hidden" : "open" },
      // Guildmaster settings (Foyer, labels, Slack, colour) survive a sync.
      update: { name: g.name, githubTeamId: g.teamId, privacy: g.privacy },
    });
    keep.push(row.id);
    await db.$transaction([
      db.guildMember.deleteMany({ where: { guildId: row.id } }),
      db.guildMember.createMany({ data: g.members.flatMap((m) => (playerIds.has(m.id) ? [{ guildId: row.id, playerId: playerIds.get(m.id)!, role: m.role }] : [])), skipDuplicates: true }),
      db.guildRepo.deleteMany({ where: { guildId: row.id } }),
      db.guildRepo.createMany({ data: g.repos.map((r) => ({ guildId: row.id, repoId: r.id })), skipDuplicates: true }),
    ]);
  }
  await db.guild.deleteMany({ where: { realmId, id: { notIn: keep } } });

  // Trees for Crypts that don't have one yet; pushes refresh them later.
  const treesRead: string[] = [];
  for (const r of await db.repo.findMany({ where: { realmId, guilds: { some: {} }, treeSha: null } })) {
    if (await refreshTree(db, gh, installationId, r.id)) treesRead.push(r.name);
  }
  const keepersFailed = await refreshKeepers(db, gh, realmId, installationId);
  await db.realm.update({ where: { id: realmId }, data: { syncedAt: new Date() } });
  return { realmId, treesRead, keepersFailed };
}

/**
 * Re-read a repository's default-branch tree. Returns the test files that disappeared (their
 * Ghosts must go, Requirement 6.7) and whether a CODEOWNERS file changed (the Keeper may too,
 * Requirement 50.1), or null when nothing changed.
 */
export async function refreshTree(db: Db, gh: GitHubApi, installationId: number, repoId: number): Promise<{ removed: string[]; codeowners: boolean } | null> {
  const r = await db.repo.findUnique({ where: { id: repoId } });
  if (!r) return null;
  const { sha, files } = await gh.tree(installationId, { id: r.id, name: r.name, fullName: r.fullName, defaultBranch: r.defaultBranch, private: r.private });
  if (sha === r.treeSha && r.tree) {
    // Trees read before History_Replay have no head commit yet.
    if (r.headSha !== sha) await db.repo.update({ where: { id: repoId }, data: { headSha: sha } });
    return null;
  }
  const before = new Set(Array.isArray(r.tree) ? (r.tree as { path: string }[]).map((f) => f.path) : []);
  const now = new Set(files.map((f) => f.path));
  // `sha` is the default branch's head commit (the trees call is made at that commit).
  await db.repo.update({ where: { id: repoId }, data: { tree: files.map((f) => ({ path: f.path, bytes: f.bytes, lastModified: f.lastModified })), treeSha: sha, headSha: sha, treeAt: new Date() } });
  const owners = (tree: readonly { path: string; bytes: number; lastModified: number }[]) => JSON.stringify(tree.filter((f) => (CODEOWNERS_PATHS as readonly string[]).includes(f.path)).map((f) => [f.path, f.bytes, f.lastModified]).sort());
  const old = Array.isArray(r.tree) ? (r.tree as unknown as { path: string; bytes: number; lastModified: number }[]) : [];
  return { removed: [...before].filter((p) => !now.has(p)), codeowners: owners(old) !== owners(files) };
}

/** Team slugs are already lowercase; personal logins may not be. */
export function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "guild";
}
