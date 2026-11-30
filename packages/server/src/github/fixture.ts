import { DEMO_NOW, hashString, REPOS } from "@reporealm/shared";
import type { GhAccount, GhPermission, GhRepo, GhTeam, GhTreeFile, GhUser, GitHubApi } from "./api.ts";

/**
 * A pretend GitHub organization, "crypt-keepers", for tests and for running the server
 * without a GitHub App (GITHUB_FIXTURE=1). It behaves like the App would: three teams (one
 * secret), four repositories (one shared by two teams), and a member in no team.
 */

export interface FixtureOrg {
  installationId: number;
  account: GhAccount;
  users: GhUser[];
  teams: (GhTeam & { members: { login: string; role: "member" | "maintainer" }[]; repos: string[] })[];
  repos: (GhRepo & { files: GhTreeFile[] })[];
  /** Explicit permissions; team members otherwise read their teams' repositories. */
  permissions: Record<string, Record<string, GhPermission>>;
}

const user = (id: number, login: string, name: string): GhUser => ({ id, login, name, avatarUrl: null });
const files = (demo: string) => (REPOS[demo] ?? []).map((f) => ({ path: f.path, bytes: f.bytes, lastModified: f.lastModified }));

export function fixtureOrg(): FixtureOrg {
  const repo = (id: number, name: string, demo: string) => ({ id, name, fullName: `crypt-keepers/${name}`, defaultBranch: "main", private: true, files: files(demo) });
  return {
    installationId: 4242,
    account: { id: 9001, login: "crypt-keepers", type: "Organization", name: "Crypt Keepers" },
    users: [user(101, "mira", "Mira Vance"), user(102, "tobias", "Tobias Hale"), user(103, "wren", "Wren Okoro"), user(104, "oskar", "Oskar Lind"), user(105, "pip", "Pip Moreau")],
    teams: [
      { id: 501, slug: "web", name: "Web", privacy: "closed", members: [{ login: "mira", role: "maintainer" }, { login: "tobias", role: "member" }], repos: ["spellbook-web", "shared-runes"] },
      { id: 502, slug: "api", name: "API", privacy: "closed", members: [{ login: "wren", role: "maintainer" }, { login: "tobias", role: "member" }], repos: ["grimoire-api", "shared-runes"] },
      { id: 503, slug: "night-watch", name: "Night Watch", privacy: "secret", members: [{ login: "oskar", role: "maintainer" }], repos: ["warden"] },
    ],
    repos: [repo(7001, "spellbook-web", "hollowmere-web"), repo(7002, "grimoire-api", "hollowmere-api"), repo(7003, "shared-runes", "hollowmere-infra"), repo(7004, "warden", "hollowmere-infra")],
    permissions: {},
  };
}

export class FixtureGitHub implements GitHubApi {
  readonly kind = "fixture" as const;
  /** The login the next sign-in uses when the URL doesn't name one. */
  defaultLogin = "mira";

  constructor(
    readonly org: FixtureOrg = fixtureOrg(),
    private serverUrl = "http://localhost:8787",
  ) {}

  installUrl(): string {
    return "https://github.com/apps/reporealm-fixture/installations/new";
  }

  /** No GitHub page: go straight back to the callback with a code naming the user. */
  authorizeUrl(state: string, redirectUri: string): string {
    const u = new URL(redirectUri, this.serverUrl);
    u.searchParams.set("code", `fixture:${this.defaultLogin}`);
    u.searchParams.set("state", state);
    return u.toString();
  }

  async exchangeCode(code: string): Promise<string> {
    if (!code.startsWith("fixture:")) throw new Error("bad_verification_code");
    const login = code.slice(8);
    if (!this.org.users.some((u) => u.login === login)) throw new Error("bad_verification_code");
    return `fixture-token:${login}`;
  }

  private byToken(token: string): GhUser {
    const login = token.startsWith("fixture-token:") ? token.slice(14) : "";
    const u = this.org.users.find((x) => x.login === login);
    if (!u) throw new Error("Bad credentials");
    return u;
  }

  async user(token: string): Promise<GhUser> {
    return { ...this.byToken(token) };
  }

  async userInstallations(token: string): Promise<{ id: number; account: GhAccount }[]> {
    this.byToken(token);
    return [{ id: this.org.installationId, account: { ...this.org.account } }];
  }

  private check(installationId: number): void {
    if (installationId !== this.org.installationId) throw new Error("Not Found");
  }

  async installation(installationId: number): Promise<{ id: number; account: GhAccount }> {
    this.check(installationId);
    return { id: installationId, account: { ...this.org.account } };
  }

  async members(installationId: number): Promise<GhUser[]> {
    this.check(installationId);
    return this.org.users.map((u) => ({ ...u }));
  }

  async teams(installationId: number): Promise<GhTeam[]> {
    this.check(installationId);
    return this.org.teams.map(({ id, slug, name, privacy }) => ({ id, slug, name, privacy }));
  }

  async teamMembers(installationId: number, _org: string, slug: string): Promise<{ user: GhUser; role: "member" | "maintainer" }[]> {
    this.check(installationId);
    const t = this.org.teams.find((x) => x.slug === slug);
    return (t?.members ?? []).flatMap((m) => {
      const u = this.org.users.find((x) => x.login === m.login);
      return u ? [{ user: { ...u }, role: m.role }] : [];
    });
  }

  async teamRepos(installationId: number, _org: string, slug: string): Promise<GhRepo[]> {
    this.check(installationId);
    const t = this.org.teams.find((x) => x.slug === slug);
    return this.org.repos.filter((r) => t?.repos.includes(r.name)).map(({ files: _f, ...r }) => r);
  }

  async installationRepos(installationId: number): Promise<GhRepo[]> {
    this.check(installationId);
    return this.org.repos.map(({ files: _f, ...r }) => r);
  }

  async permission(installationId: number, repo: GhRepo, login: string): Promise<GhPermission> {
    this.check(installationId);
    const explicit = this.org.permissions[login]?.[repo.name];
    if (explicit) return explicit;
    const viaTeam = this.org.teams.some((t) => t.repos.includes(repo.name) && t.members.some((m) => m.login === login));
    return viaTeam ? "write" : "none";
  }

  async tree(installationId: number, repo: GhRepo): Promise<{ sha: string; files: GhTreeFile[] }> {
    this.check(installationId);
    const r = this.org.repos.find((x) => x.id === repo.id);
    if (!r) throw new Error("Not Found");
    const sha = (hashString(JSON.stringify(r.files)) >>> 0).toString(16).padStart(8, "0").repeat(5);
    return { sha, files: r.files.map((f) => ({ ...f })) };
  }
}

/** The time the fixture's file trees were "read". */
export const FIXTURE_NOW = DEMO_NOW;
