import type { CompanyView } from "@reporealm/shared";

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
