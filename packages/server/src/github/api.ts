import type { CiFailure } from "@reporealm/shared";
import type { CodeownersPath } from "@reporealm/shared";

/**
 * Everything RepoRealm asks of GitHub, read-only (architecture rule 6). Two implementations:
 * the GitHub App over Octokit, and a fixture organization for tests and offline development.
 */

export interface GhAccount {
  id: number;
  login: string;
  type: "Organization" | "User";
  name: string | null;
}

export interface GhUser {
  id: number;
  login: string;
  name: string | null;
  avatarUrl: string | null;
  /** In a member list: an owner of the organization (a Realm admin, Requirement 50.2). */
  admin?: boolean;
}

export interface GhTeam {
  id: number;
  slug: string;
  name: string;
  privacy: "closed" | "secret";
}

export interface GhRepo {
  id: number;
  name: string;
  fullName: string;
  defaultBranch: string;
  private: boolean;
}

export interface GhTreeFile {
  path: string;
  bytes: number;
  /** Epoch ms of the last commit touching the file (0 when older than the history window). */
  lastModified: number;
}

export interface GhIssue {
  number: number;
  title: string;
  state: "open" | "closed";
  labels: string[];
  body: string;
  url: string;
  /** Epoch ms. */
  updatedAt: number;
  closedBy?: string;
  closedAt?: number;
  /** GitHub logins it is assigned to. */
  assignees: string[];
  /** Its milestone; `dueOn` in epoch ms, null when the milestone has no due date. */
  milestone: { title: string; dueOn: number | null } | null;
}

export interface GhPull {
  number: number;
  title: string;
  state: "open" | "closed" | "merged";
  baseRef: string;
  headSha: string;
  url: string;
  updatedAt: number;
  createdAt?: number;
  draft?: boolean;
  /** GitHub login of who opened it. */
  author?: string;
}

export type GhPermission = "admin" | "maintain" | "write" | "triage" | "read" | "none";

export interface GitHubApi {
  readonly kind: "app" | "fixture";
  /** Where people install the App. */
  installUrl(): string;

  /* Sign-in (user authorization). The user-to-server token is used once and dropped (Requirement 1.5). */
  authorizeUrl(state: string, redirectUri: string): string;
  exchangeCode(code: string, redirectUri: string): Promise<string>;
  user(userToken: string): Promise<GhUser>;
  userInstallations(userToken: string): Promise<{ id: number; account: GhAccount }[]>;

  /* Installation calls (as the App). */
  installation(installationId: number): Promise<{ id: number; account: GhAccount }>;
  members(installationId: number, account: GhAccount): Promise<GhUser[]>;
  teams(installationId: number, org: string): Promise<GhTeam[]>;
  teamMembers(installationId: number, org: string, teamSlug: string): Promise<{ user: GhUser; role: "member" | "maintainer" }[]>;
  teamRepos(installationId: number, org: string, teamSlug: string): Promise<GhRepo[]>;
  installationRepos(installationId: number): Promise<GhRepo[]>;
  permission(installationId: number, repo: GhRepo, login: string): Promise<GhPermission>;
  /** The default branch's file tree with sizes and last-modified times. */
  tree(installationId: number, repo: GhRepo): Promise<{ sha: string; files: GhTreeFile[] }>;
  /** A CODEOWNERS file on the default branch, or null when it isn't there (Requirement 50.1). */
  codeowners(installationId: number, repo: GhRepo, path: CodeownersPath): Promise<string | null>;
  /** Open issues (pull requests excluded). */
  openIssues(installationId: number, repo: GhRepo): Promise<GhIssue[]>;
  openPulls(installationId: number, repo: GhRepo): Promise<GhPull[]>;
  /** When a review was last submitted on a pull request (epoch ms), or null for never (Requirement 43.1). */
  lastReview(installationId: number, repo: GhRepo, pr: number): Promise<number | null>;
  /** Failed check runs in a check suite (Merge_Lich HP without Test_Runs). */
  failedChecks(installationId: number, repo: GhRepo, suiteId: number): Promise<number>;
  /** The failed check runs of a suite and their failure annotations (Requirement 64.5). */
  ciFailures(installationId: number, repo: GhRepo, suiteId: number): Promise<CiFailure[]>;
  /**
   * A commit's checks and what it changed (Loot_Buffs, Requirement 30.1). `green` when every
   * check suite that ran completed with success, neutral, or skipped.
   */
  commitChecks(installationId: number, repo: GhRepo, sha: string): Promise<GhCommitChecks>;
  /**
   * Who may claim a commit (MCP `apply_commit_damage`): its author's login, and the authors of
   * open pull requests whose head it is. Null when GitHub doesn't know the commit.
   */
  commitAuthor(installationId: number, repo: GhRepo, sha: string): Promise<GhCommitAuthor | null>;
  /** History_Replay (Requirement 34.1): the default branch's latest commits, newest first, from the Repo_Mirror. */
  commits(installationId: number, repo: GhRepo, limit?: number): Promise<GhCommit[]>;
  /**
   * The file tree at a default-branch commit (Requirement 34.2): sizes from the trees API at
   * that commit, last-modified times from the Repo_Mirror's history up to it. Null when the
   * commit isn't on the default branch.
   */
  treeAt(installationId: number, repo: GhRepo, sha: string): Promise<GhTreeFile[] | null>;
  /** Diff_View (Requirement 33): the files a pull request changes, at most PULL_FILES_MAX. */
  pullFiles(installationId: number, repo: GhRepo, pr: number): Promise<GhPullFile[]>;
  /**
   * One file's unified diff (Requirement 33.1, 33.2, 33.5): against the pull request's merge
   * base with the default branch, or the latest default-branch commit that changed it, computed
   * in the Repo_Mirror. Capped at 2,000 lines and 256 KB (`truncated`); a binary file comes
   * back with `binary` and no text. Null when the PR doesn't change the file or no commit did.
   * `path` must pass `isDiffPath` (anything else is refused before git sees it).
   */
  diff(installationId: number, repo: GhRepo, target: { pr?: number; path: string }): Promise<GhDiff | null>;
}

export interface GhPullFile {
  path: string;
  status: "added" | "removed" | "modified" | "renamed" | "copied" | "changed" | "unchanged";
  additions: number;
  deletions: number;
}

export interface GhDiff {
  text: string;
  /** The pull request's files view or the commit on GitHub. */
  url: string;
  truncated: boolean;
  binary: boolean;
  /** The merge base (pull requests) or the commit's parent side; the head or the commit. */
  base?: string;
  head?: string;
}

export interface GhCommit {
  sha: string;
  /** Commit time, epoch ms. */
  date: number;
  /** The first line of the message. */
  message: string;
}

export interface GhCommitAuthor {
  /** The commit author's GitHub login, when GitHub links the commit to an account. */
  login: string | null;
  /** Authors of open pull requests whose head commit this is. */
  openPrAuthors: string[];
}

/** How long one GitHub call may take before it is abandoned, so it can't stall a Realm's Event_Queue. */
export const GITHUB_TIMEOUT_MS = 20_000;

/** Reject when `call` hasn't settled after `ms` (the call itself is abandoned, not cancelled). */
export function withTimeout<T>(call: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`GitHub call timed out after ${ms} ms: ${what}`)), ms);
  });
  return Promise.race([call, expired]).finally(() => clearTimeout(timer));
}

/**
 * The same GitHub API with every call (pagination, retries, and rate-limit waits included)
 * abandoned after `ms`, for use from a Realm's serial Event_Queue. `tree`, `commits`, `treeAt`, and `diff` are passed through:
 * its git steps stop after GIT_TIMEOUT_MS without output and its API call after GITHUB_TIMEOUT_MS.
 */
export function timedGitHub(gh: GitHubApi, ms = GITHUB_TIMEOUT_MS): GitHubApi {
  const t = <T>(what: string, call: Promise<T>) => withTimeout(call, ms, what);
  return {
    kind: gh.kind,
    installUrl: () => gh.installUrl(),
    authorizeUrl: (state, redirectUri) => gh.authorizeUrl(state, redirectUri),
    exchangeCode: (code, redirectUri) => t("exchangeCode", gh.exchangeCode(code, redirectUri)),
    user: (token) => t("user", gh.user(token)),
    userInstallations: (token) => t("userInstallations", gh.userInstallations(token)),
    installation: (id) => t("installation", gh.installation(id)),
    members: (id, account) => t("members", gh.members(id, account)),
    teams: (id, org) => t("teams", gh.teams(id, org)),
    teamMembers: (id, org, slug) => t("teamMembers", gh.teamMembers(id, org, slug)),
    teamRepos: (id, org, slug) => t("teamRepos", gh.teamRepos(id, org, slug)),
    installationRepos: (id) => t("installationRepos", gh.installationRepos(id)),
    permission: (id, repo, login) => t("permission", gh.permission(id, repo, login)),
    tree: (id, repo) => gh.tree(id, repo),
    codeowners: (id, repo, path) => t("codeowners", gh.codeowners(id, repo, path)),
    openIssues: (id, repo) => t("openIssues", gh.openIssues(id, repo)),
    openPulls: (id, repo) => t("openPulls", gh.openPulls(id, repo)),
    lastReview: (id, repo, pr) => t("lastReview", gh.lastReview(id, repo, pr)),
    failedChecks: (id, repo, suiteId) => t("failedChecks", gh.failedChecks(id, repo, suiteId)),
    ciFailures: (id, repo, suiteId) => t("ciFailures", gh.ciFailures(id, repo, suiteId)),
    commitChecks: (id, repo, sha) => t("commitChecks", gh.commitChecks(id, repo, sha)),
    commitAuthor: (id, repo, sha) => t("commitAuthor", gh.commitAuthor(id, repo, sha)),
    // Like `tree`: git steps have their own no-output timeout, the API call its fetch timeout.
    commits: (id, repo, limit) => gh.commits(id, repo, limit),
    treeAt: (id, repo, sha) => gh.treeAt(id, repo, sha),
    pullFiles: (id, repo, pr) => t("pullFiles", gh.pullFiles(id, repo, pr)),
    diff: (id, repo, target) => gh.diff(id, repo, target),
  };
}

export interface GhCommitChecks {
  green: boolean;
  /** The commit author's GitHub login, when GitHub links the commit to an account. */
  authorLogin: string | null;
  /** Repository-relative paths the commit changed. */
  changedFiles: string[];
}

export const READ_LEVELS: ReadonlySet<GhPermission> = new Set(["admin", "maintain", "write", "triage", "read"]);
