import { canEnter } from "../access.ts";
import { cannedLatestDiff, cannedPullDiff, cannedPullFiles, DEMO_DIFF_REPO } from "../demo/diffs.ts";
import { isDiffPath } from "../diff.ts";
import type { DiffView } from "../protocol.ts";
import type { RealmSim, SimPlayer } from "./realm.ts";

/**
 * Diff_Views in the simulation (Requirement 33): at most one per Crypt Room, shown read-only
 * to everyone standing in that Room and to Players who walk in while it is open. It closes
 * when its opener closes it, leaves the Room or the Area, or leaves the world. Everyone in a
 * Crypt Room can read its repository (they could enter the Crypt), so a diff of that
 * repository is never shown to someone who can't read it. Persistent Realms compute diffs in
 * the host (GitHub and the Repo_Mirror); the Demo_Realm answers from canned diffs.
 */

/** A diff the host computed, to show in the opener's Room. */
export interface DiffContent {
  repo: string;
  path: string;
  pr?: number;
  text: string;
  url: string;
  truncated: boolean;
}

const REFUSED = "There's no diff you can read for that Crypt.";

/** Where a Player stands for Diff_Views: their Crypt and Room, or null outside Crypts. */
function placeKey(p: SimPlayer): string | null {
  return p.areaId.startsWith("crypt:") ? `${p.areaId}|${p.room}` : null;
}

export class DiffBoard {
  /** Open Diff_Views by place (`crypt:<repo>|<room>`). */
  private views = new Map<string, DiffView>();
  /** The Diff_View id each Player was last sent ("" or absent for none). */
  private shown = new Map<string, string>();
  private seq = 0;

  constructor(private sim: RealmSim) {}

  /** Open Diff_Views (read-only use by hosts and tests). */
  get size(): number {
    return this.views.size;
  }

  /** The Diff_View open in a Crypt Room, if any. */
  viewIn(areaId: string, room: string): DiffView | undefined {
    return this.views.get(`${areaId}|${room}`);
  }

  private readable(p: SimPlayer, repo: string): boolean {
    return Object.hasOwn(this.sim.world.repos, repo) && canEnter(this.sim.facts(p), { kind: "crypt", id: repo });
  }

  /** `diff:files`: a pull request's changed files, to the asking Player only. */
  files(p: SimPlayer, repo: string, pr: number): void {
    if (!this.readable(p, repo)) {
      this.sim.notify(p.id, { kind: "toast", text: REFUSED, icon: "door" });
      this.sim.notify(p.id, { kind: "diffFiles", repo, pr, files: [] });
      return;
    }
    if (this.sim.persistent) {
      this.sim.outbox.push({ to: "host", event: { kind: "diff-files", playerId: p.id, repo, pr } });
      return;
    }
    const files = repo === DEMO_DIFF_REPO ? cannedPullFiles(pr) : null;
    if (!files) this.sim.notify(p.id, { kind: "toast", text: `No changed files recorded for PR #${pr} in the Demo Realm.`, icon: "lich" });
    this.sim.notify(p.id, { kind: "diffFiles", repo, pr, files: files ?? [] });
  }

  /** `diff:open`: show a file's diff to the opener's Room (computed by the host in persistent Realms). */
  open(p: SimPlayer, repo: string, path: string, pr?: number): void {
    if (!this.readable(p, repo) || !isDiffPath(path)) {
      this.sim.notify(p.id, { kind: "toast", text: REFUSED, icon: "door" });
      return;
    }
    if (p.areaId !== `crypt:${repo}`) {
      this.sim.notify(p.id, { kind: "toast", text: `Walk into the ${repo} Crypt to show a diff to a Room there.`, icon: "door" });
      return;
    }
    if (this.sim.persistent) {
      this.sim.outbox.push({ to: "host", event: { kind: "diff-open", playerId: p.id, repo, path, ...(pr !== undefined ? { pr } : {}) } });
      return;
    }
    const files = this.sim.world.repos[repo]?.files ?? [];
    const d = pr !== undefined ? (repo === DEMO_DIFF_REPO ? cannedPullDiff(pr, path) : null) : cannedLatestDiff(repo, files, path);
    if (!d) {
      this.sim.notify(p.id, { kind: "toast", text: pr !== undefined ? `PR #${pr} doesn't change ${path}.` : `No recorded change for ${path}.`, icon: "door" });
      return;
    }
    if (d.binary) {
      this.sim.notify(p.id, { kind: "toast", text: `${path} is a binary file, so it can't be shown as a diff. View it on GitHub.`, icon: "door" });
      return;
    }
    const org = "hollowmere-inc";
    const url = pr !== undefined ? `https://github.com/${org}/${repo}/pull/${pr}/files` : `https://github.com/${org}/${repo}/commit/${d.sha}`;
    this.show(p.id, { repo, path, ...(pr !== undefined ? { pr } : {}), text: d.text, url, truncated: d.truncated });
  }

  /**
   * Show a diff in its opener's current Room, replacing the one open there. Refused (false)
   * when the opener is gone or no longer in that repository's Crypt.
   */
  show(openerId: string, c: DiffContent): boolean {
    const p = this.sim.players.get(openerId);
    if (!p || p.areaId !== `crypt:${c.repo}` || !this.readable(p, c.repo)) return false;
    const key = placeKey(p)!;
    const view: DiffView = {
      id: `diff${++this.seq}`,
      repo: c.repo,
      path: c.path,
      ...(c.pr !== undefined ? { pr: c.pr } : {}),
      text: c.text,
      url: c.url.startsWith("https://") ? c.url : "",
      truncated: c.truncated,
      openedBy: p.id,
      openedByName: p.name,
      room: p.room,
    };
    this.views.set(key, view);
    this.sync();
    return true;
  }

  /** `diff:close`: only the opener closes their Diff_View, for everyone. */
  close(p: SimPlayer): void {
    let closed = false;
    for (const [k, v] of this.views)
      if (v.openedBy === p.id) {
        this.views.delete(k);
        closed = true;
      }
    if (closed) this.sync();
  }

  /** Every step: openers who left their Room close it; Players who entered or left a Room are told. */
  tick(): void {
    this.sync();
  }

  /** The Player reconnected: send their Room's Diff_View again with the next step. */
  resend(playerId: string): void {
    this.shown.delete(playerId);
  }

  /** A Player left the world: their Diff_View closes for everyone with the next step. */
  leave(playerId: string): void {
    for (const [k, v] of this.views) if (v.openedBy === playerId) this.views.delete(k);
    this.shown.delete(playerId);
  }

  private sync(): void {
    for (const [k, v] of this.views) {
      const o = this.sim.players.get(v.openedBy);
      if (!o || placeKey(o) !== k) this.views.delete(k);
    }
    for (const p of this.sim.players.values()) {
      const key = placeKey(p);
      const v = key ? this.views.get(key) : undefined;
      const id = v?.id ?? "";
      if ((this.shown.get(p.id) ?? "") === id) continue;
      if (id) this.shown.set(p.id, id);
      else this.shown.delete(p.id);
      this.sim.notify(p.id, { kind: "diff", diff: v ? { ...v } : null });
    }
    for (const id of this.shown.keys()) if (!this.sim.players.has(id)) this.shown.delete(id);
  }
}
