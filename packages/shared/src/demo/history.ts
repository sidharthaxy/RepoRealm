import { hashString } from "../hash.ts";
import { roomIdForFile } from "../layout/crypt.ts";
import type { CommitInfo, ReplayEnemies } from "../protocol.ts";
import type { RepoFile } from "../types.ts";

/**
 * A recorded default-branch history for the Demo_Realm and the fixture organization
 * (Requirement 34.7): commits going back a few weeks whose file lists grow over time. Pure and
 * deterministic: every input, the time included, is passed in.
 */

export interface HistoryCommit extends CommitInfo {
  files: RepoFile[];
}

const HOUR = 3_600_000;

const CHORES = [
  "Fix the flaky checkout test",
  "Tidy up imports",
  "Bump dependencies",
  "Polish the candle animation",
  "Refactor brew timings",
  "Update the runbook",
  "Fix lint errors",
  "Speed up the test suite",
];

function hex40(seed: string): string {
  let out = "";
  for (let i = 0; i < 5; i++) out += (hashString(`${seed}:${i}`) >>> 0).toString(16).padStart(8, "0");
  return out;
}

function baseName(path: string): string {
  const k = path.lastIndexOf("/");
  return k < 0 ? path : path.slice(k + 1);
}

/**
 * `count` commits of `repo`, newest first. The newest is the tree as it is now (`files` at
 * `now`, with `headSha` when given); each older commit lacks the files added after it, the
 * most recently modified first, until only files older than the history (and at least two)
 * remain. A file's last-modified time at a commit is never later than that commit.
 */
export function generateHistory(input: { repo: string; files: RepoFile[]; now: number; count?: number; headSha?: string }): HistoryCommit[] {
  const count = Math.max(1, Math.floor(input.count ?? 14));
  const dates: number[] = [input.now];
  for (let k = 1; k < count; k++) dates.push(dates[k - 1]! - (20 + (hashString(`${input.repo}:gap:${k}`) % 52)) * HOUR);
  const oldest = dates[count - 1]!;
  const files = [...input.files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  // Files older than the history were there from the start; so are the first root files when that leaves too few.
  const keep = new Set(files.filter((f) => f.lastModified < oldest).map((f) => f.path));
  for (const f of files) {
    if (keep.size >= Math.min(2, files.length)) break;
    if (!f.path.includes("/")) keep.add(f.path);
  }
  for (const f of files) {
    if (keep.size >= Math.min(2, files.length)) break;
    keep.add(f.path);
  }
  // Newest work first: the most recently modified files were added last.
  const drop = files.filter((f) => !keep.has(f.path)).sort((a, b) => b.lastModified - a.lastModified || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const dropped = (k: number) => (count === 1 ? 0 : Math.round((k * drop.length) / (count - 1)));
  // The commit that added each droppable file: the oldest one it is in.
  const addedAt = new Map<string, number>();
  drop.forEach((f, idx) => {
    let k = 0;
    while (k + 1 < count && dropped(k + 1) <= idx) k++;
    addedAt.set(f.path, k);
  });
  const commits: HistoryCommit[] = [];
  for (let k = 0; k < count; k++) {
    const date = dates[k]!;
    const gone = new Set(drop.slice(0, dropped(k)).map((f) => f.path));
    const at = files
      .filter((f) => !gone.has(f.path))
      .map((f): RepoFile => {
        if (f.lastModified <= date) return { path: f.path, bytes: f.bytes, lastModified: f.lastModified };
        return { path: f.path, bytes: f.bytes, lastModified: dates[addedAt.get(f.path) ?? k] ?? date };
      });
    commits.push({ sha: k === 0 && input.headSha ? input.headSha : hex40(`${input.repo}:${k}:${date}`), date, message: "", files: at });
  }
  // Messages: what each commit added, a chore when it added nothing.
  for (let k = 0; k < count; k++) {
    const c = commits[k]!;
    if (k === count - 1) {
      c.message = "Initial commit";
      continue;
    }
    const older = commits[k + 1]!;
    const before = new Set(older.files.map((f) => f.path));
    const added = c.files.filter((f) => !before.has(f.path));
    const oldRooms = new Set(older.files.map((f) => roomIdForFile(f.path)));
    const first = added[0];
    if (!first) c.message = CHORES[hashString(`${input.repo}:chore:${k}`) % CHORES.length]!;
    else if (!oldRooms.has(roomIdForFile(first.path))) c.message = `Add ${roomIdForFile(first.path)}/`;
    else c.message = `Add ${baseName(first.path)}${added.length > 1 ? ` and ${added.length - 1} more file${added.length > 2 ? "s" : ""}` : ""}`;
  }
  return commits;
}

/** History commits as the History_Slider lists them (no file lists). */
export function commitList(history: readonly HistoryCommit[], limit = 100): CommitInfo[] {
  return history.slice(0, Math.max(0, limit)).map((c) => ({ sha: c.sha, date: c.date, message: c.message }));
}

/** Older commits of the demo history that have a State_Snapshot (the head's is the live Crypt). */
export const DEMO_SNAPSHOT_AT: readonly number[] = [1, 2, 4, 5, 7, 8];

const OLD_TESTS = ["renders in the dark", "keeps the candle lit", "survives a full moon", "brews within a second"];
const OLD_ISSUES = ["Bats nest in the footer", "Pumpkin card overflows", "Fog never clears on login", "Moon phase off by a day"];

/**
 * The Demo_Realm's recorded State_Snapshots for older commits: the demo's enemies as they
 * were, varied per commit, limited to files the commit has. Deterministic.
 */
export function demoSnapshots(repo: string, history: readonly HistoryCommit[], base: ReplayEnemies): Map<string, ReplayEnemies> {
  const out = new Map<string, ReplayEnemies>();
  for (const k of DEMO_SNAPSHOT_AT) {
    const c = history[k];
    if (!c) continue;
    const present = new Set(c.files.map((f) => f.path));
    const h = (s: string) => hashString(`${repo}:${k}:${s}`);
    const tests = c.files.map((f) => f.path).filter((p) => /\.(test|spec)\./.test(p));
    const ghosts = base.ghosts.filter((g) => present.has(g.testFile) && h(g.testId) % 3 !== 0).map((g) => ({ testId: g.testId, testFile: g.testFile, message: g.message }));
    if (k % 2 === 1 && tests.length) {
      const file = tests[h("ghost") % tests.length]!;
      const name = OLD_TESTS[h("name") % OLD_TESTS.length]!;
      ghosts.push({ testId: `${file} > ${name}`, testFile: file, message: "AssertionError: expected true to be false" });
    }
    const rooms = [...new Set(c.files.map((f) => roomIdForFile(f.path)).filter(Boolean))];
    const gremlins = base.gremlins.filter((g) => h(`#${g.number}`) % 2 === 0).map((g) => ({ number: g.number, title: g.title, labels: [...g.labels], room: g.room }));
    gremlins.push({ number: 2 + k, title: OLD_ISSUES[k % OLD_ISSUES.length]!, labels: ["bug"], room: rooms.length ? rooms[h("room") % rooms.length]! : "" });
    const spikes = base.spikes.filter((s) => present.has(s.file)).map((s) => ({ file: s.file, errors: 1 + (h(s.file) % 4) }));
    const liches = k === 4 || k === 5 ? [{ pr: 29, title: "Moonlit theme, first try", hp: k === 5 ? 4 : 2, maxHp: 4 }] : [];
    out.set(c.sha, { ghosts, gremlins, spikes, liches });
  }
  return out;
}
