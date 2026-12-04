import { createHash, randomBytes } from "node:crypto";
import { colorFor, COMPANY_LIMITS, type CompanyState, type CompanyTeam, type InviteStatus } from "@reporealm/shared";
import type { Db } from "../db.ts";
import type { Prisma } from "../generated/prisma/client.ts";
import { companyWrites, inviteStates, type CompanyWrite } from "./companyWrites.ts";

/** Loading and storing the company behind a Realm (Requirements 51, 52). The rules are `applyCompany`'s. */

/** A new invite code (256 random bits) and the hash that is stored. */
export function newInviteCode(): { code: string; codeHash: string } {
  const code = randomBytes(32).toString("base64url");
  return { code, codeHash: inviteHash(code) };
}

export const inviteHash = (code: string): string => createHash("sha256").update(code).digest("hex");

/** The company as the reducer takes it. */
export async function loadCompany(db: Pick<Db, "orgMember" | "project" | "guild" | "repo" | "invite" | "player" | "roleChange" | "allowedEmail" | "realm">, realmId: string): Promise<CompanyState> {
  const [realm, members, projects, guilds, repos, invites, log, allowed] = await Promise.all([
    db.realm.findUnique({ where: { id: realmId }, select: { accessMode: true } }),
    db.orgMember.findMany({ where: { realmId }, include: { player: { select: { name: true, login: true } } } }),
    db.project.findMany({ where: { realmId }, include: { managers: { select: { playerId: true } } } }),
    db.guild.findMany({ where: { realmId }, include: { members: { select: { playerId: true, role: true } } } }),
    db.repo.findMany({ where: { realmId }, select: { name: true, projectId: true } }),
    db.invite.findMany({ where: { realmId, status: { in: ["open", "waiting"] }, expiresAt: { gt: new Date() } }, include: { guild: { select: { slug: true } } } }),
    db.roleChange.findMany({ where: { realmId }, orderBy: { createdAt: "desc" }, take: COMPANY_LIMITS.log }),
    db.allowedEmail.findMany({ where: { realmId }, include: { guild: { select: { slug: true } } }, take: COMPANY_LIMITS.allowed }),
  ]);
  const waiting = await db.player.findMany({ where: { id: { in: invites.flatMap((i) => (i.usedById ? [i.usedById] : [])) } }, select: { id: true, name: true, login: true } });
  const nameOf = new Map(waiting.map((p) => [p.id, p.name || p.login]));
  const byId = <T extends { id: string }>(xs: T[]) => Object.fromEntries(xs.map((x) => [x.id, x]));
  return {
    mode: realm?.accessMode === "company" ? "company" : "github",
    people: byId(members.map((m) => ({ id: m.playerId, name: m.player.name || m.player.login, login: m.player.login, admin: m.admin || m.adminGrant, owner: m.admin }))),
    projects: byId(projects.map((p) => ({ id: p.id, name: p.name, archived: !!p.archivedAt, managers: p.managers.map((m) => m.playerId) }))),
    teams: byId(guilds.map((g): CompanyTeam => ({ id: g.slug, name: g.name, source: g.source === "realm" ? "realm" : "github", projectId: g.projectId, archived: !!g.archivedAt, secret: g.privacy === "secret", members: g.members.map((m) => ({ id: m.playerId, lead: m.role === "maintainer" })) }))),
    repos: Object.fromEntries(repos.map((r) => [r.name, { name: r.name, projectId: r.projectId }])),
    invites: byId(invites.map((i) => ({ id: i.id, guildId: i.guild.slug, login: i.login, createdById: i.createdById, expiresAt: i.expiresAt.getTime(), status: i.status as InviteStatus, usedById: i.usedById, ...(i.usedById && nameOf.has(i.usedById) ? { usedByName: nameOf.get(i.usedById)! } : {}) }))),
    allowed: byId(allowed.map((a) => ({ id: a.id, pattern: a.pattern, guildId: a.guild?.slug ?? null, addedById: a.addedById, at: a.createdAt.getTime(), usedBy: a.usedBy }))),
    log: log.map((l) => ({ by: l.byName, text: l.text, projectId: l.projectId, at: l.createdAt.getTime() })),
  };
}

/**
 * Store what changed between two states, in one transaction (rule 4). `codeHash` goes with a
 * new invite. Claims of people who may no longer enter a Crypt are ended by the caller.
 */
export async function storeCompany(db: Db, realmId: string, before: CompanyState, after: CompanyState, opts: { codeHash?: string } = {}): Promise<void> {
  const writes = companyWrites(before, after);
  if (writes.length === 0) return;
  await db.$transaction(async (tx) => {
    for (const w of writes) await write(tx, realmId, w, opts.codeHash);
  });
}

async function write(tx: Prisma.TransactionClient, realmId: string, w: CompanyWrite, codeHash: string | undefined): Promise<void> {
  const guildId = async (slug: string) => (await tx.guild.findUniqueOrThrow({ where: { realmId_slug: { realmId, slug } }, select: { id: true } })).id;
  switch (w.w) {
    case "project":
      await tx.project.upsert({ where: { id: w.id }, create: { id: w.id, realmId, name: w.name, archivedAt: w.archived ? new Date() : null }, update: { name: w.name, archivedAt: w.archived ? new Date() : null } });
      return;
    case "manager":
      if (w.on) await tx.projectManager.createMany({ data: [{ projectId: w.projectId, playerId: w.playerId }], skipDuplicates: true });
      else await tx.projectManager.deleteMany({ where: { projectId: w.projectId, playerId: w.playerId } });
      return;
    case "team":
      // Only Guilds made here: `companyWrites` never lists a GitHub team, and the filter makes sure.
      if (w.create) await tx.guild.create({ data: { realmId, slug: w.id, name: w.name, privacy: "closed", color: colorFor(`${realmId}/${w.id}`), source: "realm", projectId: w.projectId } });
      else await tx.guild.updateMany({ where: { realmId, slug: w.id, source: "realm" }, data: { name: w.name, archivedAt: w.archived ? new Date() : null } });
      return;
    case "member":
      if (w.on) await tx.guildMember.upsert({ where: { guildId_playerId: { guildId: await guildId(w.teamId), playerId: w.playerId } }, create: { guildId: await guildId(w.teamId), playerId: w.playerId, role: w.lead ? "maintainer" : "member" }, update: { role: w.lead ? "maintainer" : "member" } });
      else await tx.guildMember.deleteMany({ where: { guild: { realmId, slug: w.teamId }, playerId: w.playerId } });
      return;
    case "repo":
      await tx.repo.updateMany({ where: { realmId, name: w.name }, data: { projectId: w.projectId } });
      return;
    case "teamRepo": {
      const repo = await tx.repo.findUniqueOrThrow({ where: { realmId_name: { realmId, name: w.repo } }, select: { id: true } });
      const gid = await guildId(w.teamId);
      if (w.on) await tx.guildRepo.createMany({ data: [{ guildId: gid, repoId: repo.id }], skipDuplicates: true });
      else await tx.guildRepo.deleteMany({ where: { guildId: gid, repoId: repo.id } });
      return;
    }
    case "admin":
      await tx.orgMember.updateMany({ where: { realmId, playerId: w.playerId }, data: { adminGrant: w.on } });
      return;
    case "joined":
      await tx.orgMember.createMany({ data: [{ realmId, playerId: w.playerId, source: "realm" }], skipDuplicates: true });
      await tx.removedMember.deleteMany({ where: { realmId, playerId: w.playerId } });
      return;
    case "removed":
      await tx.orgMember.deleteMany({ where: { realmId, playerId: w.playerId } });
      await tx.removedMember.createMany({ data: [{ realmId, playerId: w.playerId }], skipDuplicates: true });
      await tx.guildMember.deleteMany({ where: { playerId: w.playerId, guild: { realmId } } });
      await tx.repoToken.updateMany({ where: { realmId, playerId: w.playerId, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.repo.updateMany({ where: { realmId, keeperId: w.playerId }, data: { keeperId: null, keeperSetBy: null } });
      return;
    case "invite":
      if (w.create) await tx.invite.create({ data: { id: w.id, realmId, guildId: await guildId(w.teamId), codeHash: codeHash ?? inviteHash(randomBytes(32).toString("hex")), login: w.login, createdById: w.createdById, expiresAt: new Date(w.expiresAt), status: w.status, usedById: w.usedById } });
      else {
        // Single use: whoever else used it in the meantime wins.
        const done = await tx.invite.updateMany({ where: { id: w.id, realmId, status: { in: inviteStates(w.status) } }, data: { status: w.status, usedById: w.usedById } });
        if (done.count === 0) throw new Error("invite already used");
      }
      return;
    case "allow":
      if (w.create) await tx.allowedEmail.create({ data: { id: w.id, realmId, pattern: w.pattern, guildId: w.teamId ? await guildId(w.teamId) : null, addedById: w.addedById, createdAt: new Date(w.at), usedBy: w.usedBy } });
      else await tx.allowedEmail.updateMany({ where: { id: w.id, realmId }, data: { usedBy: w.usedBy } });
      return;
    case "allowGone":
      await tx.allowedEmail.deleteMany({ where: { id: w.id, realmId } });
      return;
    case "log":
      await tx.roleChange.create({ data: { realmId, projectId: w.projectId, byName: w.by, text: w.text, createdAt: new Date(w.at) } });
      return;
  }
}
