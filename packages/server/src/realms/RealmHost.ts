import {
  applyFileDeleted,
  applyLintRun,
  applyTestRun,
  claimGhost,
  CONFIG,
  EMPTY_GHOSTS,
  EMPTY_SPIKES,
  expireClaims,
  releaseGhost,
  touchClaims,
  type GhostChanges,
  type GhostState,
  type HostEvent,
  type SpikeState,
} from "@reporealm/shared";
import type { LintRunInput, TestRunInput } from "@reporealm/shared/schemas";
import type { Logger } from "pino";
import type { Db } from "../db.ts";
import type { GitHubApi } from "../github/api.ts";
import { refreshTree, syncRealm } from "../github/sync.ts";
import { EventQueue } from "../runtime/EventQueue.ts";
import { RealmRuntime, realScheduler, type Scheduler } from "../runtime/RealmRuntime.ts";
import { buildWorld, playerAccess, type PlayerAccess } from "./world.ts";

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
}

export interface HostDeps {
  db: Db;
  gh: GitHubApi;
  log: Logger;
  allowDebug: boolean;
  scheduler?: Scheduler;
  now?: () => number;
}

/**
 * A synced GitHub Realm on the Server: its simulation (RealmRuntime) and its serial
 * Event_Queue. Every state-changing event (Test_Run, Lint_Run, Claim, sync, push) is
 * handled one at a time: run the pure reducer, persist the result in one transaction, then
 * push a WorldCommand to the simulation (architecture rules 3 and 4).
 */
export class RealmHost {
  readonly queue = new EventQueue();
  runtime!: RealmRuntime;
  private repos = new Map<string, RepoRow>();
  private ghosts = new Map<number, GhostState>();
  private spikes = new Map<number, SpikeState>();
  private stops: (() => void)[] = [];
  private now: () => number;

  private constructor(
    readonly realmId: string,
    private deps: HostDeps,
  ) {
    this.now = deps.now ?? Date.now;
  }

  static async load(realmId: string, deps: HostDeps): Promise<RealmHost | null> {
    const world = await buildWorld(deps.db, realmId);
    if (!world) return null;
    const host = new RealmHost(realmId, deps);
    const scheduler = deps.scheduler ?? realScheduler;
    host.runtime = new RealmRuntime(scheduler, { world, allowDebug: deps.allowDebug, onHostEvent: (e) => host.onHostEvent(e) });
    await host.loadEnemies();
    host.runtime.start();
    host.stops.push(scheduler.every(60_000, () => void host.expire().catch((err) => deps.log.error({ err, realm: realmId }, "claim expiry failed"))));
    return host;
  }

  stop(): void {
    for (const s of this.stops.splice(0)) s();
    this.runtime.stop();
  }

  get name(): string {
    return this.runtime.sim.world.name;
  }

  /** Read repositories, Ghosts, and lint state from the database into the simulation. */
  private async loadEnemies(): Promise<void> {
    const { db } = this.deps;
    const rows = await db.repo.findMany({ where: { realmId: this.realmId }, include: { ghosts: true, testFiles: true, lintFiles: true } });
    this.repos.clear();
    for (const r of rows) {
      this.repos.set(r.name, { id: r.id, name: r.name, fullName: r.fullName });
      const g: GhostState = {
        files: Object.fromEntries(r.testFiles.map((f) => [f.testFile, { runAt: Number(f.lastRunAt), runId: f.lastRunId }])),
        ghosts: Object.fromEntries(
          r.ghosts.map((x) => [x.testId, { testId: x.testId, testFile: x.testFile, message: x.message, ...(x.claimantId ? { claimantId: x.claimantId, claimedAt: x.claimedAt?.getTime() ?? 0 } : {}) }]),
        ),
      };
      const s: SpikeState = { files: Object.fromEntries(r.lintFiles.map((f) => [f.filePath, { filePath: f.filePath, errorCount: f.errorCount, runAt: Number(f.lastRunAt), runId: f.lastRunId }])) };
      this.ghosts.set(r.id, g);
      this.spikes.set(r.id, s);
      this.runtime.command((sim) => {
        sim.setRepoGhosts(r.name, Object.values(g.ghosts));
        sim.setRepoSpikes(r.name, Object.values(s.files));
      });
    }
  }

  repoFor(nameOrFullName: string): RepoRow | undefined {
    const direct = this.repos.get(nameOrFullName);
    if (direct) return direct;
    const lower = nameOrFullName.toLowerCase();
    return [...this.repos.values()].find((r) => r.fullName.toLowerCase() === lower || r.name.toLowerCase() === lower);
  }

  access(playerId: string, opts: { fresh?: boolean } = {}): Promise<PlayerAccess | null> {
    return playerAccess(this.deps.db, this.deps.gh, this.realmId, playerId, opts);
  }

  private async requireReader(playerId: string, repoName: string): Promise<RepoRow> {
    const repo = this.repoFor(repoName);
    if (!repo) throw new HttpError(404, "unknown_repo", `This Realm has no repository named ${repoName}.`);
    const access = await this.access(playerId);
    if (!access?.readable.includes(repo.name)) throw new HttpError(403, "no_access", `GitHub doesn't give you read access to ${repo.fullName}.`);
    return repo;
  }

  /* ================= Ghosts ================= */

  private async persistGhosts(repoId: number, before: GhostState, after: GhostState): Promise<void> {
    const { db } = this.deps;
    const ops = [];
    for (const [file, run] of Object.entries(after.files)) {
      const prev = before.files[file];
      if (prev && prev.runAt === run.runAt && prev.runId === run.runId) continue;
      ops.push(
        db.testFileState.upsert({
          where: { repoId_testFile: { repoId, testFile: file } },
          create: { repoId, testFile: file, lastRunAt: BigInt(run.runAt), lastRunId: run.runId },
          update: { lastRunAt: BigInt(run.runAt), lastRunId: run.runId },
        }),
      );
    }
    const goneFiles = Object.keys(before.files).filter((f) => !(f in after.files));
    if (goneFiles.length) ops.push(db.testFileState.deleteMany({ where: { repoId, testFile: { in: goneFiles } } }));
    const gone = Object.keys(before.ghosts).filter((id) => !(id in after.ghosts));
    if (gone.length) ops.push(db.ghost.deleteMany({ where: { repoId, testId: { in: gone } } }));
    for (const g of Object.values(after.ghosts)) {
      if (JSON.stringify(before.ghosts[g.testId]) === JSON.stringify(g)) continue;
      const data = { testFile: g.testFile, message: g.message, claimantId: g.claimantId ?? null, claimedAt: g.claimedAt !== undefined ? new Date(g.claimedAt) : null };
      ops.push(db.ghost.upsert({ where: { repoId_testId: { repoId, testId: g.testId } }, create: { repoId, testId: g.testId, ...data }, update: data }));
    }
    if (ops.length) await db.$transaction(ops);
  }

  private async commitGhosts(repo: RepoRow, next: GhostState, changes?: Pick<GhostChanges, "risen" | "banished">, after?: (sim: RealmRuntime["sim"]) => void): Promise<void> {
    const before = this.ghosts.get(repo.id) ?? EMPTY_GHOSTS;
    if (next !== before) await this.persistGhosts(repo.id, before, next);
    this.ghosts.set(repo.id, next);
    this.runtime.command((sim) => {
      sim.setRepoGhosts(repo.name, Object.values(next.ghosts), changes);
      after?.(sim);
    });
  }

  /** `POST /api/test-runs`: apply a Test_Run (Requirement 6). */
  submitTestRun(playerId: string, run: TestRunInput): Promise<{ skippedFiles: string[] }> {
    return this.queue.run(async () => {
      const repo = await this.requireReader(playerId, run.repo);
      const before = this.ghosts.get(repo.id) ?? EMPTY_GHOSTS;
      const res = applyTestRun(before, { runId: run.runId, runAt: run.runAt, testFiles: run.testFiles, results: run.results });
      const next = touchClaims(res.state, playerId, res.changes.appliedFiles, this.now());
      await this.commitGhosts(repo, next, res.changes);
      return { skippedFiles: res.changes.skippedFiles };
    });
  }

  /** Claims from the world go through the queue too (they change enemy state). */
  private onHostEvent(e: HostEvent): void {
    void this.queue
      .run(async () => {
        const repo = this.repoFor(e.repo);
        if (!repo) return;
        const before = this.ghosts.get(repo.id) ?? EMPTY_GHOSTS;
        const entityId = `ghost:${repo.name}:${e.testId}`;
        if (e.kind === "claim") {
          const r = claimGhost(before, e.testId, e.playerId, this.now());
          if (!r.ok) {
            this.runtime.command((sim) => sim.claimFeedback(e.playerId, entityId, false));
            return;
          }
          await this.commitGhosts(repo, r.state, undefined, (sim) => sim.claimFeedback(e.playerId, entityId, true));
        } else {
          const r = releaseGhost(before, e.testId, e.playerId);
          if (r.released) await this.commitGhosts(repo, r.state);
        }
      })
      .catch((err) => this.deps.log.error({ err, realm: this.realmId }, "claim failed"));
  }

  /** Claims expire after 30 minutes without activity (Requirement 10.1). */
  expire(): Promise<void> {
    return this.queue.run(async () => {
      for (const repo of this.repos.values()) {
        const before = this.ghosts.get(repo.id);
        if (!before) continue;
        const r = expireClaims(before, this.now(), CONFIG.claimTimeoutMs);
        if (r.expired.length) await this.commitGhosts(repo, r.state);
      }
    });
  }

  /* ================= Lint ================= */

  /** `POST /api/lint-runs`: Spike_Traps follow lint error counts (Requirement 9.1). */
  submitLintRun(playerId: string, run: LintRunInput): Promise<{ skippedFiles: string[] }> {
    return this.queue.run(async () => {
      const repo = await this.requireReader(playerId, run.repo);
      const before = this.spikes.get(repo.id) ?? EMPTY_SPIKES;
      const res = applyLintRun(before, { runId: run.runId, runAt: run.runAt, files: run.files });
      if (res.state !== before) {
        const { db } = this.deps;
        await db.$transaction(
          Object.values(res.state.files)
            .filter((f) => before.files[f.filePath]?.runId !== f.runId || before.files[f.filePath]?.runAt !== f.runAt)
            .map((f) =>
              db.lintFile.upsert({
                where: { repoId_filePath: { repoId: repo.id, filePath: f.filePath } },
                create: { repoId: repo.id, filePath: f.filePath, errorCount: f.errorCount, lastRunAt: BigInt(f.runAt), lastRunId: f.runId },
                update: { errorCount: f.errorCount, lastRunAt: BigInt(f.runAt), lastRunId: f.runId },
              }),
            ),
        );
        this.spikes.set(repo.id, res.state);
        const files = Object.values(res.state.files);
        this.runtime.command((sim) => sim.setRepoSpikes(repo.name, files));
      }
      return { skippedFiles: res.changes.skippedFiles };
    });
  }

  /* ================= GitHub changes ================= */

  /** Re-sync teams, members, and repositories, then rebuild the world and re-check access (Requirement 2.8). */
  resync(): Promise<void> {
    return this.queue.run(async () => {
      const realm = await this.deps.db.realm.findUnique({ where: { id: this.realmId } });
      if (!realm?.installationId) return;
      await syncRealm(this.deps.db, this.deps.gh, realm.installationId);
      await this.reloadWorld();
      await this.refreshAccess();
    });
  }

  /** A push to a default branch: re-read the tree, drop Ghosts of deleted test files, rebuild the Crypt (Requirements 4.7, 6.7). */
  push(repoId: number, ref: string): Promise<void> {
    return this.queue.run(async () => {
      const { db, gh } = this.deps;
      const row = await db.repo.findUnique({ where: { id: repoId }, include: { realm: true } });
      if (!row || row.realmId !== this.realmId || ref !== `refs/heads/${row.defaultBranch}` || !row.realm.installationId) return;
      const changed = await refreshTree(db, gh, row.realm.installationId, repoId);
      if (!changed) return;
      const repo = { id: row.id, name: row.name, fullName: row.fullName };
      let state = this.ghosts.get(repo.id) ?? EMPTY_GHOSTS;
      const banished: GhostChanges["banished"] = [];
      for (const file of changed.removed) {
        const r = applyFileDeleted(state, file);
        state = r.state;
        banished.push(...r.changes.banished);
      }
      if (changed.removed.length) await db.lintFile.deleteMany({ where: { repoId, filePath: { in: changed.removed } } });
      await this.reloadWorld();
      await this.commitGhosts(repo, state, { risen: [], banished });
    });
  }

  private async reloadWorld(): Promise<void> {
    const world = await buildWorld(this.deps.db, this.realmId);
    if (!world) return;
    const rows = await this.deps.db.repo.findMany({ where: { realmId: this.realmId } });
    this.repos = new Map(rows.map((r) => [r.name, { id: r.id, name: r.name, fullName: r.fullName }]));
    this.runtime.command((sim) => sim.setWorld(world));
  }

  /** Recompute every connected Player's Guilds and readable Crypts; remove people who left the organization. */
  private async refreshAccess(): Promise<void> {
    for (const playerId of this.runtime.connectedPlayers()) {
      const a = await this.access(playerId, { fresh: true });
      if (!a) {
        this.runtime.kick(playerId, "You are no longer a member of this organization on GitHub.");
        continue;
      }
      this.runtime.command((sim) => sim.setAccess(playerId, { guilds: a.guilds, readable: a.readable, guild: a.guilds[0] ?? "" }));
    }
  }
}
