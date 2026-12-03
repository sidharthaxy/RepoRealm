/**
 * The Keeper of a Crypt (Requirement 50): the one Player who looks after a repository. A label
 * and someone to ask, never a permission: nothing here is read by `canEnter` (Property 21).
 */

/** Where GitHub looks for a CODEOWNERS file, in its order: the first that exists counts. */
export const CODEOWNERS_PATHS = [".github/CODEOWNERS", "CODEOWNERS", "docs/CODEOWNERS"] as const;
export type CodeownersPath = (typeof CODEOWNERS_PATHS)[number];

/** How a Keeper was chosen. A manual choice survives re-syncs until it is cleared. */
export type KeeperSetBy = "codeowners" | "team" | "manual";

/** A member of the Realm who can read the repository. */
export interface KeeperMember {
  id: string;
  /** GitHub login. */
  login: string;
}

/** A GitHub team that can read the repository, with the Player ids of its maintainers. */
export interface KeeperTeam {
  slug: string;
  maintainers: readonly string[];
}

export interface KeeperChoice {
  playerId: string;
  by: Exclude<KeeperSetBy, "manual">;
}

/** The CODEOWNERS file GitHub would use for a file tree, if it has one. */
export function codeownersPath(files: readonly { path: string }[]): CodeownersPath | null {
  const paths = new Set(files.map((f) => f.path));
  return CODEOWNERS_PATHS.find((p) => paths.has(p)) ?? null;
}

/**
 * The users (GitHub logins, in order, without `@`) who own `*` in a CODEOWNERS file. As on
 * GitHub, the last matching line wins; teams (`@org/team`) and email addresses aren't users.
 */
export function starOwners(codeowners: string): string[] {
  let owners: string[] = [];
  for (const raw of codeowners.split(/\r?\n/)) {
    const [pattern, ...rest] = raw.replace(/(^|\s)#.*$/, "").trim().split(/\s+/);
    if (pattern !== "*") continue;
    owners = rest.flatMap((o) => (/^@[A-Za-z0-9][A-Za-z0-9_-]*$/.test(o) ? [o.slice(1)] : []));
  }
  return [...new Set(owners)];
}

/**
 * Everyone who could be the Keeper by default, best first (Requirement 50.1): the `*` owners in
 * CODEOWNERS order, then maintainers of teams that can read the repository (by team, then
 * login). Only `members` are ever named. Same input, same answer.
 */
export function keeperCandidates(codeowners: string | null, members: readonly KeeperMember[], teams: readonly KeeperTeam[]): KeeperChoice[] {
  const byLogin = new Map(members.map((m) => [m.login.toLowerCase(), m]));
  const byId = new Map(members.map((m) => [m.id, m]));
  const out = new Map<string, KeeperChoice>();
  const add = (m: KeeperMember | undefined, by: KeeperChoice["by"]) => m && !out.has(m.id) && out.set(m.id, { playerId: m.id, by });
  for (const login of starOwners(codeowners ?? "")) add(byLogin.get(login.toLowerCase()), "codeowners");
  const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  for (const t of [...teams].sort((a, b) => order(a.slug, b.slug)))
    for (const m of t.maintainers.flatMap((id) => byId.get(id) ?? []).sort((a, b) => order(a.login.toLowerCase(), b.login.toLowerCase()))) add(m, "team");
  return [...out.values()];
}

/** The default Keeper of a repository, or null when nobody fits. `members`: Realm members who can read it. */
export function defaultKeeper(codeowners: string | null, members: readonly KeeperMember[], teams: readonly KeeperTeam[]): KeeperChoice | null {
  return keeperCandidates(codeowners, members, teams)[0] ?? null;
}
