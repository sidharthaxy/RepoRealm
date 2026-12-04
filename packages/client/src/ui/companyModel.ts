import type { CompanyView, CompanyViewProject, CompanyViewTeam } from "@reporealm/shared";

/** The link for an invite's code: in the fragment, which browsers never send to a server. */
export function inviteLink(origin: string, code: string): string {
  return `${origin}/#invite=${code}`;
}

/** The code in an opened invite link, or null. */
export function inviteCodeIn(hash: string): string | null {
  return /^#invite=([A-Za-z0-9_-]{32,64})$/.exec(hash)?.[1] ?? null;
}

/** Repositories that could join a Project: readable, and not in it already. */
export function addableRepos(v: CompanyView, projectId: string): string[] {
  return v.repos.filter((r) => r.projectId !== projectId).map((r) => r.name);
}

/** People not yet in a Guild or role. */
export function notIn(v: CompanyView, ids: readonly string[]): { id: string; name: string }[] {
  const there = new Set(ids);
  return v.people.filter((p) => !there.has(p.id));
}

/** "2 days left", "5 hours left", "less than an hour left". */
export function timeLeft(expiresAt: number, now: number): string {
  const h = Math.floor((expiresAt - now) / 3_600_000);
  if (h >= 48) return `${Math.round(h / 24)} days left`;
  return h >= 1 ? `${h} hour${h === 1 ? "" : "s"} left` : "less than an hour left";
}

/** What the viewer is, in a sentence. */
export function companyRole(v: CompanyView): string {
  if (v.sandbox) return "You're trying this as a company admin. Changes here are only for you and vanish when you leave.";
  if (v.admin) return "You're a company admin: you can set up projects and choose their managers.";
  if (v.projects.some((p) => p.can.manage)) return "You manage a project: you can set up its teams and repositories and invite people.";
  if (v.manages) return "You lead a team: you can invite people to it and remove them.";
  return v.projects.length || v.github.length ? "These are your teams." : "You aren't in a team yet. Ask a project manager for an invite.";
}

/* ---------------- The Portal (Requirement 58) ---------------- */

export type PortalTab = "admin" | "projects" | "team" | "me";

export const PORTAL_TAB_LABELS: Record<PortalTab, string> = { admin: "Admin", projects: "Projects", team: "Team", me: "Me" };

/** Every Guild the viewer can see, made here or from GitHub. */
const allTeams = (v: CompanyView): CompanyViewTeam[] => [...v.projects.flatMap((p) => p.teams), ...v.github];

/** Projects the viewer manages (an admin's are under Admin). */
export const managedProjects = (v: CompanyView): CompanyViewProject[] => v.projects.filter((p) => p.can.manage && p.managers.some((m) => m.id === v.you));

/** Guilds the viewer leads. */
export const ledTeams = (v: CompanyView): CompanyViewTeam[] => allTeams(v).filter((t) => !t.archived && t.members.some((m) => m.id === v.you && m.lead));

/** Guilds the viewer belongs to, with their Project's name (null for a GitHub team). */
export function myTeams(v: CompanyView): { team: CompanyViewTeam; project: CompanyViewProject | null }[] {
  const out: { team: CompanyViewTeam; project: CompanyViewProject | null }[] = [];
  for (const p of v.projects) for (const t of p.teams) if (!t.archived && t.members.some((m) => m.id === v.you)) out.push({ team: t, project: p });
  for (const t of v.github) out.push({ team: t, project: null });
  return out;
}

/** The Portal's tabs for one viewer, highest role first; everyone has Me. */
export function portalTabs(v: CompanyView): PortalTab[] {
  const tabs: PortalTab[] = [];
  if (v.admin) tabs.push("admin");
  if (managedProjects(v).length) tabs.push("projects");
  if (ledTeams(v).length) tabs.push("team");
  tabs.push("me");
  return tabs;
}

/** The viewer's roles, one line each. */
export function myRoles(v: CompanyView): string[] {
  const out: string[] = [];
  if (v.admin) out.push("Company admin");
  for (const p of managedProjects(v)) out.push(`Project manager of ${p.name}`);
  for (const t of ledTeams(v)) out.push(`Guildmaster of ${t.name}`);
  for (const { team } of myTeams(v)) if (!team.members.some((m) => m.id === v.you && m.lead)) out.push(`Member of ${team.name}`);
  return out.length ? out : ["Member of the company, in no team yet"];
}

/** Allowed sign-ins shown on a tab: all of them for Admin, those of the viewer's Guilds elsewhere. */
export function allowedOn(v: CompanyView, tab: PortalTab): CompanyView["allowed"] {
  if (tab === "admin") return v.allowed;
  const mine = new Set(managedProjects(v).flatMap((p) => p.teams.map((t) => t.id)));
  return v.allowed.filter((a) => a.guildId !== null && mine.has(a.guildId));
}
