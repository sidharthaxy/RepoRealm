import {
  applyCheckSuite,
  applyFileDeleted,
  applyGreenPush,
  applyIssueEvent,
  applyPrEvent,
  applyPullFact,
  applyReview,
  applySuite,
  awardFor,
  EMPTY_LEDGER,
  EMPTY_LOOT,
  generateCryptLayout,
  ghostNews,
  gremlinNews,
  lichNews,
  recordAwards,
  type CreatureFacts,
  type FinishedWork,
  type GremlinState,
  type LichChanges,
  type LichState,
  type RepoFile,
  type ReviewEvent,
  type SuiteEvent,
} from "@reporealm/shared";
import type { Db } from "../db.ts";
import { timedGitHub, type GhIssue, type GhPull, type GitHubApi } from "../github/api.ts";
import { refreshTree } from "../github/sync.ts";
import { refreshKeepers } from "./keepers.ts";
import { creatureFactsOf, ghostStateOf, issueEventOf, issueRow, prEventOf, prRow, pullFactOf, writeCreatures, writeGhosts, writeIssues, writeNews, writePulls, type Tx } from "./RealmHost.ts";

/**
 * Webhook changes for a GitHub Realm that isn't loaded (nobody is in it), so a webhook never
 * loads one. The same pure reducers the host uses run on the stored state of the one
 * repository the event names, and the result, with any XP_Ledger rows, is written in one
 * transaction; there is no world to command. Realms runs these one at a time per Realm, and
 * a later load waits for them, so the next host reads their result.
 */

async function playerByLogin(db: Db, login: string | undefined): Promise<string | undefined> {
  if (!login) return undefined;
  const p = await db.player.findFirst({ where: { login: { equals: login, mode: "insensitive" } }, select: { id: true } });
  return p?.id;
}

/** XP_Ledger rows for finished work; the ledger's unique event keys keep each award to once. */
function writeAwards(tx: Tx, realmId: string, work: FinishedWork[]): Promise<unknown> {
  // Within one event, the same key twice counts once (as recordAwards does for the host).
  const { added: awards } = recordAwards(EMPTY_LEDGER, work.map(awardFor));
  if (!awards.length) return Promise.resolve();
  return tx.xpEvent.createMany({ data: awards.map((a) => ({ realmId, eventKey: a.eventKey, playerId: a.playerId, amount: a.amount, reason: a.reason })), skipDuplicates: true });
}

/** An `issues` webhook: the Gremlin's stored state, and 40 XP for whoever closed it (Requirement 10.2). */
export async function persistIssue(db: Db, realmId: string, repoId: number, gi: GhIssue): Promise<void> {
  const repo = await db.repo.findUnique({ where: { id: repoId }, include: { issues: true } });
  if (!repo || repo.realmId !== realmId) return;
  const before: GremlinState = { issues: Object.fromEntries(repo.issues.map((x) => [x.number, issueRow(x)])) };
  const res = applyIssueEvent(before, issueEventOf(gi));
  if (res.state === before) return;
  const work: FinishedWork[] = [];
  for (const c of res.changes.closed) {
    const playerId = await playerByLogin(db, res.state.issues[c.number]?.closedBy);
    if (playerId) work.push({ kind: "gremlin", repo: repo.name, number: c.number, closedAt: res.state.issues[c.number]?.closedAt ?? gi.updatedAt, playerId });
  }
  await db.$transaction(async (tx) => {
    await writeIssues(tx, repoId, before, res.state);
    await writeNews(tx, repoId, gremlinNews(repo.name, res.changes, Date.now()), Date.now());
    await writeAwards(tx, realmId, work);
  });
}

type LichRepo = { id: number; name: string; pulls: Parameters<typeof prRow>[0][]; guilds: { guild: { slug: string } }[] };

/** A Merge_Lich change, with the trophies and damage XP the host would write. */
async function persistLich(db: Db, realmId: string, repo: LichRepo, apply: (s: LichState) => { state: LichState; changes: LichChanges }, facts?: { before: CreatureFacts; after: CreatureFacts }): Promise<void> {
  const before: LichState = { prs: Object.fromEntries(repo.pulls.map((x) => [x.number, prRow(x)])) };
  const res = apply(before);
  const factsChanged = !!facts && facts.after !== facts.before;
  if (res.state === before && !factsChanged) return;
  const work: FinishedWork[] = res.changes.damaged.filter((d) => d.by).map((d) => ({ kind: "lich", repo: repo.name, pr: d.pr, runId: d.runId, playerId: d.by!, amount: d.amount }));
  const trophies = res.changes.defeated.flatMap((pr) => repo.guilds.map((g) => ({ realmId, guildSlug: g.guild.slug, title: `Lich Slayer · ${repo.name} #${pr.number}` })));
  await db.$transaction(async (tx) => {
    await writePulls(tx, repo.id, before, res.state);
    if (factsChanged) await writeCreatures(tx, repo.id, facts.after);
    await writeNews(tx, repo.id, lichNews(repo.name, res.changes, Date.now()), Date.now());
    await writeAwards(tx, realmId, work);
    if (trophies.length) await tx.trophy.createMany({ data: trophies });
  });
}

const lichRepo = { pulls: true, guilds: { include: { guild: { select: { slug: true } } } } } as const;

/** A `pull_request` webhook. */
export async function persistPull(db: Db, realmId: string, repoId: number, p: GhPull, markedReady = false): Promise<void> {
  const repo = await db.repo.findUnique({ where: { id: repoId }, include: lichRepo });
  if (!repo || repo.realmId !== realmId) return;
  const before = creatureFactsOf(repo.creatureFacts);
  await persistLich(db, realmId, repo, (s) => applyPrEvent(s, prEventOf(repo, p)), { before, after: applyPullFact(before, pullFactOf(p, markedReady)) });
}

async function persistCreatures(db: Db, realmId: string, repoId: number, apply: (s: CreatureFacts) => CreatureFacts): Promise<void> {
  const repo = await db.repo.findUnique({ where: { id: repoId }, select: { realmId: true, creatureFacts: true } });
  if (!repo || repo.realmId !== realmId) return;
  const before = creatureFactsOf(repo.creatureFacts);
  const after = apply(before);
  if (after !== before) await db.$transaction((tx) => writeCreatures(tx, repoId, after));
}

/** A `pull_request_review` webhook: a review was submitted (Requirement 43.1). */
export function persistReview(db: Db, realmId: string, repoId: number, e: ReviewEvent): Promise<void> {
  return persistCreatures(db, realmId, repoId, (s) => applyReview(s, e));
}

/** A completed `check_suite` on the default branch (Requirement 43.3). */
export function persistSuite(db: Db, realmId: string, repoId: number, e: SuiteEvent): Promise<void> {
  return persistCreatures(db, realmId, repoId, (s) => applySuite(s, e));
}

/** A completed `check_suite` on pull requests: failed check runs stand in for Test_Runs (Requirement 8.6). */
export async function persistCheckSuite(db: Db, gh: GitHubApi, realmId: string, repoId: number, suiteId: number, prNumbers: number[]): Promise<void> {
  const repo = await db.repo.findUnique({ where: { id: repoId }, include: { ...lichRepo, realm: true } });
  if (!repo || repo.realmId !== realmId || !repo.realm.installationId || prNumbers.length === 0) return;
  const failed = await timedGitHub(gh).failedChecks(repo.realm.installationId, repo, suiteId);
  await persistLich(db, realmId, repo, (s) => applyCheckSuite(s, { prNumbers, failed }));
}

/** A push to the default branch: the new tree, and no Ghosts or spike traps for deleted files (Requirements 4.7, 6.7). */
export async function persistPush(db: Db, gh: GitHubApi, realmId: string, repoId: number, ref: string): Promise<void> {
  const row = await db.repo.findUnique({ where: { id: repoId }, include: { realm: true } });
  if (!row || row.realmId !== realmId || ref !== `refs/heads/${row.defaultBranch}` || !row.realm.installationId) return;
  const changed = await refreshTree(db, timedGitHub(gh), row.realm.installationId, repoId);
  if (changed?.codeowners) await refreshKeepers(db, timedGitHub(gh), realmId, row.realm.installationId, [repoId]);
  if (!changed?.removed.length) return;
  const stored = await db.repo.findUniqueOrThrow({ where: { id: repoId }, include: { ghosts: true, testFiles: true } });
  const before = ghostStateOf(stored);
  let state = before;
  let banished = 0;
  for (const file of changed.removed) {
    const r = applyFileDeleted(state, file);
    state = r.state;
    banished += r.changes.banished.length;
  }
  await db.$transaction(async (tx) => {
    if (state !== before) await writeGhosts(tx, repoId, before, state);
    await writeNews(tx, repoId, ghostNews(row.name, { risen: [], banished: Object.values(before.ghosts).slice(0, banished) }, Date.now()), Date.now());
    await tx.lintFile.deleteMany({ where: { repoId, filePath: { in: changed.removed } } });
  });
}

/** A green default-branch commit: its Loot_Buff and Loot_Chest, once per commit (Requirement 30), shown when the Realm loads. */
export async function persistGreenPush(db: Db, gh: GitHubApi, realmId: string, repoId: number, sha: string, now: number): Promise<void> {
  const repo = await db.repo.findUnique({ where: { id: repoId }, include: { realm: true } });
  if (!repo || repo.realmId !== realmId || !repo.realm.installationId) return;
  if (await db.lootGrant.findUnique({ where: { repoId_commitSha: { repoId, commitSha: sha } } })) return;
  const checks = await timedGitHub(gh).commitChecks(repo.realm.installationId, repo, sha);
  if (!checks.green) return;
  const authorId = await playerByLogin(db, checks.authorLogin ?? undefined);
  const files = Array.isArray(repo.tree) ? (repo.tree as unknown as RepoFile[]).filter((f) => f && typeof f.path === "string") : null;
  const rooms = files ? generateCryptLayout({ repo: repo.name, files, at: repo.treeAt?.getTime() ?? now }).rooms.map((r) => r.id) : [""];
  const g = applyGreenPush(EMPTY_LOOT, { repo: repo.name, sha, authorId, changedFiles: checks.changedFiles, rooms, at: now }).changes.granted;
  if (!g) return;
  await db.lootGrant.createMany({ data: [{ repoId, commitSha: sha, playerId: g.playerId ?? null, room: g.room, chestId: g.chestId, buffUntil: new Date(g.buffUntil), chestUntil: new Date(g.chestUntil) }], skipDuplicates: true });
}
