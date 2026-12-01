import type { GhostRec } from "../domain/ghosts.ts";
import type { IssueRec } from "../domain/gremlins.ts";
import type { PrRec } from "../domain/lich.ts";
import type { GhostEntity, GremlinEntity, LichEntity, SpikeEntity } from "../entities.ts";
import type { CommitInfo, ReplayEnemies } from "../protocol.ts";
import type { AreaLayout, RepoFile } from "../types.ts";
import { DEFAULT_CRYPT_CONFIG, findRoomForFile, generateCryptLayout, roomSlot, type CryptConfig } from "./crypt.ts";

/**
 * History_Replay (Requirement 34) and the live Crypt share these: the same layout from the
 * Requirement 4 generator, and the same placement of enemies in Rooms. A replay is the live
 * Crypt built from a past commit's files at that commit's date.
 */

export const NO_ENEMIES: ReplayEnemies = { ghosts: [], gremlins: [], spikes: [], liches: [] };

/** Spike_Traps drawn per file at most. */
const TRAPS_PER_FILE = 3;

/**
 * A Crypt as players walk it: the generator's layout with the loot chest taken out of the
 * scenery (it is an entity that opens). Pure: same input, same result.
 */
export function cryptLayout(input: { repo: string; files: RepoFile[]; at: number }, cfg: CryptConfig = DEFAULT_CRYPT_CONFIG): { layout: AreaLayout; chest: { x: number; y: number } | null } {
  const layout = generateCryptLayout(input, cfg);
  const chest = layout.props.find((p) => p.kind === "chest");
  if (!chest) return { layout, chest: null };
  layout.props.splice(layout.props.indexOf(chest), 1);
  return { layout, chest: { x: chest.i + 0.5, y: chest.j + 0.5 } };
}

/** Where the k-th Merge_Lich of a Crypt stands: the first guards the Vault, more stand beside it. */
export function lichSpot(layout: AreaLayout, k: number): { x: number; y: number } | null {
  const vault = layout.zones.find((z) => z.kind === "vault");
  if (!vault) return null;
  return { x: vault.i + 1.5 + (k === 0 ? 0 : (k % 2 ? -1.6 : 1.6) * Math.ceil(k / 2)), y: vault.j + 2.2 + (k === 0 ? 0 : 0.6) };
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * A Crypt's enemy set from the reducers' state, as a State_Snapshot records it: Ghosts, open
 * issues, files with lint errors, and active Merge_Liches.
 */
export function enemiesFromState(s: { ghosts: readonly GhostRec[]; issues: readonly IssueRec[]; lint: readonly { filePath: string; errorCount: number }[]; liches: readonly PrRec[] }): ReplayEnemies {
  return snapshotEnemies({
    ghosts: s.ghosts.map((g) => ({ testId: g.testId, testFile: g.testFile, message: g.message })),
    gremlins: s.issues.filter((i) => i.state === "open").map((i) => ({ number: i.number, title: i.title, labels: i.labels, room: i.roomHint })),
    spikes: s.lint.map((f) => ({ file: f.filePath, errors: f.errorCount })),
    liches: s.liches.filter((p) => p.status === "active").map((p) => ({ pr: p.number, title: p.title, hp: p.hp, maxHp: p.maxHp })),
  });
}

/** Enemies in a canonical order (by test id, issue number, file, pull request), so placement never depends on arrival order. */
export function sortEnemies(e: ReplayEnemies): ReplayEnemies {
  return {
    ghosts: [...e.ghosts].sort((a, b) => byText(a.testId, b.testId)),
    gremlins: [...e.gremlins].sort((a, b) => a.number - b.number),
    spikes: [...e.spikes].sort((a, b) => byText(a.file, b.file)),
    liches: [...e.liches].sort((a, b) => a.pr - b.pr),
  };
}

/**
 * What a State_Snapshot records: the enemy set alone, canonically ordered, without who
 * claimed what or links (a Claim doesn't change the enemy set). Spikes only for files with errors.
 */
export function snapshotEnemies(e: ReplayEnemies): ReplayEnemies {
  const s = sortEnemies(e);
  return {
    ghosts: s.ghosts.map((g) => ({ testId: g.testId, testFile: g.testFile, message: g.message })),
    gremlins: s.gremlins.map((g) => ({ number: g.number, title: g.title, labels: [...g.labels], room: g.room })),
    spikes: s.spikes.filter((x) => x.errors > 0).map((x) => ({ file: x.file, errors: x.errors })),
    liches: s.liches.map((l) => ({ pr: l.pr, title: l.title, hp: l.hp, maxHp: l.maxHp })),
  };
}

/**
 * Place a Crypt's enemies in its Rooms, deterministically: a Ghost in the Room of its test
 * file, a Gremlin in the Room its issue names (else the Lobby), up to three Spike_Traps in the
 * Room of each file with lint errors, and Merge_Liches at the Vault. The live Crypt and a
 * History_Replay both place enemies with this function.
 */
export function replayEntities(layout: AreaLayout, enemies: ReplayEnemies): { ghosts: GhostEntity[]; gremlins: GremlinEntity[]; spikes: SpikeEntity[]; liches: LichEntity[] } {
  const repo = layout.id.startsWith("crypt:") ? layout.id.slice(6) : layout.id;
  const e = sortEnemies(enemies);
  const taken = new Set<string>();
  const lobby = layout.rooms.find((r) => r.id === "") ?? layout.rooms[0];
  const ghosts: GhostEntity[] = [];
  const gremlins: GremlinEntity[] = [];
  const spikes: SpikeEntity[] = [];
  const liches: LichEntity[] = [];
  if (!lobby) return { ghosts, gremlins, spikes, liches };
  for (const g of e.ghosts) {
    const room = findRoomForFile(layout.rooms, g.testFile) ?? lobby;
    const pos = roomSlot(layout, room.id, g.testId, taken);
    ghosts.push({ id: `ghost:${repo}:${g.testId}`, kind: "ghost", x: pos.x, y: pos.y, repo, testId: g.testId, testFile: g.testFile, message: g.message, room: room.id, claimant: g.claimant });
  }
  for (const is of e.gremlins) {
    // The Room an issue names (a folder or a file), else the Lobby (Requirement 7.2).
    const room = layout.rooms.find((r) => r.id === is.room) ?? findRoomForFile(layout.rooms, `${is.room}/_`) ?? lobby;
    const pos = roomSlot(layout, room.id, `issue:${is.number}`, taken);
    gremlins.push({ id: `gremlin:${repo}#${is.number}`, kind: "gremlin", x: pos.x, y: pos.y, repo, number: is.number, title: is.title, labels: is.labels, room: room.id, claimant: is.claimant, flip: is.number % 2 === 0, ...(is.url ? { url: is.url } : {}) });
  }
  for (const s of e.spikes) {
    if (s.errors <= 0) continue;
    const room = findRoomForFile(layout.rooms, s.file) ?? lobby;
    for (let k = 0; k < Math.min(TRAPS_PER_FILE, s.errors); k++) {
      const pos = roomSlot(layout, room.id, `spike:${s.file}:${k}`, taken);
      spikes.push({ id: `spike:${repo}:${s.file}:${k}`, kind: "spike", x: pos.x, y: pos.y, repo, file: s.file, errors: s.errors, room: room.id });
    }
  }
  e.liches.forEach((l, k) => {
    const at = lichSpot(layout, k) ?? { x: layout.spawn.x, y: layout.spawn.y };
    liches.push({ id: `lich:${repo}#${l.pr}`, kind: "lich", x: at.x, y: at.y, repo, pr: l.pr, title: l.title, hp: l.hp, maxHp: l.maxHp, failing: l.failing ?? [], ...(l.url ? { url: l.url } : {}) });
  });
  return { ghosts, gremlins, spikes, liches };
}

/**
 * The State_Snapshot to show for a commit: the nearest one at or before it in the
 * default-branch history (`commits` newest first), or null when none is that old.
 */
export function nearestSnapshot(commits: readonly CommitInfo[], has: (sha: string) => boolean, sha: string): string | null {
  const k = commits.findIndex((c) => c.sha === sha);
  if (k < 0) return null;
  for (let i = k; i < commits.length; i++) if (has(commits[i]!.sha)) return commits[i]!.sha;
  return null;
}
