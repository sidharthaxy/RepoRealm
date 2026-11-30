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
}

export interface GhPull {
  number: number;
  title: string;
  state: "open" | "closed" | "merged";
  baseRef: string;
  headSha: string;
  url: string;
  updatedAt: number;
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
  /** Open issues (pull requests excluded). */
  openIssues(installationId: number, repo: GhRepo): Promise<GhIssue[]>;
  openPulls(installationId: number, repo: GhRepo): Promise<GhPull[]>;
  /** Failed check runs in a check suite (Merge_Lich HP without Test_Runs). */
  failedChecks(installationId: number, repo: GhRepo, suiteId: number): Promise<number>;
  /**
   * A commit's checks and what it changed (Loot_Buffs, Requirement 30.1). `green` when every
   * check suite that ran completed with success, neutral, or skipped.
   */
  commitChecks(installationId: number, repo: GhRepo, sha: string): Promise<GhCommitChecks>;
}

export interface GhCommitChecks {
  green: boolean;
  /** The commit author's GitHub login, when GitHub links the commit to an account. */
  authorLogin: string | null;
  /** Repository-relative paths the commit changed. */
  changedFiles: string[];
}

export const READ_LEVELS: ReadonlySet<GhPermission> = new Set(["admin", "maintain", "write", "triage", "read"]);
