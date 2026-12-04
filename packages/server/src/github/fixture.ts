import type { CiFailure } from "@reporealm/shared";
import { cannedLatestDiff, cannedPullDiff, cannedPullFiles, DEMO_DIFF_REPO, DEMO_NOW, generateHistory, hashString, isDiffPath, REPOS, type HistoryCommit } from "@reporealm/shared";
import type { GhAccount, GhCommit, GhCommitAuthor, GhCommitChecks, GhDiff, GhIssue, GhPermission, GhPull, GhPullFile, GhRepo, GhTeam, GhTreeFile, GhUser, GitHubApi } from "./api.ts";

/**
 * A pretend GitHub organization, "crypt-keepers", for tests and for running the server
 * without a GitHub App (GITHUB_FIXTURE=1). It behaves like the App would: three teams (one
 * secret), four repositories (one shared by two teams), and a member in no team.
 */

/** A commit on a fixture repository: its author, changed files, and whether every check suite passed. */
export interface FixtureCommit {
  author: string | null;
  files: string[];
  green: boolean;
}

export interface FixtureOrg {
  installationId: number;
  account: GhAccount;
  users: GhUser[];
  /** GitHub accounts outside the organization: they can sign in and open an invite. */
  outsiders: GhUser[];
  teams: (GhTeam & { members: { login: string; role: "member" | "maintainer" }[]; repos: string[] })[];
  repos: (GhRepo & { files: GhTreeFile[]; issues: GhIssue[]; pulls: GhPull[]; checks: Record<number, number>; commits: Record<string, FixtureCommit>; /** Last submitted review by pull request. */ reviews: Record<number, number>; /** CODEOWNERS files by path. */ codeowners: Record<string, string>; /** The demo repository its files (and canned diffs) come from. */ demo?: string })[];
  /** Logins of the organization's owners (Realm admins). */
  owners: string[];
  /** Explicit permissions; team members otherwise read their teams' repositories. */
  permissions: Record<string, Record<string, GhPermission>>;
}

const user = (id: number, login: string, name: string): GhUser => ({ id, login, name, avatarUrl: null });
const files = (demo: string) => (REPOS[demo] ?? []).map((f) => ({ path: f.path, bytes: f.bytes, lastModified: f.lastModified }));

export function fixtureOrg(): FixtureOrg {
  const at = Date.UTC(2026, 10, 20);
  const issue = (repo: string, number: number, title: string, labels: string[], body = "", more: Partial<Pick<GhIssue, "assignees" | "milestone">> = {}): GhIssue => ({ number, title, state: "open", labels, body, url: `https://github.com/crypt-keepers/${repo}/issues/${number}`, updatedAt: at + number, assignees: [], milestone: null, ...more });
  const repo = (id: number, name: string, demo: string, issues: GhIssue[] = []) => ({ id, name, fullName: `crypt-keepers/${name}`, defaultBranch: "main", private: true, demo, files: files(demo), issues, pulls: [] as GhPull[], checks: {} as Record<number, number>, commits: {} as Record<string, FixtureCommit>, reviews: {} as Record<number, number>, codeowners: {} as Record<string, string> });
  /** A repository with a CODEOWNERS file, which is also in its tree. */
  const owned = (r: ReturnType<typeof repo>, path: string, text: string) => ({ ...r, codeowners: { [path]: text }, files: [...r.files, { path, bytes: text.length, lastModified: at }] });
  return {
    installationId: 4242,
    account: { id: 9001, login: "crypt-keepers", type: "Organization", name: "Crypt Keepers" },
    users: [user(101, "mira", "Mira Vance"), user(102, "tobias", "Tobias Hale"), user(103, "wren", "Wren Okoro"), user(104, "oskar", "Oskar Lind"), user(105, "pip", "Pip Moreau")],
    outsiders: [user(190, "nia", "Nia Frost")],
    teams: [
      { id: 501, slug: "web", name: "Web", privacy: "closed", members: [{ login: "mira", role: "maintainer" }, { login: "tobias", role: "member" }], repos: ["spellbook-web", "shared-runes"] },
      { id: 502, slug: "api", name: "API", privacy: "closed", members: [{ login: "wren", role: "maintainer" }, { login: "tobias", role: "member" }], repos: ["grimoire-api", "shared-runes"] },
      { id: 503, slug: "night-watch", name: "Night Watch", privacy: "secret", members: [{ login: "oskar", role: "maintainer" }], repos: ["warden"] },
    ],
    repos: [
      // Wren is listed first but can't read it, so Tobias is its Keeper.
      owned(repo(7001, "spellbook-web", "hollowmere-web", [
        // Mira's deadline in the Almanac (Requirement 36.4): assigned to her, in a milestone with a due date.
        issue("spellbook-web", 12, "Lantern flickers in Safari", ["bug", "area:src/components"], "", { assignees: ["mira"], milestone: { title: "Kiroween launch", dueOn: Date.UTC(2026, 11, 4, 22) } }),
        issue("spellbook-web", 15, "Cauldron button has no focus ring", ["good first issue", "size:S"], "The button in src/components/Cauldron.tsx loses its outline."),
      ]), "CODEOWNERS", "* @crypt-keepers/web @wren @tobias\n/docs/ @mira\n"),
      // Also assigned to Mira, who can't read grimoire-api: only Wren gets this deadline.
      repo(7002, "grimoire-api", "hollowmere-api", [issue("grimoire-api", 4, "Rate limit returns 500", ["help wanted", "size:M"], "", { assignees: ["wren", "mira"], milestone: { title: "API v2", dueOn: Date.UTC(2026, 11, 10, 17) } })]),
      repo(7003, "shared-runes", "hollowmere-infra"),
      repo(7004, "warden", "hollowmere-infra"),
    ],
    owners: ["tobias"],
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
    if (![...this.org.users, ...this.org.outsiders].some((u) => u.login === login)) throw new Error("bad_verification_code");
    return `fixture-token:${login}`;
  }

  private byToken(token: string): GhUser {
    const login = token.startsWith("fixture-token:") ? token.slice(14) : "";
    const u = [...this.org.users, ...this.org.outsiders].find((x) => x.login === login);
    if (!u) throw new Error("Bad credentials");
    return u;
  }

  async user(token: string): Promise<GhUser> {
    return { ...this.byToken(token) };
  }

  async userInstallations(token: string): Promise<{ id: number; account: GhAccount }[]> {
    const u = this.byToken(token);
    if (this.org.outsiders.some((x) => x.id === u.id)) return [];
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
    return this.org.users.map((u) => ({ ...u, admin: this.org.owners.includes(u.login) }));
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
    return this.org.repos.filter((r) => t?.repos.includes(r.name)).map((r) => ({ id: r.id, name: r.name, fullName: r.fullName, defaultBranch: r.defaultBranch, private: r.private }));
  }

  async installationRepos(installationId: number): Promise<GhRepo[]> {
    this.check(installationId);
    return this.org.repos.map((r) => ({ id: r.id, name: r.name, fullName: r.fullName, defaultBranch: r.defaultBranch, private: r.private }));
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
    return { sha: treeSha(r.files), files: r.files.map((f) => ({ ...f })) };
  }

  async codeowners(installationId: number, repo: GhRepo, path: string): Promise<string | null> {
    const r = this.repoOf(installationId, repo);
    return r.files.some((f) => f.path === path) ? (r.codeowners[path] ?? null) : null;
  }

  /**
   * A recorded default-branch history (History_Replay): 14 commits going back about four
   * weeks whose file lists grow, ending at the current tree. Deterministic from the files.
   */
  history(installationId: number, repo: GhRepo): HistoryCommit[] {
    const r = this.repoOf(installationId, repo);
    return generateHistory({ repo: r.name, files: r.files, now: DEMO_NOW, count: 14, headSha: treeSha(r.files) });
  }

  async commits(installationId: number, repo: GhRepo, limit = 100): Promise<GhCommit[]> {
    return this.history(installationId, repo)
      .slice(0, Math.max(0, limit))
      .map((c) => ({ sha: c.sha, date: c.date, message: c.message }));
  }

  async treeAt(installationId: number, repo: GhRepo, sha: string): Promise<GhTreeFile[] | null> {
    const c = this.history(installationId, repo).find((x) => x.sha === sha);
    return c ? c.files.map((f) => ({ ...f })) : null;
  }

  private repoOf(installationId: number, repo: GhRepo) {
    this.check(installationId);
    const r = this.org.repos.find((x) => x.id === repo.id);
    if (!r) throw new Error("Not Found");
    return r;
  }

  async openIssues(installationId: number, repo: GhRepo): Promise<GhIssue[]> {
    return this.repoOf(installationId, repo)
      .issues.filter((i) => i.state === "open")
      .map((i) => ({ ...i, labels: [...i.labels], assignees: [...i.assignees], milestone: i.milestone ? { ...i.milestone } : null }));
  }

  async openPulls(installationId: number, repo: GhRepo): Promise<GhPull[]> {
    return this.repoOf(installationId, repo).pulls.filter((p) => p.state === "open").map((p) => ({ ...p }));
  }

  async lastReview(installationId: number, repo: GhRepo, pr: number): Promise<number | null> {
    return this.repoOf(installationId, repo).reviews[pr] ?? null;
  }

  async failedChecks(installationId: number, repo: GhRepo, suiteId: number): Promise<number> {
    return this.repoOf(installationId, repo).checks[suiteId] ?? 0;
  }

  /** Failures the fixture's CI reported, by suite id (tests set them). */
  ciFailuresBySuite: Record<number, CiFailure[]> = {};

  async ciFailures(_installationId: number, _repo: GhRepo, suiteId: number): Promise<CiFailure[]> {
    return (this.ciFailuresBySuite[suiteId] ?? []).map((f) => ({ ...f }));
  }

  async commitChecks(installationId: number, repo: GhRepo, sha: string): Promise<GhCommitChecks> {
    const c = this.repoOf(installationId, repo).commits[sha];
    if (!c?.green) return { green: false, authorLogin: null, changedFiles: [] };
    return { green: true, authorLogin: c.author, changedFiles: [...c.files] };
  }

  async commitAuthor(installationId: number, repo: GhRepo, sha: string): Promise<GhCommitAuthor | null> {
    const r = this.repoOf(installationId, repo);
    const c = r.commits[sha];
    const heads = r.pulls.filter((p) => p.state === "open" && p.headSha === sha);
    if (!c && heads.length === 0) return null;
    return { login: c?.author ?? null, openPrAuthors: heads.flatMap((p) => (p.author ? [p.author] : [])) };
  }

  /**
   * Canned Diff_View data (Requirement 33): repositories built from `hollowmere-web`
   * (spellbook-web) have PR #42 with six changed files, one binary and one over the size cap;
   * every file of every repository has a latest change. Any other PR is "Not Found".
   */
  async pullFiles(installationId: number, repo: GhRepo, pr: number): Promise<GhPullFile[]> {
    const r = this.repoOf(installationId, repo);
    const files = r.demo === DEMO_DIFF_REPO ? cannedPullFiles(pr) : null;
    if (!files) throw Object.assign(new Error("Not Found"), { status: 404 });
    return files.map((f) => ({ ...f }));
  }

  async diff(installationId: number, repo: GhRepo, target: { pr?: number; path: string }): Promise<GhDiff | null> {
    const r = this.repoOf(installationId, repo);
    if (!isDiffPath(target.path)) throw new Error("invalid diff path");
    const anchor = `#diff-${(hashString(target.path) >>> 0).toString(16)}`;
    if (target.pr !== undefined) {
      if (r.demo !== DEMO_DIFF_REPO || !cannedPullFiles(target.pr)) throw Object.assign(new Error("Not Found"), { status: 404 });
      const d = cannedPullDiff(target.pr, target.path);
      return d ? { text: d.text, url: `https://github.com/${r.fullName}/pull/${target.pr}/files${anchor}`, truncated: d.truncated, binary: d.binary } : null;
    }
    const d = cannedLatestDiff(r.demo ?? r.name, r.files, target.path);
    return d ? { text: d.text, url: `https://github.com/${r.fullName}/commit/${d.sha}${anchor}`, truncated: d.truncated, binary: d.binary, head: d.sha } : null;
  }
}

/** A fixture tree's commit SHA: changes whenever its files do. */
function treeSha(files: GhTreeFile[]): string {
  return (hashString(JSON.stringify(files)) >>> 0).toString(16).padStart(8, "0").repeat(5);
}
