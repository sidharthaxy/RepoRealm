import type { CiFailure } from "@reporealm/shared";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDiffPath, PULL_FILES_MAX, type CodeownersPath } from "@reporealm/shared";
import { App, Octokit } from "octokit";
import type { GitHubAppEnv } from "../env.ts";
import { GITHUB_TIMEOUT_MS, type GhAccount, type GhCommit, type GhCommitAuthor, type GhCommitChecks, type GhDiff, type GhIssue, type GhPermission, type GhPull, type GhPullFile, type GhRepo, type GhTeam, type GhTreeFile, type GhUser, type GitHubApi } from "./api.ts";
import { commitLog, lastModifiedTimes, latestDiff, prDiff, timesAt, type MirrorOptions } from "./mirror.ts";

/** `fetch` that gives up after GITHUB_TIMEOUT_MS, so one slow GitHub call can't stall a Realm's Event_Queue. */
function timedFetch(url: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> {
  const timeout = AbortSignal.timeout(GITHUB_TIMEOUT_MS);
  return fetch(url, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
}

const TimedOctokit = Octokit.defaults({ request: { fetch: timedFetch } });

/** The RepoRealm GitHub App. Every call is a read (architecture rule 6). */
export class AppGitHub implements GitHubApi {
  readonly kind = "app" as const;
  private app: App;
  /** One git command chain per mirror at a time (a push's fetch and a History_Replay can overlap). */
  private mirrorLocks = new Map<string, Promise<unknown>>();

  constructor(
    private cfg: GitHubAppEnv,
    private mirrorDir = join(tmpdir(), "reporealm-mirrors"),
  ) {
    // Every request (as the App, an installation, or a user) gives up after GITHUB_TIMEOUT_MS.
    this.app = new App({ appId: cfg.appId, privateKey: cfg.privateKey, oauth: { clientId: cfg.clientId, clientSecret: cfg.clientSecret }, Octokit: TimedOctokit });
  }

  installUrl(): string {
    return `https://github.com/apps/${encodeURIComponent(this.cfg.slug)}/installations/new`;
  }

  authorizeUrl(state: string, redirectUri: string): string {
    const u = new URL("https://github.com/login/oauth/authorize");
    u.searchParams.set("client_id", this.cfg.clientId);
    u.searchParams.set("redirect_uri", redirectUri);
    u.searchParams.set("state", state);
    u.searchParams.set("allow_signup", "true");
    return u.toString();
  }

  async exchangeCode(code: string, redirectUri: string): Promise<string> {
    const { authentication } = await this.app.oauth.createToken({ code, redirectUrl: redirectUri });
    return authentication.token;
  }

  async user(userToken: string): Promise<GhUser> {
    const { data } = await new TimedOctokit({ auth: userToken }).rest.users.getAuthenticated();
    return { id: data.id, login: data.login, name: data.name ?? null, avatarUrl: data.avatar_url ?? null };
  }

  async userInstallations(userToken: string): Promise<{ id: number; account: GhAccount }[]> {
    const kit = new TimedOctokit({ auth: userToken });
    const list = await kit.paginate(kit.rest.apps.listInstallationsForAuthenticatedUser, { per_page: 100 });
    return list.flatMap((i) => (i.account && "login" in i.account ? [{ id: i.id, account: account(i.account) }] : []));
  }

  private kit(installationId: number): Promise<Octokit> {
    return this.app.getInstallationOctokit(installationId) as Promise<Octokit>;
  }

  async installation(installationId: number): Promise<{ id: number; account: GhAccount }> {
    const { data } = await this.app.octokit.rest.apps.getInstallation({ installation_id: installationId });
    if (!data.account || !("login" in data.account)) throw new Error("installation has no account");
    return { id: data.id, account: account(data.account) };
  }

  async members(installationId: number, acct: GhAccount): Promise<GhUser[]> {
    const kit = await this.kit(installationId);
    if (acct.type === "User") {
      const { data } = await kit.rest.users.getByUsername({ username: acct.login });
      return [{ id: data.id, login: data.login, name: data.name ?? null, avatarUrl: data.avatar_url ?? null, admin: true }];
    }
    const list = await kit.paginate(kit.rest.orgs.listMembers, { org: acct.login, per_page: 100 });
    const owners = new Set((await kit.paginate(kit.rest.orgs.listMembers, { org: acct.login, role: "admin", per_page: 100 })).map((m) => m.id));
    return list.map((m) => ({ id: m.id, login: m.login, name: null, avatarUrl: m.avatar_url ?? null, admin: owners.has(m.id) }));
  }

  async teams(installationId: number, org: string): Promise<GhTeam[]> {
    const kit = await this.kit(installationId);
    const list = await kit.paginate(kit.rest.teams.list, { org, per_page: 100 });
    return list.map((t) => ({ id: t.id, slug: t.slug, name: t.name, privacy: t.privacy === "secret" ? "secret" : "closed" }));
  }

  async teamMembers(installationId: number, org: string, teamSlug: string): Promise<{ user: GhUser; role: "member" | "maintainer" }[]> {
    const kit = await this.kit(installationId);
    const out: { user: GhUser; role: "member" | "maintainer" }[] = [];
    for (const role of ["maintainer", "member"] as const) {
      const list = await kit.paginate(kit.rest.teams.listMembersInOrg, { org, team_slug: teamSlug, role, per_page: 100 });
      for (const m of list) if (!out.some((o) => o.user.id === m.id)) out.push({ user: { id: m.id, login: m.login, name: null, avatarUrl: m.avatar_url ?? null }, role });
    }
    return out;
  }

  async teamRepos(installationId: number, org: string, teamSlug: string): Promise<GhRepo[]> {
    const kit = await this.kit(installationId);
    const list = await kit.paginate(kit.rest.teams.listReposInOrg, { org, team_slug: teamSlug, per_page: 100 });
    return list.map(repo);
  }

  async installationRepos(installationId: number): Promise<GhRepo[]> {
    const kit = await this.kit(installationId);
    const list = await kit.paginate(kit.rest.apps.listReposAccessibleToInstallation, { per_page: 100 });
    return list.map(repo);
  }

  async permission(installationId: number, r: GhRepo, login: string): Promise<GhPermission> {
    const kit = await this.kit(installationId);
    const [owner, name] = r.fullName.split("/") as [string, string];
    try {
      const { data } = await kit.rest.repos.getCollaboratorPermissionLevel({ owner, repo: name, username: login });
      const role = (data.role_name ?? data.permission) as string;
      return (["admin", "maintain", "write", "triage", "read"].includes(role) ? role : "none") as GhPermission;
    } catch (err) {
      if ((err as { status?: number }).status === 404) return "none";
      throw err;
    }
  }

  async tree(installationId: number, r: GhRepo): Promise<{ sha: string; files: GhTreeFile[] }> {
    const kit = await this.kit(installationId);
    const [owner, name] = r.fullName.split("/") as [string, string];
    const { token } = (await kit.auth({ type: "installation" })) as { token: string };
    // Commit times from a blobless mirror; paths and sizes from one trees call.
    const { sha, times } = await this.inMirror(r, () => lastModifiedTimes({ dir: this.mirrorDir, fullName: r.fullName, branch: r.defaultBranch, token }));
    const { data } = await kit.rest.git.getTree({ owner, repo: name, tree_sha: sha, recursive: "true" });
    const files = data.tree.filter((e) => e.type === "blob" && e.path).map((e) => ({ path: e.path!, bytes: e.size ?? 0, lastModified: times.get(e.path!) ?? 0 }));
    return { sha, files };
  }

  private inMirror<T>(r: GhRepo, run: () => Promise<T>): Promise<T> {
    const prev = this.mirrorLocks.get(r.fullName) ?? Promise.resolve();
    const next = prev.then(run, run);
    const tail = next.catch(() => undefined);
    this.mirrorLocks.set(r.fullName, tail);
    void tail.then(() => {
      if (this.mirrorLocks.get(r.fullName) === tail) this.mirrorLocks.delete(r.fullName);
    });
    return next;
  }

  private async mirrorOpts(installationId: number, r: GhRepo): Promise<{ kit: Octokit; opts: MirrorOptions }> {
    const kit = await this.kit(installationId);
    const { token } = (await kit.auth({ type: "installation" })) as { token: string };
    return { kit, opts: { dir: this.mirrorDir, fullName: r.fullName, branch: r.defaultBranch, token } };
  }

  async commits(installationId: number, r: GhRepo, limit = 100): Promise<GhCommit[]> {
    const { opts } = await this.mirrorOpts(installationId, r);
    return this.inMirror(r, () => commitLog({ ...opts, limit }));
  }

  async treeAt(installationId: number, r: GhRepo, sha: string): Promise<GhTreeFile[] | null> {
    const { kit, opts } = await this.mirrorOpts(installationId, r);
    const [owner, name] = r.fullName.split("/") as [string, string];
    // Commit times up to that commit from the mirror; paths and sizes from one trees call at it.
    const times = await this.inMirror(r, () => timesAt({ ...opts, sha }));
    if (!times) return null;
    const { data } = await kit.rest.git.getTree({ owner, repo: name, tree_sha: sha, recursive: "true" });
    return data.tree.filter((e) => e.type === "blob" && e.path).map((e) => ({ path: e.path!, bytes: e.size ?? 0, lastModified: times.get(e.path!) ?? 0 }));
  }

  async pullFiles(installationId: number, r: GhRepo, pr: number): Promise<GhPullFile[]> {
    const kit = await this.kit(installationId);
    const [owner, name] = r.fullName.split("/") as [string, string];
    const out: GhPullFile[] = [];
    for await (const { data } of kit.paginate.iterator(kit.rest.pulls.listFiles, { owner, repo: name, pull_number: pr, per_page: 100 })) {
      for (const f of data) {
        out.push({ path: f.filename, status: f.status, additions: f.additions, deletions: f.deletions });
        if (out.length >= PULL_FILES_MAX) return out;
      }
    }
    return out;
  }

  async diff(installationId: number, r: GhRepo, target: { pr?: number; path: string }): Promise<GhDiff | null> {
    // Refused before git (or GitHub) sees it.
    if (!isDiffPath(target.path)) throw new Error("invalid diff path");
    const { opts } = await this.mirrorOpts(installationId, r);
    const { pr, path } = target;
    const d = await this.inMirror(r, () => (pr !== undefined ? prDiff({ ...opts, pr, path }) : latestDiff({ ...opts, path })));
    if (!d) return null;
    // GitHub anchors each file of a diff page at the SHA-256 of its path.
    const anchor = `#diff-${createHash("sha256").update(path).digest("hex")}`;
    const url = pr !== undefined ? `https://github.com/${r.fullName}/pull/${pr}/files${anchor}` : `https://github.com/${r.fullName}/commit/${d.head}${anchor}`;
    return { text: d.text, url, truncated: d.truncated, binary: d.binary, ...(d.base ? { base: d.base } : {}), head: d.head };
  }

  async codeowners(installationId: number, r: GhRepo, path: CodeownersPath): Promise<string | null> {
    const kit = await this.kit(installationId);
    const [owner, name] = r.fullName.split("/") as [string, string];
    try {
      const { data } = await kit.rest.repos.getContent({ owner, repo: name, path, ref: r.defaultBranch });
      if (Array.isArray(data) || data.type !== "file" || !("content" in data)) return null;
      return Buffer.from(data.content, "base64").toString("utf8");
    } catch (err) {
      if ((err as { status?: number }).status === 404) return null;
      throw err;
    }
  }

  async openIssues(installationId: number, r: GhRepo): Promise<GhIssue[]> {
    const kit = await this.kit(installationId);
    const [owner, name] = r.fullName.split("/") as [string, string];
    const list = await kit.paginate(kit.rest.issues.listForRepo, { owner, repo: name, state: "open", per_page: 100 });
    // The issues API also lists pull requests; those are Merge Liches, not Gremlins.
    return list.filter((i) => !i.pull_request).map((i) => issueFrom(i as Parameters<typeof issueFrom>[0]));
  }

  async openPulls(installationId: number, r: GhRepo): Promise<GhPull[]> {
    const kit = await this.kit(installationId);
    const [owner, name] = r.fullName.split("/") as [string, string];
    const list = await kit.paginate(kit.rest.pulls.list, { owner, repo: name, state: "open", per_page: 100 });
    return list.map((p) => pullFrom(p as Parameters<typeof pullFrom>[0]));
  }

  async lastReview(installationId: number, r: GhRepo, pr: number): Promise<number | null> {
    const kit = await this.kit(installationId);
    const [owner, name] = r.fullName.split("/") as [string, string];
    const list = await kit.paginate(kit.rest.pulls.listReviews, { owner, repo: name, pull_number: pr, per_page: 100 });
    const at = list.flatMap((x) => (x.submitted_at ? [Date.parse(x.submitted_at)] : []));
    return at.length ? Math.max(...at) : null;
  }

  async failedChecks(installationId: number, r: GhRepo, suiteId: number): Promise<number> {
    const kit = await this.kit(installationId);
    const [owner, name] = r.fullName.split("/") as [string, string];
    const runs = await kit.paginate(kit.rest.checks.listForSuite, { owner, repo: name, check_suite_id: suiteId, per_page: 100 });
    return runs.filter((c) => c.conclusion === "failure" || c.conclusion === "timed_out").length;
  }

  async ciFailures(installationId: number, r: GhRepo, suiteId: number): Promise<CiFailure[]> {
    const kit = await this.kit(installationId);
    const [owner, name] = r.fullName.split("/") as [string, string];
    const runs = await kit.paginate(kit.rest.checks.listForSuite, { owner, repo: name, check_suite_id: suiteId, per_page: 100 });
    const out: CiFailure[] = [];
    // A few failed checks and a page of annotations each: enough for a Crypt, few calls.
    for (const c of runs.filter((x) => x.conclusion === "failure" || x.conclusion === "timed_out").slice(0, 8)) {
      const { data } = await kit.rest.checks.listAnnotations({ owner, repo: name, check_run_id: c.id, per_page: 50 });
      const failing = data.filter((a) => a.annotation_level === "failure");
      if (failing.length === 0) out.push({ check: c.name, path: null, title: c.output?.title ?? "", message: c.output?.summary ?? `${c.name} failed.` });
      for (const a of failing) out.push({ check: c.name, path: a.path && a.path !== ".github" ? a.path : null, title: a.title ?? "", message: a.message ?? "" });
    }
    return out;
  }

  async commitChecks(installationId: number, r: GhRepo, sha: string): Promise<GhCommitChecks> {
    const kit = await this.kit(installationId);
    const [owner, name] = r.fullName.split("/") as [string, string];
    const suites = await kit.paginate(kit.rest.checks.listSuitesForRef, { owner, repo: name, ref: sha, per_page: 100 });
    // Apps that never create a check run leave an empty suite queued forever; only suites that ran count.
    const ran = suites.filter((s) => (s.latest_check_runs_count ?? 0) > 0);
    const green = ran.length > 0 && ran.every((s) => s.status === "completed" && GREEN_CONCLUSIONS.has(s.conclusion ?? ""));
    if (!green) return { green: false, authorLogin: null, changedFiles: [] };
    const { data } = await kit.rest.repos.getCommit({ owner, repo: name, ref: sha, per_page: 300 });
    return { green, authorLogin: data.author && "login" in data.author ? data.author.login : null, changedFiles: (data.files ?? []).map((f) => f.filename) };
  }

  async commitAuthor(installationId: number, r: GhRepo, sha: string): Promise<GhCommitAuthor | null> {
    const kit = await this.kit(installationId);
    const [owner, name] = r.fullName.split("/") as [string, string];
    try {
      const { data } = await kit.rest.repos.getCommit({ owner, repo: name, ref: sha, per_page: 1 });
      const pulls = await kit.rest.repos.listPullRequestsAssociatedWithCommit({ owner, repo: name, commit_sha: sha, per_page: 100 });
      const openPrAuthors = pulls.data.filter((p) => p.state === "open" && p.head.sha === sha && p.user).map((p) => p.user!.login);
      return { login: data.author && "login" in data.author ? data.author.login : null, openPrAuthors };
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 404 || status === 422) return null;
      throw err;
    }
  }
}

const GREEN_CONCLUSIONS = new Set(["success", "neutral", "skipped"]);

export function issueFrom(i: {
  number: number;
  title: string;
  state: string;
  labels: (string | { name?: string })[];
  body?: string | null;
  html_url: string;
  updated_at: string;
  closed_at?: string | null;
  closed_by?: { login: string } | null;
  assignees?: ({ login: string } | null)[] | null;
  milestone?: { title: string; due_on?: string | null } | null;
}): GhIssue {
  const due = i.milestone?.due_on ? Date.parse(i.milestone.due_on) : Number.NaN;
  return {
    number: i.number,
    title: i.title,
    state: i.state === "closed" ? "closed" : "open",
    labels: i.labels.map((l) => (typeof l === "string" ? l : (l.name ?? ""))).filter(Boolean),
    body: (i.body ?? "").slice(0, 20_000),
    url: i.html_url,
    updatedAt: Date.parse(i.updated_at),
    ...(i.closed_by ? { closedBy: i.closed_by.login } : {}),
    ...(i.closed_at ? { closedAt: Date.parse(i.closed_at) } : {}),
    assignees: (i.assignees ?? []).flatMap((a) => (a?.login ? [a.login] : [])).slice(0, 100),
    milestone: i.milestone ? { title: i.milestone.title.slice(0, 200), dueOn: Number.isFinite(due) ? due : null } : null,
  };
}

export function pullFrom(p: { number: number; title: string; state: string; merged?: boolean | null; merged_at?: string | null; base: { ref: string }; head: { sha: string }; html_url: string; updated_at: string; created_at?: string; draft?: boolean | null; user?: { login: string } | null }): GhPull {
  return { number: p.number, title: p.title, state: p.merged || p.merged_at ? "merged" : p.state === "closed" ? "closed" : "open", baseRef: p.base.ref, headSha: p.head.sha, url: p.html_url, updatedAt: Date.parse(p.updated_at), ...(p.created_at ? { createdAt: Date.parse(p.created_at) } : {}), draft: !!p.draft, ...(p.user ? { author: p.user.login } : {}) };
}

function account(a: { id: number; login: string; type?: string; name?: string | null }): GhAccount {
  return { id: a.id, login: a.login, type: a.type === "User" ? "User" : "Organization", name: a.name ?? null };
}

function repo(r: { id: number; name: string; full_name: string; default_branch?: string; private: boolean }): GhRepo {
  return { id: r.id, name: r.name, fullName: r.full_name, defaultBranch: r.default_branch ?? "main", private: r.private };
}
