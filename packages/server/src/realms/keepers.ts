import { codeownersPath, keeperCandidates, type RepoFile } from "@reporealm/shared";
import type { Db } from "../db.ts";
import { READ_LEVELS, type GitHubApi } from "../github/api.ts";
import { inProjectOf, readPermission } from "./world.ts";

/**
 * Work out the Keeper of each Crypt (Requirement 50.1), or of `repoIds` only. A manual Keeper
 * stays while they are a member who can read the repository; otherwise the first CODEOWNERS
 * or team candidate GitHub lets read it. Being a Keeper changes no access. A repository GitHub
 * couldn't answer for keeps the Keeper it had; those names are returned.
 */
export async function refreshKeepers(db: Db, gh: GitHubApi, realmId: string, installationId: number, repoIds?: readonly number[]): Promise<string[]> {
  const members = (await db.orgMember.findMany({ where: { realmId }, include: { player: { select: { id: true, login: true } } } })).map((m) => m.player);
  const realm = { installationId, accessMode: (await db.realm.findUnique({ where: { id: realmId }, select: { accessMode: true } }))?.accessMode ?? "github" };
  const byId = new Map(members.map((m) => [m.id, m]));
  const repos = await db.repo.findMany({
    where: { realmId, guilds: { some: {} }, ...(repoIds ? { id: { in: [...repoIds] } } : {}) },
    omit: { tree: true },
    include: { guilds: { include: { guild: { include: { members: { where: { role: "maintainer" } } } } } } },
  });
  const failed: string[] = [];
  for (const r of repos) {
    try {
      const reads = async (playerId: string): Promise<boolean> => {
        const p = byId.get(playerId);
        return !!p && READ_LEVELS.has(await readPermission(db, gh, realm, r, p)) && (await inProjectOf(db, realmId, r.id, playerId));
      };
      if (r.keeperSetBy === "manual" && r.keeperId && (await reads(r.keeperId))) continue;
      // One tree at a time: they can be large.
      const tree = (await db.repo.findUnique({ where: { id: r.id }, select: { tree: true } }))?.tree;
      const path = codeownersPath(Array.isArray(tree) ? (tree as unknown as RepoFile[]) : []);
      const text = path ? await gh.codeowners(installationId, r, path) : null;
      const teams = r.guilds.map((g) => ({ slug: g.guild.slug, maintainers: g.guild.members.map((m) => m.playerId) }));
      let pick: { playerId: string; by: string } | null = null;
      for (const c of keeperCandidates(text, members, teams))
        if (await reads(c.playerId)) {
          pick = c;
          break;
        }
      if (r.keeperId !== (pick?.playerId ?? null) || r.keeperSetBy !== (pick?.by ?? null)) await db.repo.update({ where: { id: r.id }, data: { keeperId: pick?.playerId ?? null, keeperSetBy: pick?.by ?? null } });
    } catch {
      failed.push(r.name);
    }
  }
  return failed;
}
