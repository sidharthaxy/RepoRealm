import {
  acceptsPrRuns,
  activeLiches,
  canEnter,
  canPostNotice,
  canSeeGuild,
  canSetKeeper,
  checkProposal,
  foyerSettings,
  proposalOpen,
  ALLIANCE_PROPOSAL_MS,
  type AllianceProposal,
  applyCheckSuite,
  ciTestRun,
  clampRunAt,
  applyFileDeleted,
  applyGreenPush,
  applyIssueEvent,
  applyLintRun,
  applyPrEvent,
  applyPrRun,
  applyPullFact,
  applyReview,
  applySuite,
  applyTestRun,
  awardFor,
  claimGhost,
  claimIssue,
  CONFIG,
  CRIER_KINDS,
  creaturesAt,
  EMPTY_CREATURES,
  EMPTY_GHOSTS,
  EMPTY_GREMLINS,
  EMPTY_LEDGER,
  EMPTY_LICHES,
  EMPTY_LOOT,
  EMPTY_SPIKES,
  expireClaims,
  expireIssueClaims,
  generateCryptLayout,
  ghostNews,
  gremlinNews,
  lichNews,
  enemiesFromState,
  nearestSnapshot,
  openIssues,
  rankLeaderboard,
  recordAwards,
  releaseGhost,
  releaseIssue,
  totals,
  touchClaims,
  type CalendarItem,
  type CreatureFacts,
  type CrierEvent,
  type CrierKind,
  type FinishedWork,
  type GhostChanges,
  type GhostState,
  type GremlinChanges,
  type GremlinState,
  type HostEvent,
  type IssueEvent,
  type IssueRec,
  type Ledger,
  type LichChanges,
  type LichState,
  type LootState,
  type Notify,
  type PrEvent,
  type PrRec,
  type PullFactEvent,
  type ReviewEvent,
  type SuiteEvent,
  type ReplayEnemies,
  type RepoFile,
  type SpikeState,
  type XpAward,
  admitBySignIn,
  applyCompany,
  canManageGuild,
  companyRoles,
  openInvite,
  type CompanyChange,
} from "@reporealm/shared";
import { randomUUID } from "node:crypto";
import { CreatureFactsSchema, ReplayEnemiesSchema, type LintRunInput, type TestRunInput } from "@reporealm/shared/schemas";
import type { Logger } from "pino";
import type { Db } from "../db.ts";
import type { Prisma } from "../generated/prisma/client.ts";
import { GITHUB_TIMEOUT_MS, READ_LEVELS, timedGitHub, type GhCommit, type GhIssue, type GhPull, type GitHubApi } from "../github/api.ts";
import { refreshTree, syncRealm } from "../github/sync.ts";
import { EventQueue } from "../runtime/EventQueue.ts";
import { RealmRuntime, realScheduler, type Scheduler } from "../runtime/RealmRuntime.ts";
import { almanacItems, type AlmanacViewer } from "./almanac.ts";
import { Familiars } from "./familiars.ts";
import { Streams } from "./streams.ts";
import { inviteHash, loadCompany, newInviteCode, storeCompany } from "./company.ts";
import { refreshKeepers } from "./keepers.ts";
import { buildWorld, companyGuild, inProjectOf, rolesOf, keeperOf, playerAccess, readPermission, type PlayerAccess } from "./world.ts";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

interface RepoRow {
  id: number;
  name: string;
  fullName: string;
  defaultBranch: string;
  private: boolean;
  /** The default branch's head commit when its tree was last read. */
  headSha: string | null;
}

/** How many pull requests per repository are asked about reviews when a Realm loads. */
const REVIEW_LOOKUPS = 20;

/** How many default-branch commits the History_Slider lists (Requirement 34.1). */
export const REPLAY_COMMITS = 100;
/** File trees of past commits kept in memory, most recently used last (Requirement 34.6). */
const REPLAY_CACHE = 50;
/** How long a listed history stays fresh for picks before the mirror is asked again. */
const REPLAY_LIST_MS = 10 * 60_000;

export interface HostDeps {
  db: Db;
  gh: GitHubApi;
  log: Logger;
  allowDebug: boolean;
  scheduler?: Scheduler;
  now?: () => number;
  /** How long one GitHub call made by the host may take (default GITHUB_TIMEOUT_MS). */
  githubTimeoutMs?: number;
}

export interface GuildSettings {
  foyer?: "open" | "knock" | "hidden";
  openLabels?: string[];
  slackUrl?: string | null;
  color?: string;
  leaderboard?: boolean;
}

export type Tx = Parameters<Parameters<Db["$transaction"]>[0]>[0];

/**
 * A synced GitHub Realm on the Server: its simulation (RealmRuntime) and its serial
 * Event_Queue. Every state-changing event (Test_Run, Lint_Run, issue, pull request, check
 * suite, Claim, chat, chest, sync, push) is handled one at a time: run the pure reducer,
 * persist the result (and any XP_Ledger rows) in one transaction, then push a WorldCommand
 * to the simulation (architecture rules 3 and 4).
 */
export class RealmHost {
  readonly queue = new EventQueue();
  runtime!: RealmRuntime;
  readonly familiars = new Familiars(() => this.runtime);
  /** Terminal_Streams (`rr stream`, Requirement 32): relayed to the simulation, never persisted. */
  readonly streams = new Streams(() => this.runtime);
  private repos = new Map<string, RepoRow>();
  private ghosts = new Map<number, GhostState>();
  private spikes = new Map<number, SpikeState>();
  private gremlins = new Map<number, GremlinState>();
  private lichState = new Map<number, LichState>();
  /** What the creatures are derived from, by repository id (Requirement 43). */
  private creatureFacts = new Map<number, CreatureFacts>();
  /** The creatures last sent to the simulation, so the minute check only sends changes. */
  private creaturesShown = new Map<number, string>();
  private ledger: Ledger = EMPTY_LEDGER;
  /** Loot grants by repository id (Requirement 30). */
  private loot = new Map<number, LootState>();
  /** Loot_Buff end (epoch ms) by Player, re-applied when they join. */
  private buffs = new Map<string, number>();
  /** Players who opted in to the leaderboard, with their name and Guilds (Requirement 29.2). */
  private optedIn = new Map<string, { name: string; guilds: string[] }>();
  private stops: (() => void)[] = [];
  private now: () => number;
  /** GitHub with every call bounded in time, so a slow answer can't hold the serial Event_Queue. */
  private gh: GitHubApi;

  private constructor(
    readonly realmId: string,
    private deps: HostDeps,
  ) {
    this.now = deps.now ?? Date.now;
    this.gh = timedGitHub(deps.gh, deps.githubTimeoutMs ?? GITHUB_TIMEOUT_MS);
  }

  static async load(realmId: string, deps: HostDeps): Promise<RealmHost | null> {
    const world = await buildWorld(deps.db, realmId);
    if (!world) return null;
    const host = new RealmHost(realmId, deps);
    const scheduler = deps.scheduler ?? realScheduler;
    host.runtime = new RealmRuntime(scheduler, { world, allowDebug: deps.allowDebug, clock: () => host.now(), onHostEvent: (e) => host.onHostEvent(e), onAttach: (pid) => {
        host.familiars.reattach(pid);
        host.reapplyBuff(pid);
      },
    });
    await host.loadState();
    host.runtime.start();
    host.stops.push(scheduler.every(60_000, () => void host.expire().catch((err) => deps.log.error({ err, realm: realmId }, "claim expiry failed"))));
    // Open issues and pull requests come from GitHub; webhooks keep them current after this.
    void host.queue.run(() => host.importOpenWork()).catch((err) => deps.log.warn({ err, realm: realmId }, "importing issues and pull requests failed"));
    return host;
  }

  stop(): void {
    for (const s of this.stops.splice(0)) s();
    this.streams.stopAll();
    this.runtime.stop();
  }

  get name(): string {
    return this.runtime.sim.world.name;
  }

  /* ================= Loading ================= */

  private async loadState(): Promise<void> {
    const { db } = this.deps;
    const rows = await db.repo.findMany({ where: { realmId: this.realmId }, include: { ghosts: true, testFiles: true, lintFiles: true, issues: true, pulls: true } });
    this.repos.clear();
    for (const r of rows) {
      this.repos.set(r.name, { id: r.id, name: r.name, fullName: r.fullName, defaultBranch: r.defaultBranch, private: r.private, headSha: r.headSha });
      const g = ghostStateOf(r);
      const s: SpikeState = { files: Object.fromEntries(r.lintFiles.map((f) => [f.filePath, { filePath: f.filePath, errorCount: f.errorCount, runAt: Number(f.lastRunAt), runId: f.lastRunId }])) };
      const i: GremlinState = { issues: Object.fromEntries(r.issues.map((x) => [x.number, issueRow(x)])) };
      const l: LichState = { prs: Object.fromEntries(r.pulls.map((x) => [x.number, prRow(x)])) };
      this.ghosts.set(r.id, g);
      this.spikes.set(r.id, s);
      this.gremlins.set(r.id, i);
      this.lichState.set(r.id, l);
      this.creatureFacts.set(r.id, creatureFactsOf(r.creatureFacts));
      this.showCreatures(this.repoById(r.id)!, { quiet: true });
      this.runtime.command((sim) => {
        sim.setRepoGhosts(r.name, Object.values(g.ghosts));
        sim.setRepoSpikes(r.name, Object.values(s.files));
        sim.setRepoIssues(r.name, openIssues(i));
        sim.setRepoLiches(r.name, activeLiches(l));
      });
    }
    await this.recordSnapshots();
    const xp = await db.xpEvent.findMany({ where: { realmId: this.realmId } });
    this.ledger = { awards: Object.fromEntries(xp.map((x) => [x.eventKey, { eventKey: x.eventKey, playerId: x.playerId, amount: x.amount, reason: x.reason }])) };
    // Loot still in play: chests up to 24 hours, buffs up to 30 minutes. Older commits stay unique by the table's key.
    const now = this.now();
    const grants = await db.lootGrant.findMany({ where: { repo: { realmId: this.realmId }, chestUntil: { gt: new Date(now) } }, include: { repo: { select: { name: true } } }, orderBy: { createdAt: "asc" } });
    for (const g of grants) {
      const st = this.loot.get(g.repoId) ?? EMPTY_LOOT;
      const rec = { repo: g.repo.name, sha: g.commitSha, ...(g.playerId ? { playerId: g.playerId } : {}), room: g.room, chestId: g.chestId, at: g.createdAt.getTime(), buffUntil: g.buffUntil.getTime(), chestUntil: g.chestUntil.getTime() };
      this.loot.set(g.repoId, { grants: { ...st.grants, [g.commitSha]: rec } });
      if (g.playerId && rec.buffUntil > now) this.buffs.set(g.playerId, Math.max(this.buffs.get(g.playerId) ?? 0, rec.buffUntil));
    }
    this.runtime.command((sim) => {
      for (const g of grants) sim.addLootChest(g.repo.name, g.chestId, g.room, (g.chestUntil.getTime() - now) / 1000);
    });
    await this.refreshLeaderboards();
    const notices = await db.noticePost.findMany({ where: { realmId: this.realmId }, orderBy: { createdAt: "desc" }, take: CONFIG.noticeLimit });
    const guildNames = new Map(this.runtime.sim.world.guilds.map((g) => [g.id, g.name]));
    const chat = await db.chatMessage.findMany({ where: { realmId: this.realmId }, orderBy: { createdAt: "desc" }, take: 3000 });
    const byChannel = new Map<string, typeof chat>();
    for (const m of chat) {
      const list = byChannel.get(m.channel) ?? [];
      if (list.length < CONFIG.chatHistory) list.push(m);
      byChannel.set(m.channel, list);
    }
    this.runtime.command((sim) => {
      for (const n of [...notices].reverse()) sim.pushNotice({ id: n.id, guildName: guildNames.get(n.guildSlug) ?? n.guildSlug, text: n.text }, n.guildSlug);
      for (const [channel, list] of byChannel) sim.loadChat(channel, [...list].reverse().map((m) => ({ from: m.senderName, body: m.body, tone: "person" as const })));
    });
    const told = await db.crierEvent.findMany({ where: { repo: { realmId: this.realmId }, at: { gt: BigInt(now - CONFIG.crierWindowMs) } }, include: { repo: { select: { name: true } } }, orderBy: { at: "asc" }, take: 5000 });
    const news: CrierEvent[] = told.flatMap((e) => ((CRIER_KINDS as readonly string[]).includes(e.kind) ? [{ repo: e.repo.name, kind: e.kind as CrierKind, at: Number(e.at) }] : []));
    this.runtime.command((sim) => sim.loadCrier(news));
    await this.publishProposals(true);
  }

  xpOf(playerId: string): number {
    return totals(this.ledger).get(playerId) ?? 0;
  }

  repoFor(nameOrFullName: string): RepoRow | undefined {
    const direct = this.repos.get(nameOrFullName);
    if (direct) return direct;
    const lower = nameOrFullName.toLowerCase();
    return [...this.repos.values()].find((r) => r.fullName.toLowerCase() === lower || r.name.toLowerCase() === lower);
  }

  private repoById(id: number): RepoRow | undefined {
    return [...this.repos.values()].find((r) => r.id === id);
  }

  access(playerId: string, opts: { fresh?: boolean } = {}): Promise<PlayerAccess | null> {
    return playerAccess(this.deps.db, this.gh, this.realmId, playerId, opts);
  }

  private async canRead(playerId: string, repo: RepoRow): Promise<boolean> {
    const access = await this.access(playerId);
    return !!access?.readable.includes(repo.name);
  }

  private async requireReader(playerId: string, repoName: string): Promise<RepoRow> {
    const repo = this.repoFor(repoName);
    if (!repo) throw new HttpError(404, "unknown_repo", `This Realm has no repository named ${repoName}.`);
    const access = await this.access(playerId);
    if (!access?.readable.includes(repo.name)) throw new HttpError(403, "no_access", `You don't have access to ${repo.fullName}.`);
    return repo;
  }

  /* ================= State_Snapshots (Requirement 34.6) ================= */

  /** The enemy set last recorded per repository, with the head commit it was recorded for. */
  private snapshotKeys = new Map<number, string>();

  /** A repository's enemy set from the reducers' state, with the states about to be committed in `next`. */
  private enemiesOf(repoId: number, next: { ghosts?: GhostState; gremlins?: GremlinState; spikes?: SpikeState; liches?: LichState } = {}): ReplayEnemies {
    return enemiesFromState({
      ghosts: Object.values((next.ghosts ?? this.ghosts.get(repoId) ?? EMPTY_GHOSTS).ghosts),
      issues: openIssues(next.gremlins ?? this.gremlins.get(repoId) ?? EMPTY_GREMLINS),
      lint: Object.values((next.spikes ?? this.spikes.get(repoId) ?? EMPTY_SPIKES).files),
      liches: activeLiches(next.liches ?? this.lichState.get(repoId) ?? EMPTY_LICHES),
    });
  }

  /**
   * The State_Snapshot write for the repository's head commit when its enemy set differs from
   * the one last recorded for that commit, else null. Upsert `args` in the event's transaction,
   * then call `done` once it committed.
   */
  private snapshotWrite(repoId: number, next: Parameters<RealmHost["enemiesOf"]>[1] = {}): { args: Parameters<Tx["cryptSnapshot"]["upsert"]>[0]; done: () => void } | null {
    const sha = this.repoById(repoId)?.headSha;
    if (!sha) return null;
    const enemies = this.enemiesOf(repoId, next);
    const key = `${sha}\n${JSON.stringify(enemies)}`;
    if (this.snapshotKeys.get(repoId) === key) return null;
    const json = enemies as unknown as Prisma.InputJsonObject;
    return {
      args: { where: { repoId_commitSha: { repoId, commitSha: sha } }, create: { repoId, commitSha: sha, enemies: json }, update: { enemies: json } },
      done: () => this.snapshotKeys.set(repoId, key),
    };
  }

  /** On load: learn what each head's snapshot holds, and record it where enemies changed while the Realm was away. */
  private async recordSnapshots(): Promise<void> {
    const { db } = this.deps;
    const heads = [...this.repos.values()].filter((r) => r.headSha);
    if (!heads.length) return;
    const rows = await db.cryptSnapshot.findMany({ where: { OR: heads.map((r) => ({ repoId: r.id, commitSha: r.headSha! })) } });
    for (const r of heads) {
      const row = rows.find((x) => x.repoId === r.id);
      const stored = row ? ReplayEnemiesSchema.safeParse(row.enemies) : null;
      if (stored?.success) this.snapshotKeys.set(r.id, `${r.headSha}\n${JSON.stringify(stored.data)}`);
      const w = this.snapshotWrite(r.id);
      if (!w) continue;
      await db.cryptSnapshot.upsert(w.args);
      w.done();
    }
  }

  /* ================= XP_Ledger (Requirement 10) ================= */

  /** New awards for finished work: ledger rows to write in the event's transaction, then XP shown. */
  private stage(work: FinishedWork[]): { awards: XpAward[]; ops: (tx: Tx) => Promise<unknown>; show: (sim: RealmRuntime["sim"]) => void } {
    const { ledger, added } = recordAwards(this.ledger, work.map(awardFor));
    const realmId = this.realmId;
    return {
      awards: added,
      ops: (tx) => (added.length ? tx.xpEvent.createMany({ data: added.map((a) => ({ realmId, eventKey: a.eventKey, playerId: a.playerId, amount: a.amount, reason: a.reason })), skipDuplicates: true }) : Promise.resolve()),
      show: (sim) => {
        this.ledger = ledger;
        const t = totals(ledger);
        for (const pid of new Set(added.map((a) => a.playerId)))
          sim.setXp(
            pid,
            t.get(pid) ?? 0,
            added.filter((a) => a.playerId === pid),
          );
        // Rankings follow the ledger within a tick (Requirement 29.1).
        if (added.length) this.showLeaderboards(sim);
      },
    };
  }

  /* ================= Ghosts ================= */

  private async commitGhosts(repo: RepoRow, next: GhostState, changes?: Pick<GhostChanges, "risen" | "banished">, opts: { work?: FinishedWork[]; after?: (sim: RealmRuntime["sim"]) => void } = {}): Promise<void> {
    const before = this.ghosts.get(repo.id) ?? EMPTY_GHOSTS;
    const xp = this.stage(opts.work ?? []);
    const snap = this.snapshotWrite(repo.id, { ghosts: next });
    const told = changes ? ghostNews(repo.name, changes, this.now()) : [];
    if (next !== before || xp.awards.length || snap)
      await this.deps.db.$transaction(async (tx) => {
        if (next !== before) await writeGhosts(tx, repo.id, before, next);
        await writeNews(tx, repo.id, told, this.now());
        await xp.ops(tx);
        if (snap) await tx.cryptSnapshot.upsert(snap.args);
      });
    snap?.done();
    this.ghosts.set(repo.id, next);
    this.runtime.command((sim) => {
      sim.setRepoGhosts(repo.name, Object.values(next.ghosts), changes);
      xp.show(sim);
      opts.after?.(sim);
    });
  }

  /**
   * `POST /api/test-runs`. A run on a pull request feeds its Merge_Lich; any other run sets the
   * Ghosts of the files it covers (Requirements 6 and 8).
   */
  submitTestRun(playerId: string, run: TestRunInput): Promise<{ skippedFiles: string[] }> {
    return this.queue.run(async () => {
      const repo = await this.requireReader(playerId, run.repo);
      // The host decides runAt: the client's clock, clamped to the Server's (Property 1 order is kept inside the window).
      const runAt = clampRunAt(run.runAt, this.now());
      if (run.prNumber) {
        // Only pull requests GitHub told us about, and only their current head (no placeholders from runs).
        const pr = acceptsPrRuns(this.lichState.get(repo.id) ?? EMPTY_LICHES, run.prNumber);
        if (!pr) throw new HttpError(409, "unknown_pull_request", `RepoRealm doesn't know an open pull request #${run.prNumber} to ${repo.defaultBranch} in ${repo.fullName} yet. Runs count only for open pull requests to the default branch; try again once GitHub has sent the pull request.`);
        if (run.prHeadSha && run.prHeadSha !== pr.headSha) throw new HttpError(409, "stale_head", `This run is for commit ${run.prHeadSha.slice(0, 7)}, but pull request #${pr.number}'s head is ${pr.headSha.slice(0, 7)}. Run the tests on the latest commit.`);
        const failing = run.results.filter((r) => r.status === "fail").map((r) => r.testId);
        // Damage XP goes to whoever made the commit: an agent's commit claim names its Player (Requirement 10.2).
        const claim = await this.deps.db.agentCommitClaim.findUnique({ where: { repoId_commitSha: { repoId: repo.id, commitSha: run.prHeadSha ?? run.commitSha } } });
        const by = claim?.playerId ?? playerId;
        await this.lichEvent(repo, (s) => applyPrRun(s, { prNumber: run.prNumber!, runId: run.runId, runAt, failing, by }));
        return { skippedFiles: [] };
      }
      const before = this.ghosts.get(repo.id) ?? EMPTY_GHOSTS;
      const res = applyTestRun(before, { runId: run.runId, runAt, testFiles: run.testFiles, results: run.results });
      const next = touchClaims(res.state, playerId, res.changes.appliedFiles, this.now());
      // A claimed Ghost banished is finished work for its claimant (Requirement 10.2).
      const work: FinishedWork[] = res.changes.banished.filter((g) => g.claimantId).map((g) => ({ kind: "ghost", repo: repo.name, testId: g.testId, runId: run.runId, claimantId: g.claimantId! }));
      await this.commitGhosts(repo, next, res.changes, { work });
      return { skippedFiles: res.changes.skippedFiles };
    });
  }

  /* ================= Gremlins (Requirement 7) ================= */

  private async commitIssues(repo: RepoRow, next: GremlinState, changes?: GremlinChanges, opts: { work?: FinishedWork[]; closers?: Map<number, string>; after?: (sim: RealmRuntime["sim"]) => void } = {}): Promise<void> {
    const before = this.gremlins.get(repo.id) ?? EMPTY_GREMLINS;
    const xp = this.stage(opts.work ?? []);
    const snap = this.snapshotWrite(repo.id, { gremlins: next });
    const told = changes ? gremlinNews(repo.name, changes, this.now()) : [];
    if (next !== before || xp.awards.length || snap)
      await this.deps.db.$transaction(async (tx) => {
        if (next !== before) await writeIssues(tx, repo.id, before, next);
        await writeNews(tx, repo.id, told, this.now());
        await xp.ops(tx);
        if (snap) await tx.cryptSnapshot.upsert(snap.args);
      });
    snap?.done();
    this.gremlins.set(repo.id, next);
    this.runtime.command((sim) => {
      sim.setRepoIssues(repo.name, openIssues(next), changes, opts.closers);
      xp.show(sim);
      opts.after?.(sim);
    });
  }

  private async playerByLogin(login: string | undefined): Promise<string | undefined> {
    if (!login) return undefined;
    const p = await this.deps.db.player.findFirst({ where: { login: { equals: login, mode: "insensitive" } }, select: { id: true } });
    return p?.id;
  }

  private async applyIssue(repo: RepoRow, gi: GhIssue): Promise<void> {
    const before = this.gremlins.get(repo.id) ?? EMPTY_GREMLINS;
    const res = applyIssueEvent(before, issueEventOf(gi));
    if (res.state === before) return;
    const work: FinishedWork[] = [];
    const closers = new Map<number, string>();
    for (const c of res.changes.closed) {
      // XP goes to the Player who closed it (Requirement 10.2).
      const pid = await this.playerByLogin(res.state.issues[c.number]?.closedBy);
      if (!pid) continue;
      closers.set(c.number, pid);
      work.push({ kind: "gremlin", repo: repo.name, number: c.number, closedAt: res.state.issues[c.number]?.closedAt ?? gi.updatedAt, playerId: pid });
    }
    await this.commitIssues(repo, res.state, res.changes, { work, closers });
  }

  /** An `issues` webhook. */
  issueEvent(repoId: number, gi: GhIssue): Promise<void> {
    return this.queue.run(async () => {
      const repo = this.repoById(repoId);
      if (repo) await this.applyIssue(repo, gi);
    });
  }

  /* ================= Merge_Liches (Requirement 8) ================= */

  private async lichEvent(repo: RepoRow, apply: (s: LichState) => { state: LichState; changes: LichChanges }, creatures?: (s: CreatureFacts) => CreatureFacts): Promise<void> {
    const before = this.lichState.get(repo.id) ?? EMPTY_LICHES;
    const res = apply(before);
    const facts = this.creatureFacts.get(repo.id) ?? EMPTY_CREATURES;
    const nextFacts = creatures?.(facts) ?? facts;
    if (res.state === before && nextFacts === facts) return;
    const work: FinishedWork[] = res.changes.damaged.filter((d) => d.by).map((d) => ({ kind: "lich", repo: repo.name, pr: d.pr, runId: d.runId, playerId: d.by!, amount: d.amount }));
    const xp = this.stage(work);
    const guilds = this.runtime.sim.world.guilds.filter((g) => g.repos.includes(repo.name));
    const trophies = res.changes.defeated.flatMap((pr) => guilds.map((g) => ({ guildSlug: g.id, title: `Lich Slayer · ${repo.name} #${pr.number}` })));
    const snap = this.snapshotWrite(repo.id, { liches: res.state });
    await this.deps.db.$transaction(async (tx) => {
      await writePulls(tx, repo.id, before, res.state);
      if (nextFacts !== facts) await writeCreatures(tx, repo.id, nextFacts);
      await writeNews(tx, repo.id, lichNews(repo.name, res.changes, this.now()), this.now());
      await xp.ops(tx);
      if (trophies.length) await tx.trophy.createMany({ data: trophies.map((t) => ({ realmId: this.realmId, ...t })) });
      if (snap) await tx.cryptSnapshot.upsert(snap.args);
    });
    snap?.done();
    this.lichState.set(repo.id, res.state);
    this.creatureFacts.set(repo.id, nextFacts);
    this.showCreatures(repo);
    if (res.state === before) return;
    this.runtime.command((sim) => {
      sim.setRepoLiches(repo.name, activeLiches(res.state), res.changes);
      xp.show(sim);
      for (const t of trophies) sim.addTrophy(t.guildSlug, t.title);
    });
  }

  /** A `pull_request` webhook. */
  pullEvent(repoId: number, p: GhPull, markedReady = false): Promise<void> {
    return this.queue.run(async () => {
      const repo = this.repoById(repoId);
      if (repo) await this.lichEvent(repo, (s) => applyPrEvent(s, prEventOf(repo, p)), (f) => applyPullFact(f, pullFactOf(p, markedReady)));
    });
  }

  /* ================= Creatures (Requirement 43) ================= */

  /** Creature facts alone changed: persist, then show the creatures they make. */
  private async creatureEvent(repo: RepoRow, apply: (s: CreatureFacts) => CreatureFacts): Promise<void> {
    const before = this.creatureFacts.get(repo.id) ?? EMPTY_CREATURES;
    const next = apply(before);
    if (next === before) return;
    await this.deps.db.$transaction((tx) => writeCreatures(tx, repo.id, next));
    this.creatureFacts.set(repo.id, next);
    this.showCreatures(repo);
  }

  /** Derive a repository's creatures now, and send them when they differ from what the world shows. */
  private showCreatures(repo: RepoRow, opts: { quiet?: boolean } = {}): void {
    const creatures = creaturesAt(this.creatureFacts.get(repo.id) ?? EMPTY_CREATURES, this.now());
    const key = JSON.stringify(creatures);
    if (this.creaturesShown.get(repo.id) === key) return;
    this.creaturesShown.set(repo.id, key);
    this.runtime.command((sim) => sim.setRepoCreatures(repo.name, creatures, opts));
  }

  /** A `pull_request_review` webhook: a review was submitted. */
  reviewEvent(repoId: number, e: ReviewEvent): Promise<void> {
    return this.queue.run(async () => {
      const repo = this.repoById(repoId);
      if (repo) await this.creatureEvent(repo, (s) => applyReview(s, e));
    });
  }

  /** A completed `check_suite` on the default branch. */
  suiteEvent(repoId: number, e: SuiteEvent): Promise<void> {
    return this.queue.run(async () => {
      const repo = this.repoById(repoId);
      if (repo) await this.creatureEvent(repo, (s) => applySuite(s, e));
    });
  }

  /**
   * Catch up with the open pull requests (on load and after a sync): ones closed while nobody
   * listened go, and those that would have a Headless_Horseman are asked about reviews once.
   */
  private async importCreatures(installationId: number, repo: RepoRow, pulls: GhPull[]): Promise<void> {
    const open = new Set(pulls.map((p) => p.number));
    await this.creatureEvent(repo, (s) => {
      let next = pulls.reduce((f, p) => applyPullFact(f, pullFactOf(p)), s);
      for (const f of Object.values(next.pulls)) if (f.open && !open.has(f.number)) next = applyPullFact(next, { ...f, open: false, createdAt: f.readyAt, updatedAt: f.updatedAt + 1 });
      return next;
    });
    const unreviewed = creaturesAt(this.creatureFacts.get(repo.id) ?? EMPTY_CREATURES, this.now()).horsemen.slice(0, REVIEW_LOOKUPS);
    const reviews: ReviewEvent[] = [];
    for (const h of unreviewed) {
      const submittedAt = await this.gh.lastReview(installationId, repo, h.pr);
      if (submittedAt !== null) reviews.push({ number: h.pr, submittedAt });
    }
    await this.creatureEvent(repo, (s) => reviews.reduce(applyReview, s));
  }

  /**
   * A completed `check_suite` on the default branch: its failures are the repository's Ghosts,
   * so nobody runs `rr test` (Requirement 64.5). Green banishes the CI Ghosts. Never enemies of
   * another kind, and nothing GitHub didn't report.
   */
  ciSuiteEvent(repoId: number, suite: { id: number; at: number; conclusion: string }): Promise<void> {
    return this.queue.run(async () => {
      const repo = this.repoById(repoId);
      if (!repo) return;
      const realm = await this.deps.db.realm.findUnique({ where: { id: this.realmId }, select: { installationId: true } });
      if (!realm?.installationId) return;
      const red = suite.conclusion === "failure" || suite.conclusion === "timed_out";
      const failures = red ? await this.gh.ciFailures(realm.installationId, repo, suite.id) : [];
      if (!red && suite.conclusion !== "success") return;
      const before = this.ghosts.get(repo.id) ?? EMPTY_GHOSTS;
      const run = ciTestRun(failures, Object.values(before.ghosts), { id: suite.id, at: clampRunAt(suite.at, this.now()) });
      if (run.testFiles.length === 0) return;
      const res = applyTestRun(before, run);
      await this.commitGhosts(repo, res.state, res.changes);
    });
  }

  /** A completed `check_suite`: failed check runs stand in for Test_Runs (Requirement 8.6). */
  checkSuiteEvent(repoId: number, suiteId: number, prNumbers: number[]): Promise<void> {
    return this.queue.run(async () => {
      const repo = this.repoById(repoId);
      if (!repo || prNumbers.length === 0) return;
      const realm = await this.deps.db.realm.findUnique({ where: { id: this.realmId } });
      if (!realm?.installationId) return;
      const failed = await this.gh.failedChecks(realm.installationId, repo, suiteId);
      await this.lichEvent(repo, (s) => applyCheckSuite(s, { prNumbers, failed }));
    });
  }

  /** Bring open issues and pull requests in from GitHub (on load and after a sync). */
  private async importOpenWork(): Promise<void> {
    const realm = await this.deps.db.realm.findUnique({ where: { id: this.realmId } });
    if (!realm?.installationId) return;
    const crypts = new Set(this.runtime.sim.world.guilds.flatMap((g) => g.repos));
    for (const repo of this.repos.values()) {
      if (!crypts.has(repo.name)) continue;
      const issues = await this.gh.openIssues(realm.installationId, repo);
      for (const gi of issues) await this.applyIssue(repo, gi);
      // Open here but not on GitHub any more: closed while we weren't listening.
      const openNow = new Set(issues.map((i) => i.number));
      for (const r of openIssues(this.gremlins.get(repo.id) ?? EMPTY_GREMLINS))
        if (!openNow.has(r.number)) await this.applyIssue(repo, { number: r.number, title: r.title, state: "closed", labels: r.labels, body: "", url: r.url, updatedAt: r.updatedAt + 1, assignees: r.assignees ?? [], milestone: r.milestone ?? null });
      const pulls = await this.gh.openPulls(realm.installationId, repo);
      for (const p of pulls) await this.lichEvent(repo, (s) => applyPrEvent(s, prEventOf(repo, p)));
      await this.importCreatures(realm.installationId, repo, pulls);
      const openPrs = new Set(pulls.map((p) => p.number));
      for (const pr of Object.values((this.lichState.get(repo.id) ?? EMPTY_LICHES).prs))
        if (pr.state === "open" && !openPrs.has(pr.number)) await this.lichEvent(repo, (s) => applyPrEvent(s, { number: pr.number, title: pr.title, state: "closed", toDefault: pr.toDefault, headSha: pr.headSha, url: pr.url, updatedAt: pr.updatedAt + 1 }));
    }
  }

  /* ================= Events from the world ================= */

  private onHostEvent(e: HostEvent): void {
    // History_Replay only reads (git and GitHub), so a slow mirror never holds up the Event_Queue.
    if (e.kind === "replay-open" || e.kind === "replay-pick") return this.onReplay(e);
    // So does a Diff_View: nothing is persisted, and the result is shown with one command.
    if (e.kind === "diff-files" || e.kind === "diff-open") return this.onDiff(e);
    void this.queue.run(() => this.handleHostEvent(e)).catch((err) => this.deps.log.error({ err, realm: this.realmId, event: e.kind }, "world event failed"));
  }

  /* ================= History_Replay (Requirement 34) ================= */

  /** Each repository's listed history and when it was read. */
  private replayLists = new Map<number, { at: number; commits: GhCommit[] }>();
  /** File trees of past commits by `repoId:sha`, least recently used first. */
  private replayTrees = new Map<string, RepoFile[]>();
  /** Players with a replay request running, and the latest one waiting behind it. */
  private replayBusy = new Map<string, Extract<HostEvent, { kind: "replay-open" | "replay-pick" }> | null>();

  /** One request per Player at a time; while one runs, only the newest waiting one is kept (a dragged slider). */
  private onReplay(e: Extract<HostEvent, { kind: "replay-open" | "replay-pick" }>): void {
    if (this.replayBusy.has(e.playerId)) {
      this.replayBusy.set(e.playerId, e);
      return;
    }
    this.replayBusy.set(e.playerId, null);
    const run = async (ev: typeof e): Promise<void> => {
      try {
        await this.replay(ev);
      } catch (err) {
        this.deps.log.warn({ err, realm: this.realmId, event: ev.kind }, "history replay failed");
        this.runtime.command((sim) => sim.notify(ev.playerId, { kind: "toast", text: "The Crypt's memory is out of reach right now. Try again in a moment.", icon: "door" }));
      }
      const next = this.replayBusy.get(ev.playerId);
      if (next) {
        this.replayBusy.set(ev.playerId, null);
        return run(next);
      }
      this.replayBusy.delete(ev.playerId);
    };
    void run(e);
  }

  /** The repository's latest default-branch commits, read again on open and when stale. */
  private async replayCommits(installationId: number, repo: RepoRow, fresh: boolean): Promise<GhCommit[]> {
    const hit = this.replayLists.get(repo.id);
    if (hit && !fresh && this.now() - hit.at < REPLAY_LIST_MS) return hit.commits;
    const commits = await this.gh.commits(installationId, repo, REPLAY_COMMITS);
    this.replayLists.set(repo.id, { at: this.now(), commits });
    return commits;
  }

  /** A commit's file tree, from the cache when it was read lately. */
  private async replayTree(installationId: number, repo: RepoRow, sha: string): Promise<RepoFile[] | null> {
    const key = `${repo.id}:${sha}`;
    const hit = this.replayTrees.get(key);
    if (hit) {
      this.replayTrees.delete(key);
      this.replayTrees.set(key, hit);
      return hit;
    }
    const files = await this.gh.treeAt(installationId, repo, sha);
    if (!files) return null;
    const tree = files.map((f) => ({ path: f.path, bytes: f.bytes, lastModified: f.lastModified }));
    this.replayTrees.set(key, tree);
    while (this.replayTrees.size > REPLAY_CACHE) this.replayTrees.delete(this.replayTrees.keys().next().value!);
    return tree;
  }

  /**
   * List a Crypt's commits, or show one: its files at that commit and the enemies of the nearest
   * State_Snapshot at or before it. Only for repositories GitHub lets the Player read; a refusal
   * looks the same whether or not the repository exists. The answer goes to that Player alone.
   */
  private async replay(e: Extract<HostEvent, { kind: "replay-open" | "replay-pick" }>): Promise<void> {
    const { db } = this.deps;
    const tell = (n: Notify) => this.runtime.command((sim) => sim.notify(e.playerId, n));
    const repo = this.repoFor(e.repo);
    const realm = await db.realm.findUnique({ where: { id: this.realmId }, select: { installationId: true } });
    if (!repo || !realm?.installationId || !(await this.canRead(e.playerId, repo))) {
      tell({ kind: "toast", text: "There's no history you can read for that Crypt.", icon: "door" });
      tell({ kind: "replay:list", repo: e.repo, commits: [] });
      return;
    }
    const commits = await this.replayCommits(realm.installationId, repo, e.kind === "replay-open");
    if (e.kind === "replay-open") return tell({ kind: "replay:list", repo: repo.name, commits });
    const k = commits.findIndex((c) => c.sha === e.sha);
    const c = commits[k];
    if (!c) return tell({ kind: "toast", text: `That commit isn't among the latest ${REPLAY_COMMITS} on ${repo.defaultBranch}.`, icon: "door" });
    const files = await this.replayTree(realm.installationId, repo, c.sha);
    if (!files) return tell({ kind: "toast", text: `RepoRealm can't read ${c.sha.slice(0, 7)} on ${repo.defaultBranch}.`, icon: "door" });
    const rows = await db.cryptSnapshot.findMany({ where: { repoId: repo.id, commitSha: { in: commits.slice(k).map((x) => x.sha) } }, select: { commitSha: true, enemies: true } });
    const stored = new Map<string, ReplayEnemies>();
    for (const r of rows) {
      const parsed = ReplayEnemiesSchema.safeParse(r.enemies);
      if (parsed.success) stored.set(r.commitSha, parsed.data);
    }
    const snap = nearestSnapshot(commits, (s) => stored.has(s), c.sha);
    const enemies = snap ? stored.get(snap) : undefined;
    tell({ kind: "replay:view", repo: repo.name, sha: c.sha, date: c.date, message: c.message, files, ...(snap && enemies ? { enemies, snapshotSha: snap } : {}) });
  }

  /* ================= Diff_View (Requirement 33) ================= */

  /** Players with a diff request running, and the latest one waiting behind it. */
  private diffBusy = new Map<string, Extract<HostEvent, { kind: "diff-files" | "diff-open" }> | null>();

  /** One request per Player at a time, like History_Replay; while one runs, only the newest waiting one is kept. */
  private onDiff(e: Extract<HostEvent, { kind: "diff-files" | "diff-open" }>): void {
    if (this.diffBusy.has(e.playerId)) {
      this.diffBusy.set(e.playerId, e);
      return;
    }
    this.diffBusy.set(e.playerId, null);
    const run = async (ev: typeof e): Promise<void> => {
      try {
        await this.diff(ev);
      } catch (err) {
        this.deps.log.warn({ err, realm: this.realmId, event: ev.kind }, "diff failed");
        this.runtime.command((sim) => {
          sim.notify(ev.playerId, { kind: "toast", text: "That diff is out of reach right now. Try again in a moment, or view it on GitHub.", icon: "door" });
          if (ev.kind === "diff-files") sim.notify(ev.playerId, { kind: "diffFiles", repo: ev.repo, pr: ev.pr, files: [] });
        });
      }
      const next = this.diffBusy.get(ev.playerId);
      if (next) {
        this.diffBusy.set(ev.playerId, null);
        return run(next);
      }
      this.diffBusy.delete(ev.playerId);
    };
    void run(e);
  }

  /**
   * A pull request's changed files (to the Player), or one file's diff shown to the Player's
   * Room. Only for repositories GitHub lets the opener read (`requireReader`); a refusal looks the
   * same whether or not the repository exists. Everyone in the Room stands in that Crypt, so
   * they can read it too. Computed from GitHub and the Repo_Mirror; nothing is stored.
   */
  private async diff(e: Extract<HostEvent, { kind: "diff-files" | "diff-open" }>): Promise<void> {
    const tell = (n: Notify) => this.runtime.command((sim) => sim.notify(e.playerId, n));
    const realm = await this.deps.db.realm.findUnique({ where: { id: this.realmId }, select: { installationId: true } });
    let repo: RepoRow | null = null;
    try {
      repo = await this.requireReader(e.playerId, e.repo);
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
    }
    if (!repo || !realm?.installationId) {
      tell({ kind: "toast", text: "There's no diff you can read for that Crypt.", icon: "door" });
      if (e.kind === "diff-files") tell({ kind: "diffFiles", repo: e.repo, pr: e.pr, files: [] });
      return;
    }
    if (e.kind === "diff-files") {
      const files = await this.gh.pullFiles(realm.installationId, repo, e.pr);
      return tell({ kind: "diffFiles", repo: e.repo, pr: e.pr, files: files.map((f) => ({ path: f.path, status: f.status, additions: f.additions, deletions: f.deletions })) });
    }
    const d = await this.gh.diff(realm.installationId, repo, { path: e.path, ...(e.pr !== undefined ? { pr: e.pr } : {}) });
    if (!d) return tell({ kind: "toast", text: e.pr !== undefined ? `PR #${e.pr} doesn't change ${e.path}.` : `No commit on ${repo.defaultBranch} changed ${e.path}.`, icon: "door" });
    if (d.binary) return tell({ kind: "toast", text: `${e.path} is a binary file, so it can't be shown as a diff. View it on GitHub.`, icon: "door" });
    const diff = { repo: e.repo, path: e.path, ...(e.pr !== undefined ? { pr: e.pr } : {}), text: d.text, url: d.url, truncated: d.truncated };
    this.runtime.command((sim) => {
      if (!sim.openDiff(e.playerId, diff)) sim.notify(e.playerId, { kind: "toast", text: "You left the Crypt before the diff arrived.", icon: "door" });
    });
  }

  private async handleHostEvent(e: HostEvent): Promise<void> {
    const { db } = this.deps;
    switch (e.kind) {
      case "claim":
      case "release": {
        const repo = this.repoFor(e.repo);
        if (!repo) return;
        const before = this.ghosts.get(repo.id) ?? EMPTY_GHOSTS;
        const entityId = `ghost:${repo.name}:${e.testId}`;
        if (e.kind === "claim") {
          // GitHub read access first; a refusal looks the same as a missing or taken Ghost.
          if (!(await this.canRead(e.playerId, repo))) return this.runtime.command((sim) => sim.claimFeedback(e.playerId, entityId, false));
          const r = claimGhost(before, e.testId, e.playerId, this.now());
          if (!r.ok) return this.runtime.command((sim) => sim.claimFeedback(e.playerId, entityId, false));
          await this.commitGhosts(repo, r.state, undefined, { after: (sim) => sim.claimFeedback(e.playerId, entityId, true) });
        } else {
          const r = releaseGhost(before, e.testId, e.playerId);
          if (r.released) await this.commitGhosts(repo, r.state);
        }
        return;
      }
      case "claim-issue":
      case "release-issue": {
        const repo = this.repoFor(e.repo);
        if (!repo) return;
        const before = this.gremlins.get(repo.id) ?? EMPTY_GREMLINS;
        const entityId = `gremlin:${repo.name}#${e.number}`;
        if (e.kind === "claim-issue") {
          if (!(await this.canRead(e.playerId, repo))) return this.runtime.command((sim) => sim.claimFeedback(e.playerId, entityId, false));
          const r = claimIssue(before, e.number, e.playerId, this.now());
          if (!r.ok) return this.runtime.command((sim) => sim.claimFeedback(e.playerId, entityId, false));
          await this.commitIssues(repo, r.state, undefined, { after: (sim) => sim.claimFeedback(e.playerId, entityId, true) });
        } else {
          const next = releaseIssue(before, e.number, e.playerId);
          if (next !== before) await this.commitIssues(repo, next);
        }
        return;
      }
      case "company":
        return this.changeCompany(e.playerId, e.change);
      case "keeper-set":
        return this.setKeeper(e.playerId, e.repo, e.keeperId);
      case "keeper-list":
        return this.listKeepers(e.playerId, e.repo);
      case "chest": {
        // Once per Player per chest (Requirement 30.4): the key names the chest.
        const xp = this.stage([{ kind: "chest", repo: e.repo, playerId: e.playerId, chestId: e.chestId }]);
        if (xp.awards.length) await db.$transaction(async (tx) => void (await xp.ops(tx)));
        this.runtime.command((sim) => {
          xp.show(sim);
          if (!xp.awards.length) sim.notify(e.playerId, { kind: "toast", text: e.chestId === `chest:${e.repo}` ? "You've already looted this Crypt's chest." : "You've already opened this Loot Chest.", icon: "xp" });
        });
        return;
      }
      case "player-settings": {
        const row = await db.player.findUnique({ where: { id: e.playerId }, select: { settings: true } });
        if (!row) return;
        const prev = row.settings && typeof row.settings === "object" && !Array.isArray(row.settings) ? row.settings : {};
        await db.player.update({ where: { id: e.playerId }, data: { settings: { ...prev, leaderboard: e.leaderboard } } });
        await this.refreshLeaderboards();
        return;
      }
      case "chat": {
        const player = await db.player.findUnique({ where: { id: e.playerId }, select: { name: true, login: true } });
        const from = player?.name || player?.login || "Someone";
        await db.chatMessage.create({ data: { realmId: this.realmId, channel: e.channel, senderName: from, senderId: e.playerId, body: e.body } });
        this.runtime.command((sim) => sim.postChat(e.areaId, e.channel, { from, body: e.body, tone: "person" }, e.playerId));
        return;
      }
      case "notice": {
        return this.pinNotice(e.guildId, e.text.slice(0, 300));
      }
      case "summon":
        await this.familiars.summon(e.playerId, e.target);
        return;
      case "decision":
        this.familiars.decide(e.playerId, e.requestId, e.allow);
        return;
      case "trophy": {
        await db.trophy.create({ data: { realmId: this.realmId, guildSlug: e.guildId, title: e.title.slice(0, 120) } });
        this.runtime.command((sim) => sim.addTrophy(e.guildId, e.title));
        return;
      }
      case "alliance-propose":
        await this.proposeAlliance(e.playerId, e.guildId, e.name, e.label);
        return;
      case "alliance-answer":
        await this.answerAlliance(e.playerId, e.allianceId, e.accept);
        return;
      case "alliance-dissolve":
        await this.dissolveAlliance(e.playerId, e.allianceId);
        return;
    }
  }

  /* ================= Manual Alliances (Requirement 31) ================= */

  private toast(playerId: string, text: string): void {
    this.runtime.command((sim) => sim.notify(playerId, { kind: "toast", text, icon: "door" }));
  }

  /** Open proposals: not yet answered and made in the last 7 days. */
  private async openProposals(): Promise<{ id: string; guildA: string; guildB: string; name: string; label: string | null; proposedBy: string; createdAt: Date }[]> {
    return this.deps.db.alliance.findMany({ where: { realmId: this.realmId, status: "proposed", createdAt: { gt: new Date(this.now() - ALLIANCE_PROPOSAL_MS) } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  }

  private proposalsShown = "";

  /** Send the open proposals to the simulation, which shows each to the asked Guild's Guildmasters. */
  private async publishProposals(force = false): Promise<void> {
    const rows = await this.openProposals();
    const key = rows.map((r) => r.id).join(",");
    if (!force && key === this.proposalsShown) return;
    this.proposalsShown = key;
    const people = await this.deps.db.player.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.proposedBy))] } }, select: { id: true, name: true, login: true } });
    const guildName = (slug: string) => this.runtime.sim.guildOf(slug)?.name ?? slug;
    const list: AllianceProposal[] = rows.map((r) => {
      const who = people.find((x) => x.id === r.proposedBy);
      return {
        id: r.id,
        fromGuild: { id: r.guildA, name: guildName(r.guildA) },
        toGuild: { id: r.guildB, name: guildName(r.guildB) },
        fromId: r.proposedBy,
        fromName: who?.name || who?.login || "A Guildmaster",
        name: r.name,
        ...(r.label ? { label: r.label } : {}),
        expiresAt: r.createdAt.getTime() + ALLIANCE_PROPOSAL_MS,
      };
    });
    this.runtime.command((sim) => sim.setProposals(list));
  }

  /** A Guildmaster proposes an Alliance to another Guild visible to them (Requirement 31.1). */
  private async proposeAlliance(playerId: string, guildId: string, name: string, label?: string): Promise<void> {
    const access = await this.access(playerId);
    if (!access) return;
    const world = this.runtime.sim.world;
    const facts = { isGuest: false, realmIsDemo: false, realmMember: true, guildsOf: new Set(access.guilds), readableRepos: new Set(access.readable), foyer: foyerSettings(world.guilds), admittedByKnock: new Set<string>() };
    const target = world.guilds.find((g) => g.id === guildId);
    const active = await this.deps.db.alliance.findMany({ where: { realmId: this.realmId, status: "active" }, select: { guildA: true, guildB: true } });
    const taken = [...active, ...(await this.openProposals())].map((a): [string, string] => [a.guildA, a.guildB]);
    const check = checkProposal({ guildmasterOf: access.guildmasterOf, primary: access.guilds[0] ?? "", target: guildId, targetVisible: !!target && canSeeGuild(facts, guildId), taken });
    if (!check.ok || !target) return this.toast(playerId, check.ok ? "There's no such Guild to ally with." : check.reason);
    await this.deps.db.alliance.create({ data: { realmId: this.realmId, guildA: check.from, guildB: guildId, name, label: label ?? null, proposedBy: playerId } });
    await this.publishProposals();
    this.toast(playerId, `You proposed the Alliance "${name}" to the ${target.name} Guild. Its Guildmasters have 7 days to accept.`);
  }

  /** A Guildmaster of the asked Guild accepts or declines, within 7 days. */
  private async answerAlliance(playerId: string, allianceId: string, accept: boolean): Promise<void> {
    const { db } = this.deps;
    const row = await db.alliance.findUnique({ where: { id: allianceId } });
    if (!row || row.realmId !== this.realmId || row.status !== "proposed") return this.toast(playerId, "That Alliance proposal is no longer open.");
    if (!proposalOpen(row.createdAt.getTime(), this.now())) {
      await this.publishProposals();
      return this.toast(playerId, "That proposal lapsed: an Alliance must be accepted within 7 days.");
    }
    const access = await this.access(playerId);
    const guildB = this.runtime.sim.guildOf(row.guildB);
    if (!access?.guildmasterOf.includes(row.guildB) || playerId === row.proposedBy || !guildB) return this.toast(playerId, `Only a Guildmaster of the ${guildB?.name ?? row.guildB} Guild can answer this proposal.`);
    const done = await db.alliance.updateMany({ where: { id: row.id, status: "proposed" }, data: { status: accept ? "active" : "dissolved", decidedAt: new Date(this.now()) } });
    if (done.count === 0) return this.toast(playerId, "That Alliance proposal is no longer open.");
    if (accept) await this.reloadWorld();
    await this.publishProposals();
    const guildA = this.runtime.sim.guildOf(row.guildA)?.name ?? row.guildA;
    const who = await db.player.findUnique({ where: { id: playerId }, select: { name: true, login: true } });
    const by = who?.name || who?.login || "A Guildmaster";
    this.runtime.command((sim) => {
      if (accept) sim.allianceNews([row.guildA, row.guildB], `The ${guildA} and ${guildB.name} Guilds formed the Alliance "${row.name}". Its War Room door is in your Guild Hall.`);
      else sim.notify(row.proposedBy, { kind: "toast", text: `${by} declined the Alliance "${row.name}" for the ${guildB.name} Guild.`, icon: "door" });
    });
  }

  /** A Guildmaster of either Guild dissolves it; the War_Room closes and everyone in it goes home (Requirement 31.5). */
  private async dissolveAlliance(playerId: string, allianceId: string): Promise<void> {
    const { db } = this.deps;
    const row = await db.alliance.findUnique({ where: { id: allianceId } });
    if (!row || row.realmId !== this.realmId || row.status !== "active") return this.toast(playerId, "That Alliance isn't active.");
    const access = await this.access(playerId);
    if (!access || !(access.guildmasterOf.includes(row.guildA) || access.guildmasterOf.includes(row.guildB))) return this.toast(playerId, "Only a Guildmaster of one of its two Guilds can dissolve an Alliance.");
    const done = await db.alliance.updateMany({ where: { id: row.id, status: "active" }, data: { status: "dissolved", decidedAt: new Date(this.now()) } });
    if (done.count === 0) return;
    await this.reloadWorld();
    const who = await db.player.findUnique({ where: { id: playerId }, select: { name: true, login: true } });
    const by = who?.name || who?.login || "A Guildmaster";
    this.runtime.command((sim) => sim.allianceNews([row.guildA, row.guildB], `${by} dissolved the Alliance "${row.name}". Its War Room is closed.`));
  }

  /* ================= Keepers (Requirement 50) ================= */

  /** Access as `access.ts` sees it, from a Player's Guilds and the repositories they can read. */
  private factsOf(guilds: readonly string[], readable: readonly string[]) {
    return { isGuest: false, realmIsDemo: false, realmMember: true, guildsOf: new Set(guilds), readableRepos: new Set(readable), foyer: foyerSettings(this.runtime.sim.world.guilds), admittedByKnock: new Set<string>() };
  }

  /** The repository, when this Player may change its Keeper. A refusal looks the same whether or not it exists. */
  private async keeperAuthority(playerId: string, repoName: string): Promise<RepoRow | null> {
    const access = await this.access(playerId);
    const repo = this.repos.get(repoName);
    const guilds = this.runtime.sim.world.guilds.filter((g) => g.repos.includes(repoName)).map((g) => g.id);
    if (access && repo && canSetKeeper(this.factsOf(access.guilds, access.readable), { guildmasterOf: access.guildmasterOf, realmAdmin: access.admin }, repoName, guilds)) return repo;
    this.toast(playerId, "Only a Guildmaster or a Realm admin can change a Crypt's Keeper.");
    return null;
  }

  /**
   * Change a Crypt's Keeper (Requirement 50.2) to a Realm member GitHub lets read it, kept
   * through re-syncs; null goes back to the default. It changes no one's access.
   */
  private async setKeeper(playerId: string, repoName: string, keeperId: string | null): Promise<void> {
    const { db } = this.deps;
    const repo = await this.keeperAuthority(playerId, repoName);
    const realm = repo && (await db.realm.findUnique({ where: { id: this.realmId }, select: { installationId: true, accessMode: true } }));
    if (!repo || !realm?.installationId) return;
    if (keeperId === null) {
      await db.repo.update({ where: { id: repo.id }, data: { keeperSetBy: null } });
      await refreshKeepers(db, this.gh, this.realmId, realm.installationId, [repo.id]);
      this.toast(playerId, `The Keeper of ${repo.name} is the default again.`);
    } else {
      const member = await db.orgMember.findUnique({ where: { realmId_playerId: { realmId: this.realmId, playerId: keeperId } }, include: { player: true } });
      // Asked of GitHub now, not of the cache.
      const reads = !!member && READ_LEVELS.has(await readPermission(db, this.gh, realm, repo, member.player, this.now())) && (await inProjectOf(db, this.realmId, repo.id, keeperId));
      if (!member || !canEnter(this.factsOf([], reads ? [repo.name] : []), { kind: "crypt", id: repo.name })) return this.toast(playerId, "A Keeper must be a member of this Realm who can read the repository.");
      await db.repo.update({ where: { id: repo.id }, data: { keeperId, keeperSetBy: "manual" } });
      this.toast(playerId, `${member.player.name || member.player.login} is now the Keeper of ${repo.name}.`);
    }
    await this.reloadWorld();
  }

  /** Members who could be its Keeper: those on a team with the repository, or last seen able to read it. */
  private async listKeepers(playerId: string, repoName: string): Promise<void> {
    const repo = await this.keeperAuthority(playerId, repoName);
    if (!repo) return;
    const rows = await this.deps.db.orgMember.findMany({
      where: { realmId: this.realmId, player: { OR: [{ guilds: { some: { guild: { realmId: this.realmId, repos: { some: { repoId: repo.id } } } } } }, { access: { some: { repoId: repo.id, level: { in: [...READ_LEVELS] } } } }] } },
      include: { player: { select: { id: true, name: true, login: true } } },
      take: 300,
    });
    const people = rows.map((r) => keeperOf(r.player)).sort((a, b) => a.name.localeCompare(b.name));
    this.runtime.command((sim) => sim.notify(playerId, { kind: "keeper:list", repo: repo.name, people }));
  }

  /* ================= The company (Requirements 51–53) ================= */

  /** One change by one Player: decided by `applyCompany` on what the database says now, stored, then shown. */
  private async changeCompany(playerId: string, change: CompanyChange): Promise<void> {
    const { db } = this.deps;
    const before = await loadCompany(db, this.realmId);
    let githubLevel: string | undefined;
    if (change.t === "repo:set" && change.projectId !== null) {
      // Their own GitHub permission, asked of GitHub now (Requirement 51.3).
      const repo = this.repos.get(change.repo);
      const realm = await db.realm.findUnique({ where: { id: this.realmId }, select: { installationId: true, accessMode: true } });
      const me = await db.player.findUnique({ where: { id: playerId }, select: { id: true, login: true } });
      // In company mode the Project decides, not the manager's own GitHub access (Requirement 60.2).
      if (repo && me && realm?.installationId && realm.accessMode !== "company") githubLevel = await readPermission(db, this.gh, realm, repo, me, this.now());
    }
    const invite = change.t === "invite:create" ? newInviteCode() : null;
    const r = applyCompany(before, playerId, change, { now: this.now(), newId: randomUUID(), githubLevel });
    if (!r.ok) return this.toast(playerId, r.why);
    // Someone removed from the Realm may be let back in by an admin only.
    if (change.t === "invite:answer" && change.accept) {
      const who = before.invites[change.inviteId]?.usedById;
      const gone = who && (await db.removedMember.findUnique({ where: { realmId_playerId: { realmId: this.realmId, playerId: who } } }));
      if (gone && !companyRoles(before, playerId).admin) return this.toast(playerId, "Only a company admin can let them back in.");
    }
    await storeCompany(db, this.realmId, before, r.state, invite ? { codeHash: invite.codeHash } : {});
    if (invite && change.t === "invite:create") {
      const made = Object.values(r.state.invites).find((i) => !before.invites[i.id])!;
      this.runtime.command((sim) => sim.notify(playerId, { kind: "invite", code: invite.code, guildName: r.state.teams[made.guildId]!.name, login: made.login }));
    }
    // Someone already in the Realm whose email the new entry matches lands in its Guild now (Requirement 57.4).
    if (change.t === "allow:add") {
      const entry = Object.values(r.state.allowed).find((a) => !before.allowed[a.id]);
      if (entry) await this.admitMembers(entry.pattern);
    }
    await this.companyChanged(change.t === "member:remove" ? { removed: change.playerId } : {});
  }

  /** Realm members whose verified email matches a new entry: let in through it like at sign-in. */
  private async admitMembers(pattern: string): Promise<void> {
    const { db } = this.deps;
    const people = await db.player.findMany({ where: { email: pattern.startsWith("@") ? { endsWith: pattern } : pattern, memberships: { some: { realmId: this.realmId } } }, select: { id: true, name: true, login: true, email: true }, take: 300 });
    for (const p of people) {
      const before = await loadCompany(db, this.realmId);
      const r = admitBySignIn(before, { id: p.id, name: p.name || p.login, login: p.login }, p.email!, { now: this.now(), removedAt: null });
      if (r.ok) await storeCompany(db, this.realmId, before, r.state);
    }
  }

  /**
   * Someone signed in with Google and a verified email (Requirement 57.4): entries of this Realm that
   * match let them in, each once. Null when none does.
   */
  admitSignIn(who: { id: string; name: string; login: string }, email: string): Promise<{ guilds: string[]; joined: boolean } | null> {
    return this.queue.run(async () => {
      const { db } = this.deps;
      const before = await loadCompany(db, this.realmId);
      const removed = await db.removedMember.findUnique({ where: { realmId_playerId: { realmId: this.realmId, playerId: who.id } }, select: { removedAt: true } });
      const r = admitBySignIn(before, who, email, { now: this.now(), removedAt: removed?.removedAt.getTime() ?? null });
      if (!r.ok) return null;
      await storeCompany(db, this.realmId, before, r.state);
      if (r.joined || r.guilds.length) await this.companyChanged();
      return { guilds: r.guilds, joined: r.joined };
    });
  }

  /** Show the world as it is now: Guilds, access, Keepers, and Claims of people who lost a Crypt (Requirement 52.4). */
  private async companyChanged(opts: { removed?: string } = {}): Promise<void> {
    const { db } = this.deps;
    const realm = await db.realm.findUnique({ where: { id: this.realmId }, select: { installationId: true } });
    if (realm?.installationId) await refreshKeepers(db, this.gh, this.realmId, realm.installationId);
    for (const r of await db.repo.findMany({ where: { realmId: this.realmId, guilds: { some: {} }, treeSha: null }, select: { id: true } })) if (realm?.installationId) await refreshTree(db, this.gh, realm.installationId, r.id);
    await this.reloadWorld();
    if (opts.removed) {
      this.familiars.drop(opts.removed, "You are no longer a member of this Realm.");
      this.runtime.kick(opts.removed, "You are no longer a member of this Realm.");
    }
    await this.refreshAccess({ cached: true });
    await this.endLostClaims();
  }

  /** End Claims held by people who may no longer read the repository. */
  private async endLostClaims(): Promise<void> {
    const cache = new Map<string, Set<string>>();
    const lost = async (playerId: string | undefined, repo: RepoRow): Promise<boolean> => {
      if (!playerId) return false;
      let readable = cache.get(playerId);
      if (!readable) cache.set(playerId, (readable = new Set((await this.access(playerId))?.readable ?? [])));
      return !readable.has(repo.name);
    };
    for (const repo of this.repos.values()) {
      let g = this.ghosts.get(repo.id);
      const before = g;
      for (const x of Object.values(g?.ghosts ?? {})) if (await lost(x.claimantId, repo)) g = releaseGhost(g!, x.testId, x.claimantId!).state;
      if (g && g !== before) await this.commitGhosts(repo, g);
      let i = this.gremlins.get(repo.id);
      const wasI = i;
      for (const x of Object.values(i?.issues ?? {})) if (await lost(x.claimantId, repo)) i = releaseIssue(i!, x.number, x.claimantId!);
      if (i && i !== wasI) await this.commitIssues(repo, i);
    }
  }

  /** A signed-in person opened an invite link (Requirement 52.2). They needn't be a member yet. */
  useInvite(code: string, who: { id: string; name: string; login: string }): Promise<{ outcome: "joined" | "waiting"; guildName: string }> {
    return this.queue.run(async () => {
      const { db } = this.deps;
      const bad = (why = "This invite isn't valid any more. Ask for a new one.") => new HttpError(403, "bad_invite", why);
      const row = await db.invite.findUnique({ where: { codeHash: inviteHash(code) }, select: { id: true, realmId: true } });
      if (!row || row.realmId !== this.realmId) throw bad();
      const before = await loadCompany(db, this.realmId);
      const removed = !!(await db.removedMember.findUnique({ where: { realmId_playerId: { realmId: this.realmId, playerId: who.id } } }));
      const r = openInvite(before, row.id, who, { now: this.now(), removed });
      if (!r.ok) throw bad(r.why);
      const invite = r.state.invites[row.id]!;
      const team = r.state.teams[invite.guildId]!;
      if (r.state !== before) {
        await storeCompany(db, this.realmId, before, r.state);
        if (r.outcome === "joined") await this.companyChanged();
        else {
          await this.reloadWorld();
          this.toast(invite.createdById, `${who.name} opened your invite to ${team.name}. Confirm it in the Realm Map's Company tab.`);
        }
      }
      return { outcome: r.outcome, guildName: team.name };
    });
  }

  /**
   * MCP `post_notice` (Requirement 46.3): pin a note to the notice board of a Guild this Player
   * belongs to, and nothing else. A Guild they aren't in, can't see, or that doesn't exist gets
   * the same answer.
   */
  postNotice(playerId: string, guild: string, text: string): Promise<{ guildName: string }> {
    return this.queue.run(async () => {
      const access = await this.access(playerId);
      const g = this.runtime.sim.guildOf(guild.toLowerCase());
      if (!access || !g || !canPostNotice(this.factsOf(access.guilds, access.readable), g.id)) throw new HttpError(403, "not_member", `You aren't in a Guild called ${guild} here. Use the GitHub team's slug.`);
      await this.pinNotice(g.id, text.slice(0, CONFIG.noticeMaxLen));
      return { guildName: g.name };
    });
  }

  private async pinNotice(guildId: string, text: string): Promise<void> {
    const row = await this.deps.db.noticePost.create({ data: { realmId: this.realmId, guildSlug: guildId, text } });
    const guildName = this.runtime.sim.guildOf(guildId)?.name ?? guildId;
    this.runtime.command((sim) => sim.pushNotice({ id: row.id, guildName, text: row.text }, guildId));
  }

  private prunedNewsAt = 0;

  /** The Town_Crier's news is forgotten after two days (checked once an hour). */
  private async pruneNews(): Promise<void> {
    if (this.now() - this.prunedNewsAt < 3_600_000) return;
    this.prunedNewsAt = this.now();
    await this.deps.db.crierEvent.deleteMany({ where: { repo: { realmId: this.realmId }, at: { lt: BigInt(this.now() - 2 * CONFIG.crierWindowMs) } } });
  }

  /** Claims expire after 30 minutes without activity (Requirement 10.1). */
  expire(): Promise<void> {
    return this.queue.run(async () => {
      await this.pruneNews();
      for (const repo of this.repos.values()) {
        // A review that stayed out too long: time alone brings a Headless_Horseman.
        this.showCreatures(repo);
        const g = this.ghosts.get(repo.id);
        if (g) {
          const r = expireClaims(g, this.now(), CONFIG.claimTimeoutMs);
          if (r.expired.length) await this.commitGhosts(repo, r.state);
        }
        const i = this.gremlins.get(repo.id);
        if (i) {
          const next = expireIssueClaims(i, this.now(), CONFIG.claimTimeoutMs);
          if (next !== i) await this.commitIssues(repo, next);
        }
      }
      // Alliance proposals lapse after 7 days (Requirement 31.1).
      await this.publishProposals();
    });
  }

  /* ================= Lint ================= */

  /** `POST /api/lint-runs`: Spike_Traps follow lint error counts (Requirement 9.1). */
  submitLintRun(playerId: string, run: LintRunInput): Promise<{ skippedFiles: string[] }> {
    return this.queue.run(async () => {
      const repo = await this.requireReader(playerId, run.repo);
      const before = this.spikes.get(repo.id) ?? EMPTY_SPIKES;
      const res = applyLintRun(before, { runId: run.runId, runAt: clampRunAt(run.runAt, this.now()), files: run.files });
      if (res.state !== before) {
        const { db } = this.deps;
        const snap = this.snapshotWrite(repo.id, { spikes: res.state });
        await db.$transaction([
          ...Object.values(res.state.files)
            .filter((f) => before.files[f.filePath]?.runId !== f.runId || before.files[f.filePath]?.runAt !== f.runAt)
            .map((f) =>
              db.lintFile.upsert({
                where: { repoId_filePath: { repoId: repo.id, filePath: f.filePath } },
                create: { repoId: repo.id, filePath: f.filePath, errorCount: f.errorCount, lastRunAt: BigInt(f.runAt), lastRunId: f.runId },
                update: { errorCount: f.errorCount, lastRunAt: BigInt(f.runAt), lastRunId: f.runId },
              }),
            ),
          ...(snap ? [db.cryptSnapshot.upsert(snap.args)] : []),
        ]);
        snap?.done();
        this.spikes.set(repo.id, res.state);
        const files = Object.values(res.state.files);
        this.runtime.command((sim) => sim.setRepoSpikes(repo.name, files));
      }
      return { skippedFiles: res.changes.skippedFiles };
    });
  }

  /* ================= MCP (Requirement 16): read state, move the Familiar, record commits ================= */

  /**
   * Records that an agent made a commit; it never deals damage (Requirement 16.3). Only the
   * commit's GitHub author, or the author of an open pull request whose head it is, may claim it.
   * GitHub is asked before the Event_Queue, so a slow answer doesn't hold up the Realm.
   */
  async recordAgentCommit(playerId: string, repoName: string, commitSha: string): Promise<void> {
    const repo = await this.requireReader(playerId, repoName);
    const [player, realm] = await Promise.all([this.deps.db.player.findUnique({ where: { id: playerId }, select: { login: true } }), this.deps.db.realm.findUnique({ where: { id: this.realmId }, select: { installationId: true } })]);
    if (!player || !realm?.installationId) throw new HttpError(403, "not_your_commit", "RepoRealm can't check this commit's author on GitHub.");
    const who = await this.gh.commitAuthor(realm.installationId, repo, commitSha);
    const me = player.login.toLowerCase();
    const mine = !!who && (who.login?.toLowerCase() === me || who.openPrAuthors.some((a) => a.toLowerCase() === me));
    if (!mine) throw new HttpError(403, "not_your_commit", `GitHub doesn't show ${player.login} as the author of ${commitSha.slice(0, 7)} or of an open pull request whose head it is, so it can't be claimed for you.`);
    return this.queue.run(async () => {
      await this.deps.db.agentCommitClaim.upsert({ where: { repoId_commitSha: { repoId: repo.id, commitSha } }, create: { repoId: repo.id, commitSha, playerId }, update: {} });
    });
  }

  async readableRepo(playerId: string, repoName: string): Promise<string> {
    return (await this.requireReader(playerId, repoName)).name;
  }

  /* ================= The Almanac (Requirement 36) ================= */

  /**
   * A Player's read-only Almanac items due in [from, to), from the Realm's state now: their
   * Claims, milestone due dates of open issues assigned to them, and their Guilds' running
   * Blood_Moon_Hunts (Requirement 36.4). Reads only; nothing is queued or stored.
   */
  calendarItems(viewer: AlmanacViewer, range: { from: number; to: number }): CalendarItem[] {
    const sim = this.runtime.sim;
    const now = this.now();
    // A hunt ends in simulation seconds: on the wall clock that is now plus what is left, to the second.
    const hunts = sim.runningHunts().map((h) => ({ guildId: h.guildId, guildName: sim.guildOf(h.guildId)?.name ?? h.guildId, endsAt: Math.round(now / 1000 + h.endsAt - sim.time) * 1000 }));
    const repos = [...this.repos.values()].map((r) => ({ name: r.name, ghosts: this.ghosts.get(r.id) ?? EMPTY_GHOSTS, issues: this.gremlins.get(r.id) ?? EMPTY_GREMLINS }));
    return almanacItems({ repos, hunts }, viewer, range, CONFIG.claimTimeoutMs);
  }

  /** Tell a Guild's online members something, through the Game_Loop (a Guild calendar change, Requirement 36.6). */
  notifyGuild(guildId: string, notify: Notify): void {
    this.runtime.command((sim) => {
      for (const p of sim.players.values()) if (!p.isGuest && p.guilds.includes(guildId)) sim.notify(p.id, notify);
    });
  }

  /* ================= Guild settings (Requirement 13.4) ================= */

  updateGuildSettings(playerId: string, slug: string, s: GuildSettings): Promise<void> {
    return this.queue.run(async () => {
      const { db } = this.deps;
      const guild = await db.guild.findUnique({ where: { realmId_slug: { realmId: this.realmId, slug } }, include: { members: { where: { playerId } } } });
      if (!guild) throw new HttpError(404, "not_found", "No such Guild.");
      if (guild.members[0]?.role !== "maintainer" && !canManageGuild(await rolesOf(db, this.realmId, playerId), companyGuild(guild))) throw new HttpError(403, "not_guildmaster", "Only a Guildmaster can change these settings.");
      await db.guild.update({
        where: { id: guild.id },
        data: {
          ...(s.foyer ? { foyer: s.foyer } : {}),
          ...(s.openLabels ? { openLabels: s.openLabels } : {}),
          ...(s.slackUrl !== undefined ? { slackUrl: s.slackUrl } : {}),
          ...(s.color ? { color: s.color } : {}),
          ...(s.leaderboard !== undefined ? { leaderboard: s.leaderboard } : {}),
        },
      });
      await this.reloadWorld();
    });
  }

  /* ================= GitHub changes ================= */

  /** Re-sync teams, members, and repositories, then rebuild the world and re-check access (Requirement 2.8). */
  resync(): Promise<void> {
    return this.queue.run(async () => {
      const realm = await this.deps.db.realm.findUnique({ where: { id: this.realmId } });
      if (!realm?.installationId) return;
      const { keepersFailed } = await syncRealm(this.deps.db, this.gh, realm.installationId);
      if (keepersFailed.length) this.deps.log.warn({ realm: this.realmId, repos: keepersFailed }, "reading Keepers failed");
      await this.reloadWorld();
      await this.refreshAccess();
      await this.importOpenWork();
    });
  }

  /** A push to a default branch: re-read the tree, drop Ghosts of deleted test files, rebuild the Crypt (Requirements 4.7, 6.7). */
  push(repoId: number, ref: string): Promise<void> {
    return this.queue.run(async () => {
      const { db } = this.deps;
      const row = await db.repo.findUnique({ where: { id: repoId }, include: { realm: true } });
      if (!row || row.realmId !== this.realmId || ref !== `refs/heads/${row.defaultBranch}` || !row.realm.installationId) return;
      const changed = await refreshTree(db, this.gh, row.realm.installationId, repoId);
      if (!changed) return;
      const repo = this.repoById(repoId) ?? { id: row.id, name: row.name, fullName: row.fullName, defaultBranch: row.defaultBranch, private: row.private, headSha: row.headSha };
      let state = this.ghosts.get(repo.id) ?? EMPTY_GHOSTS;
      const banished: GhostChanges["banished"] = [];
      for (const file of changed.removed) {
        const r = applyFileDeleted(state, file);
        state = r.state;
        banished.push(...r.changes.banished);
      }
      if (changed.codeowners && (await refreshKeepers(db, this.gh, this.realmId, row.realm.installationId, [repoId])).length) this.deps.log.warn({ realm: this.realmId, repo: repo.name }, "reading the Keeper failed");
      if (changed.removed.length) await db.lintFile.deleteMany({ where: { repoId, filePath: { in: changed.removed } } });
      await this.reloadWorld();
      await this.commitGhosts(repo, state, { risen: [], banished });
    });
  }

  private async reloadWorld(): Promise<void> {
    const world = await buildWorld(this.deps.db, this.realmId);
    if (!world) return;
    const rows = await this.deps.db.repo.findMany({ where: { realmId: this.realmId } });
    this.repos = new Map(rows.map((r) => [r.name, { id: r.id, name: r.name, fullName: r.fullName, defaultBranch: r.defaultBranch, private: r.private, headSha: r.headSha }]));
    this.runtime.command((sim) => sim.setWorld(world));
    await this.refreshLeaderboards();
  }

  /* ================= Leaderboard (Requirement 29) ================= */

  /** Re-read who opted in and their Guilds, then send every Guild's rankings to the simulation. */
  private async refreshLeaderboards(): Promise<void> {
    const rows = await this.deps.db.guildMember.findMany({ where: { guild: { realmId: this.realmId } }, select: { guild: { select: { slug: true } }, player: { select: { id: true, name: true, login: true, settings: true } } } });
    const next = new Map<string, { name: string; guilds: string[] }>();
    for (const r of rows) {
      if (!optedInOf(r.player.settings)) continue;
      const cur = next.get(r.player.id) ?? { name: r.player.name || r.player.login, guilds: [] };
      cur.guilds.push(r.guild.slug);
      next.set(r.player.id, cur);
    }
    this.optedIn = next;
    this.runtime.command((sim) => this.showLeaderboards(sim));
  }

  /** Each Guild's opted-in members ranked by ledger XP: finished work only, no presence. */
  private showLeaderboards(sim: RealmRuntime["sim"]): void {
    const xp = totals(this.ledger);
    for (const g of sim.world.guilds) {
      const people = [...this.optedIn].filter(([, p]) => p.guilds.includes(g.id)).map(([id, p]) => ({ id, name: p.name, xp: xp.get(id) ?? 0 }));
      sim.setLeaderboard(g.id, rankLeaderboard(people));
    }
  }

  /* ================= Loot (Requirement 30) ================= */

  /**
   * A completed, green check suite for a commit on the default branch. When every suite on the
   * commit passed, its author gets a Loot_Buff and the Room it changed most gets a Loot_Chest,
   * once per commit however often the event arrives.
   */
  greenPush(repoId: number, sha: string): Promise<void> {
    return this.queue.run(async () => {
      const { db } = this.deps;
      const repo = this.repoById(repoId);
      if (!repo) return;
      const before = this.loot.get(repo.id) ?? EMPTY_LOOT;
      if (sha in before.grants) return;
      const realm = await db.realm.findUnique({ where: { id: this.realmId } });
      if (!realm?.installationId) return;
      const checks = await this.gh.commitChecks(realm.installationId, repo, sha);
      if (!checks.green) return;
      const authorId = await this.playerByLogin(checks.authorLogin ?? undefined);
      const wr = this.runtime.sim.world.repos[repo.name];
      const rooms = wr ? generateCryptLayout({ repo: repo.name, files: wr.files, at: wr.at }).rooms.map((r) => r.id) : [""];
      const res = applyGreenPush(before, { repo: repo.name, sha, authorId, changedFiles: checks.changedFiles, rooms, at: this.now() });
      const g = res.changes.granted;
      if (!g) return;
      const created = await db.lootGrant.createMany({ data: [{ repoId: repo.id, commitSha: sha, playerId: g.playerId ?? null, room: g.room, chestId: g.chestId, buffUntil: new Date(g.buffUntil), chestUntil: new Date(g.chestUntil) }], skipDuplicates: true });
      this.loot.set(repo.id, res.state);
      // Already granted before a restart (older than the loaded window): nothing new.
      if (created.count === 0) return;
      if (g.playerId) this.buffs.set(g.playerId, Math.max(this.buffs.get(g.playerId) ?? 0, g.buffUntil));
      const author = g.playerId ? await db.player.findUnique({ where: { id: g.playerId }, select: { name: true, login: true } }) : null;
      const by = author?.name || author?.login || checks.authorLogin || "Someone";
      this.runtime.command((sim) => {
        if (g.playerId) sim.grantBuff(g.playerId, (g.buffUntil - g.at) / 1000);
        sim.addLootChest(repo.name, g.chestId, g.room, (g.chestUntil - g.at) / 1000, { by });
      });
    });
  }

  /** A Player (re)joined: their Loot_Buff comes back with the time it has left. */
  reapplyBuff(playerId: string): void {
    const left = (this.buffs.get(playerId) ?? 0) - this.now();
    if (left <= 0) return;
    this.runtime.command((sim) => sim.grantBuff(playerId, left / 1000, { quiet: true }));
  }

  /** Recompute every connected Player's Guilds and readable Crypts; remove people who left the organization. */
  private async refreshAccess(opts: { cached?: boolean } = {}): Promise<void> {
    for (const playerId of this.runtime.connectedPlayers()) {
      const a = await this.access(playerId, { fresh: !opts.cached });
      if (!a) {
        this.runtime.kick(playerId, "You are no longer a member of this Realm.");
        continue;
      }
      this.runtime.command((sim) => sim.setAccess(playerId, { guilds: a.guilds, readable: a.readable, guild: a.guilds[0] ?? "", guildmasterOf: a.guildmasterOf, admin: a.admin }));
    }
  }
}

/* ================= Rows and writes (shared with the persist-only path in offline.ts) ================= */

/** A repository's Ghost state from its stored rows. */
export function ghostStateOf(r: { testFiles: { testFile: string; lastRunAt: bigint; lastRunId: string }[]; ghosts: { testId: string; testFile: string; message: string; claimantId: string | null; claimedAt: Date | null }[] }): GhostState {
  return {
    files: Object.fromEntries(r.testFiles.map((f) => [f.testFile, { runAt: Number(f.lastRunAt), runId: f.lastRunId }])),
    ghosts: Object.fromEntries(r.ghosts.map((x) => [x.testId, { testId: x.testId, testFile: x.testFile, message: x.message, ...(x.claimantId ? { claimantId: x.claimantId, claimedAt: x.claimedAt?.getTime() ?? 0 } : {}) }])),
  };
}

export function issueEventOf(gi: GhIssue): IssueEvent {
  return {
    number: gi.number,
    title: gi.title,
    state: gi.state,
    labels: gi.labels,
    body: gi.body,
    url: gi.url,
    updatedAt: gi.updatedAt,
    ...(gi.closedBy ? { closedBy: gi.closedBy } : {}),
    ...(gi.closedAt !== undefined ? { closedAt: gi.closedAt } : {}),
    ...(gi.assignees.length ? { assignees: gi.assignees } : {}),
    ...(gi.milestone ? { milestone: gi.milestone } : {}),
  };
}

export function prEventOf(repo: { defaultBranch: string }, p: GhPull): PrEvent {
  return { number: p.number, title: p.title, state: p.state, toDefault: p.baseRef === repo.defaultBranch, headSha: p.headSha, url: p.url, updatedAt: p.updatedAt };
}

/** Stored creature facts, or none when they are missing or not in the expected shape. */
export function creatureFactsOf(json: unknown): CreatureFacts {
  const parsed = json ? CreatureFactsSchema.safeParse(json) : null;
  return parsed?.success ? (parsed.data as CreatureFacts) : EMPTY_CREATURES;
}

export function pullFactOf(p: GhPull, markedReady = false): PullFactEvent {
  return { number: p.number, title: p.title, url: p.url, author: p.author ?? "", open: p.state === "open", draft: !!p.draft, createdAt: p.createdAt ?? p.updatedAt, updatedAt: p.updatedAt, ...(markedReady ? { markedReady } : {}) };
}

export async function writeCreatures(tx: Tx, repoId: number, facts: CreatureFacts): Promise<void> {
  await tx.repo.update({ where: { id: repoId }, data: { creatureFacts: facts as unknown as Prisma.InputJsonObject } });
}

/** The Town_Crier's news of one change (Requirement 46), with the change itself. Old news isn't kept. */
export async function writeNews(tx: Tx, repoId: number, events: readonly CrierEvent[], now: number): Promise<void> {
  const fresh = events.filter((e) => e.at > now - 2 * CONFIG.crierWindowMs);
  if (fresh.length) await tx.crierEvent.createMany({ data: fresh.map((e) => ({ repoId, kind: e.kind, at: BigInt(e.at) })) });
}

export async function writeGhosts(tx: Tx, repoId: number, before: GhostState, after: GhostState): Promise<void> {
  for (const [file, run] of Object.entries(after.files)) {
    const prev = before.files[file];
    if (prev && prev.runAt === run.runAt && prev.runId === run.runId) continue;
    await tx.testFileState.upsert({
      where: { repoId_testFile: { repoId, testFile: file } },
      create: { repoId, testFile: file, lastRunAt: BigInt(run.runAt), lastRunId: run.runId },
      update: { lastRunAt: BigInt(run.runAt), lastRunId: run.runId },
    });
  }
  const goneFiles = Object.keys(before.files).filter((f) => !(f in after.files));
  if (goneFiles.length) await tx.testFileState.deleteMany({ where: { repoId, testFile: { in: goneFiles } } });
  const gone = Object.keys(before.ghosts).filter((id) => !(id in after.ghosts));
  if (gone.length) await tx.ghost.deleteMany({ where: { repoId, testId: { in: gone } } });
  for (const g of Object.values(after.ghosts)) {
    if (JSON.stringify(before.ghosts[g.testId]) === JSON.stringify(g)) continue;
    const data = { testFile: g.testFile, message: g.message, claimantId: g.claimantId ?? null, claimedAt: g.claimedAt !== undefined ? new Date(g.claimedAt) : null };
    await tx.ghost.upsert({ where: { repoId_testId: { repoId, testId: g.testId } }, create: { repoId, testId: g.testId, ...data }, update: data });
  }
}

export async function writeIssues(tx: Tx, repoId: number, before: GremlinState, after: GremlinState): Promise<void> {
  for (const r of Object.values(after.issues)) {
    if (JSON.stringify(before.issues[r.number]) === JSON.stringify(r)) continue;
    const data = {
      title: r.title,
      state: r.state,
      labels: r.labels,
      roomHint: r.roomHint,
      url: r.url,
      updatedAt: BigInt(r.updatedAt),
      version: r.version,
      closedBy: r.closedBy ?? null,
      closedAt: r.closedAt !== undefined ? BigInt(r.closedAt) : null,
      claimantId: r.claimantId ?? null,
      claimedAt: r.claimedAt !== undefined ? new Date(r.claimedAt) : null,
      assignees: r.assignees ?? [],
      milestoneTitle: r.milestone?.title ?? null,
      milestoneDueOn: r.milestone && r.milestone.dueOn !== null ? BigInt(r.milestone.dueOn) : null,
    };
    await tx.issue.upsert({ where: { repoId_number: { repoId, number: r.number } }, create: { repoId, number: r.number, ...data }, update: data });
  }
}

export async function writePulls(tx: Tx, repoId: number, before: LichState, after: LichState): Promise<void> {
  for (const p of Object.values(after.prs)) {
    if (JSON.stringify(before.prs[p.number]) === JSON.stringify(p)) continue;
    const data = {
      title: p.title,
      state: p.state,
      toDefault: p.toDefault,
      headSha: p.headSha,
      url: p.url,
      updatedAt: BigInt(p.updatedAt),
      version: p.version,
      lastRunAt: p.lastRun ? BigInt(p.lastRun.runAt) : null,
      lastRunId: p.lastRun?.runId ?? null,
      failing: p.failing ?? undefined,
      fallbackChecks: p.fallbackChecks ?? null,
      hp: p.hp,
      maxHp: p.maxHp,
      status: p.status,
    };
    await tx.pullRequest.upsert({ where: { repoId_number: { repoId, number: p.number } }, create: { repoId, number: p.number, ...data }, update: data });
  }
}

/** Whether a Player's stored settings opt them in to the leaderboard (default off). */
function optedInOf(settings: unknown): boolean {
  return !!settings && typeof settings === "object" && (settings as { leaderboard?: unknown }).leaderboard === true;
}

export function issueRow(x: {
  number: number;
  title: string;
  state: string;
  labels: string[];
  roomHint: string;
  url: string;
  updatedAt: bigint;
  version: string;
  closedBy: string | null;
  closedAt: bigint | null;
  claimantId: string | null;
  claimedAt: Date | null;
  assignees: string[] | null;
  milestoneTitle: string | null;
  milestoneDueOn: bigint | null;
}): IssueRec {
  // Same key order as applyIssueEvent builds, so an unchanged record compares equal (writeIssues).
  return {
    number: x.number,
    title: x.title,
    state: x.state === "closed" ? "closed" : "open",
    labels: x.labels,
    roomHint: x.roomHint,
    url: x.url,
    updatedAt: Number(x.updatedAt),
    version: x.version,
    ...(x.assignees?.length ? { assignees: x.assignees } : {}),
    ...(x.milestoneTitle !== null ? { milestone: { title: x.milestoneTitle, dueOn: x.milestoneDueOn !== null ? Number(x.milestoneDueOn) : null } } : {}),
    ...(x.closedBy ? { closedBy: x.closedBy } : {}),
    ...(x.closedAt !== null ? { closedAt: Number(x.closedAt) } : {}),
    ...(x.claimantId ? { claimantId: x.claimantId, claimedAt: x.claimedAt?.getTime() ?? 0 } : {}),
  };
}

export function prRow(x: { number: number; title: string; state: string; toDefault: boolean; headSha: string; url: string; updatedAt: bigint; version: string; lastRunAt: bigint | null; lastRunId: string | null; failing: unknown; fallbackChecks: number | null; hp: number; maxHp: number; status: string }): PrRec {
  return {
    number: x.number,
    title: x.title,
    state: x.state === "merged" ? "merged" : x.state === "closed" ? "closed" : "open",
    toDefault: x.toDefault,
    headSha: x.headSha,
    url: x.url,
    updatedAt: Number(x.updatedAt),
    version: x.version,
    ...(x.lastRunAt !== null && x.lastRunId ? { lastRun: { runAt: Number(x.lastRunAt), runId: x.lastRunId } } : {}),
    failing: Array.isArray(x.failing) ? (x.failing as string[]) : null,
    ...(x.fallbackChecks !== null ? { fallbackChecks: x.fallbackChecks } : {}),
    hp: x.hp,
    maxHp: x.maxHp,
    status: (["none", "active", "defeated", "dismissed"].includes(x.status) ? x.status : "none") as PrRec["status"],
  };
}
