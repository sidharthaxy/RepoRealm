import type { CompanyState, InviteStatus } from "@reporealm/shared";

/**
 * What to write to the database for a change of the company: pure, so it can be tested without
 * one. Guilds from GitHub teams are never written; their rows belong to the sync (Requirement 51.5).
 */

export type CompanyWrite =
  | { w: "project"; id: string; name: string; archived: boolean }
  | { w: "manager"; projectId: string; playerId: string; on: boolean }
  | { w: "team"; create: boolean; id: string; name: string; projectId: string | null; archived: boolean }
  | { w: "member"; teamId: string; playerId: string; on: boolean; lead?: boolean }
  | { w: "repo"; name: string; projectId: string | null }
  | { w: "teamRepo"; teamId: string; repo: string; on: boolean }
  | { w: "admin"; playerId: string; on: boolean }
  /** Became a Realm member with an invite. */
  | { w: "joined"; playerId: string }
  /** Removed from the Realm. */
  | { w: "removed"; playerId: string }
  | { w: "invite"; create: boolean; id: string; teamId: string; login: string | null; createdById: string; expiresAt: number; status: InviteStatus; usedById: string | null }
  /** An allowed sign-in, new or with someone more let in through it. */
  | { w: "allow"; create: boolean; id: string; pattern: string; teamId: string | null; addedById: string; at: number; usedBy: string[] }
  | { w: "allowGone"; id: string }
  | { w: "log"; by: string; text: string; projectId: string | null; at: number };

/** The states an invite may be in for it to become `to`. */
export const inviteStates = (to: InviteStatus): InviteStatus[] => (to === "waiting" ? ["open"] : ["open", "waiting"]);

/** A Guild made here has all the repositories of its Project (and none when archived). */
function teamRepos(s: CompanyState): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const t of Object.values(s.teams)) if (t.source === "realm") out.set(t.id, new Set(t.archived || !t.projectId ? [] : Object.values(s.repos).filter((r) => r.projectId === t.projectId).map((r) => r.name)));
  return out;
}

export function companyWrites(before: CompanyState, after: CompanyState): CompanyWrite[] {
  const out: CompanyWrite[] = [];
  for (const p of Object.values(after.people)) {
    const old = before.people[p.id];
    if (!old) out.push({ w: "joined", playerId: p.id });
    if ((old?.admin ?? false) !== p.admin) out.push({ w: "admin", playerId: p.id, on: p.admin });
  }
  for (const p of Object.values(after.projects)) {
    const old = before.projects[p.id];
    if (!old || old.name !== p.name || old.archived !== p.archived) out.push({ w: "project", id: p.id, name: p.name, archived: p.archived });
    for (const m of p.managers) if (!old?.managers.includes(m)) out.push({ w: "manager", projectId: p.id, playerId: m, on: true });
    for (const m of old?.managers ?? []) if (!p.managers.includes(m)) out.push({ w: "manager", projectId: p.id, playerId: m, on: false });
  }
  for (const t of Object.values(after.teams)) {
    if (t.source !== "realm") continue;
    const old = before.teams[t.id];
    if (!old || old.name !== t.name || old.archived !== t.archived) out.push({ w: "team", create: !old, id: t.id, name: t.name, projectId: t.projectId, archived: t.archived });
    for (const m of t.members) {
      const was = old?.members.find((x) => x.id === m.id);
      if (!was || was.lead !== m.lead) out.push({ w: "member", teamId: t.id, playerId: m.id, on: true, lead: m.lead });
    }
    for (const m of old?.members ?? []) if (!t.members.some((x) => x.id === m.id)) out.push({ w: "member", teamId: t.id, playerId: m.id, on: false });
  }
  for (const r of Object.values(after.repos)) if (before.repos[r.name] && before.repos[r.name]!.projectId !== r.projectId) out.push({ w: "repo", name: r.name, projectId: r.projectId });
  const [had, has] = [teamRepos(before), teamRepos(after)];
  for (const [teamId, repos] of has) {
    for (const repo of repos) if (!had.get(teamId)?.has(repo)) out.push({ w: "teamRepo", teamId, repo, on: true });
    for (const repo of had.get(teamId) ?? []) if (!repos.has(repo)) out.push({ w: "teamRepo", teamId, repo, on: false });
  }
  for (const i of Object.values(after.invites)) {
    const old = before.invites[i.id];
    if (!old || old.status !== i.status || old.usedById !== i.usedById) out.push({ w: "invite", create: !old, id: i.id, teamId: i.guildId, login: i.login, createdById: i.createdById, expiresAt: i.expiresAt, status: i.status, usedById: i.usedById });
  }
  for (const a of Object.values(after.allowed)) {
    const old = before.allowed[a.id];
    if (!old || old.usedBy.length !== a.usedBy.length) out.push({ w: "allow", create: !old, id: a.id, pattern: a.pattern, teamId: a.guildId, addedById: a.addedById, at: a.at, usedBy: a.usedBy });
  }
  for (const id of Object.keys(before.allowed)) if (!after.allowed[id]) out.push({ w: "allowGone", id });
  for (const id of Object.keys(before.people)) if (!after.people[id]) out.push({ w: "removed", playerId: id });
  const newest = after.log[0];
  if (newest && newest !== before.log[0]) out.push({ w: "log", ...newest });
  return out;
}
