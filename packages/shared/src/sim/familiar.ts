import { CONFIG } from "../config.ts";
import type { FamiliarAction, FamiliarEntity, GhostEntity } from "../entities.ts";
import { findRoomForFile, roomSlot } from "../layout/crypt.ts";
import type { BridgeAction, BridgePermission } from "../protocol.ts";
import { moveCircle } from "../physics/movement.ts";
import { findPath } from "../physics/path.ts";
import type { AreaState, RealmSim, SimPlayer } from "./realm.ts";
import { roomAt, summonOrder } from "./summonPick.ts";
import { shortTest } from "./util.ts";

/** Walking to work, the Familiar stops and waits when its owner falls this far behind (tiles)… */
export const FAMILIAR_WAIT_TILES = 6;
/** …and walks on once they are this close again. */
export const FAMILIAR_RESUME_TILES = 3.5;
/** Its walking pace (tiles a second): a little slower than a Player, so it can be followed. */
export const FAMILIAR_WALK_SPEED = 3.9;

interface Step {
  action: FamiliarAction;
  seconds: number;
  say?: string;
  enter?: () => void;
}

/**
 * One Player's Kiro Familiar. In the Demo Realm it plays the steps a real Familiar_Bridge
 * would relay from ACP (plan, read, edit, execute); only summaries reach chat. It never
 * changes an enemy: the Ghost goes only when a passing Test_Run arrives.
 */
/** How long Kiro may stay quiet over the web before its Familiar goes home (seconds). */
export const KIRO_IDLE_S = 10 * 60;

export class FamiliarBrain {
  readonly id: string;
  private steps: Step[] = [];
  private stepT = -1;
  private target: GhostEntity | null = null;
  private pending: { requestId: string; expiresAt: number } | null = null;
  private requestSeq = 1;
  busy = false;
  /**
   * A real Familiar: a Familiar_Bridge (`rr familiar`) is connected for this repository and
   * drives the Familiar with summaries of what the agent does. It never changes enemies.
   */
  remote: { repo: string; busy: boolean; actionUntil: number; lostUntil?: number; pending?: { requestId: string; title: string }; via?: "bridge" | "kiro"; seenAt?: number } | null = null;

  constructor(
    private sim: RealmSim,
    private player: SimPlayer,
  ) {
    this.id = `kiro:${player.id}`;
  }

  /** The Familiar lives in its owner's Guild Hall and the Crypts that Guild can read. */
  private bound(areaId: string): boolean {
    // A real Familiar follows its owner in the Crypt of the bridge's repository (Requirement 15.2).
    if (!this.sim.world.isDemo) return !!this.remote && areaId === `crypt:${this.remote.repo}`;
    return areaId === `hall:${this.player.guild}` || (areaId.startsWith("crypt:") && this.player.readable.has(areaId.slice(6)));
  }

  private get area(): AreaState {
    return this.sim.area(this.player.areaId);
  }

  private get fam(): FamiliarEntity | undefined {
    const e = this.area.entities.get(this.id);
    return e?.kind === "familiar" ? e : undefined;
  }

  private say(body: string): void {
    this.sim.notify(this.player.id, { kind: "chat", channel: this.player.channel, from: "Kiro", body: body.slice(0, 80), tone: "familiar" });
  }

  onArea(a: AreaState, spot: { x: number; y: number }): void {
    if (this.remote) {
      // Leaving the Crypt ends nothing on the agent's side; the Familiar just stays behind.
      if (!this.bound(a.id)) return;
      const e: FamiliarEntity = { id: this.id, kind: "familiar", x: spot.x - 0.8, y: spot.y + 0.6, owner: this.player.id, name: "Kiro", action: this.remote.lostUntil ? "lost" : "follow", pose: "idle", flip: false };
      a.entities.set(e.id, e);
      return;
    }
    this.cancel();
    if (this.player.visitor || !this.bound(a.id)) return;
    const e: FamiliarEntity = { id: this.id, kind: "familiar", x: spot.x - 0.8, y: spot.y + 0.6, owner: this.player.id, name: "Kiro", action: "follow", pose: "idle", flip: false };
    a.entities.set(e.id, e);
  }

  /* ---------------- Remote (Familiar_Bridge) ---------------- */

  /**
   * Kiro called a RepoRealm tool over the web for this repository (Requirement 64.4): with no
   * bridge running, that call is what brings the Familiar, and quiet for KIRO_IDLE_S sends it home.
   */
  kiroSeen(repo: string): void {
    if (this.remote && this.remote.via !== "kiro") return;
    if (!this.remote || this.remote.repo !== repo || this.remote.lostUntil !== undefined) this.remoteConnect(repo, "kiro");
    this.remote!.seenAt = this.sim.time;
  }

  remoteConnect(repo: string, via: "bridge" | "kiro" = "bridge"): void {
    const wasLost = this.remote?.lostUntil !== undefined;
    this.remote = { repo, busy: false, actionUntil: 0, via, seenAt: this.sim.time };
    const a = this.area;
    const me = a.entities.get(this.player.id);
    if (me && this.bound(a.id)) {
      const fam = this.fam ?? { id: this.id, kind: "familiar" as const, x: me.x - 0.8, y: me.y + 0.6, owner: this.player.id, name: "Kiro", action: "follow" as FamiliarAction, pose: "idle" as const, flip: false };
      fam.action = "follow";
      fam.bubble = { kind: "heart", until: this.sim.time + 2 };
      a.entities.set(fam.id, fam);
      this.sim.areaFx(a.id, "teleport", fam.x, fam.y);
    }
    this.sim.notify(this.player.id, { kind: "toast", text: wasLost ? "Kiro reconnected." : via === "kiro" ? `Kiro is working on ${repo}. Your Familiar waits in its Crypt.` : `Your Kiro Familiar arrived for ${repo}. Summon it with F.`, icon: "familiar" });
  }

  /** The bridge dropped: the Familiar shows it for 30 s, then leaves (pending requests are denied). */
  remoteDisconnect(): void {
    if (!this.remote) return;
    // A lost Familiar with nobody to see it leaves at once.
    if (!this.fam) {
      const via = this.remote.via;
      this.remote = null;
      if (via === "kiro") this.sim.notify(this.player.id, { kind: "toast", text: "Kiro went quiet, so your Familiar went home.", icon: "familiar" });
      return;
    }
    this.remotePermission(null);
    this.remote.busy = false;
    this.remote.lostUntil = this.sim.time + 30;
    const fam = this.fam;
    if (fam) {
      fam.action = "lost";
      fam.pose = "idle";
      fam.bubble = { kind: "question", until: this.sim.time + 30 };
      fam.title = "Lost connection";
    }
  }

  remoteBusy(busy: boolean): void {
    if (this.remote) this.remote.busy = busy;
  }

  /** One summarised agent update (Requirement 15.3), shown within a second. */
  remoteAction(a: BridgeAction): void {
    const fam = this.fam;
    if (!this.remote || !fam) return;
    const t = this.sim.time;
    this.remote.actionUntil = t + 3.5;
    const area = this.area;
    if (a.kind === "speak") {
      fam.bubble = { kind: "dots", until: t + 2.5 };
      this.say(a.title);
      return;
    }
    const action: FamiliarAction = a.kind;
    fam.action = action;
    fam.title = a.title;
    fam.pose = action === "study" ? "study" : action === "cast" ? "cast" : action === "attack" ? "attack" : "idle";
    fam.bubble = { kind: action === "plan" || action === "channel" ? "dots" : action === "study" ? "scroll" : action === "attack" ? "sword" : action === "success" ? "heart" : action === "fizzle" ? "question" : "dots", until: t + 3 };
    if (action === "attack") this.sim.areaFx(area.id, "sparkle", fam.x + 0.5, fam.y - 0.3);
    if (action === "success") this.sim.areaFx(area.id, "sparkle", fam.x, fam.y);
    if (action === "fizzle") this.sim.areaFx(area.id, "fizzle", fam.x, fam.y);
    if (action !== "success") this.say(a.title);
    // Go to the Room of the file it's working on (Requirement 15.3).
    if (a.path && area.layout.kind === "crypt") {
      const room = findRoomForFile(area.layout.rooms, a.path);
      if (room && room.id !== fam.room) this.goToRoom(room.id);
    }
  }

  /** Walk to a free spot in a Room of the current Crypt (MCP `dispatch_agent_to_room` too). */
  goToRoom(roomId: string): boolean {
    const fam = this.fam;
    const area = this.area;
    if (!fam || area.layout.kind !== "crypt") return false;
    const room = area.layout.rooms.find((x) => x.id === roomId);
    if (!room) return false;
    const spot = roomSlot(area.layout, room.id, `familiar:${this.player.id}`, new Set());
    fam.room = room.id;
    fam.path = findPath(area.layout, fam.x, fam.y, spot.x, spot.y);
    if (fam.path.length > 0) fam.action = "walk";
    return true;
  }

  /** A progress note from the agent (MCP `report_progress`). */
  report(message: string, status: string): void {
    const fam = this.fam;
    if (!fam) return;
    fam.bubble = { kind: status === "done" ? "heart" : status === "blocked" ? "question" : "dots", until: this.sim.time + 3 };
    if (this.remote) this.remote.actionUntil = this.sim.time + 3;
    this.say(message);
  }

  /** A Permission_Request from the agent, or null when it was answered elsewhere (Requirement 15.4). */
  remotePermission(p: BridgePermission | null): void {
    if (!this.remote) return;
    const fam = this.fam;
    if (!p) {
      if (this.remote.pending) this.sim.notify(this.player.id, { kind: "permission", request: null });
      this.remote.pending = undefined;
      if (fam?.action === "ask") fam.action = "follow";
      return;
    }
    this.remote.pending = { requestId: p.requestId, title: p.title };
    let room = fam?.room ?? "";
    if (p.path && this.area.layout.kind === "crypt") room = findRoomForFile(this.area.layout.rooms, p.path)?.id ?? room;
    if (fam) {
      fam.action = "ask";
      fam.pose = "ask";
      fam.title = p.title;
    }
    this.remote.actionUntil = Infinity;
    this.sim.notify(this.player.id, { kind: "permission", request: { requestId: p.requestId, familiarName: "Kiro", title: p.title, kind: p.kind, room: room || "Lobby", expiresInMs: CONFIG.permissionTimeoutMs } });
    this.sim.notify(this.player.id, { kind: "toast", text: "Kiro raises a hand: it needs your permission", icon: "familiar" });
  }

  /** The Player answered in the world: true when it was this Familiar's open request. */
  takeDecision(requestId: string): boolean {
    if (!this.remote?.pending || this.remote.pending.requestId !== requestId) return false;
    this.remotePermission(null);
    this.remote.actionUntil = this.sim.time + 1;
    return true;
  }

  private updateRemote(dt: number, fam: FamiliarEntity, me: { x: number; y: number }): void {
    const r = this.remote!;
    const t = this.sim.time;
    if (r.lostUntil !== undefined && t >= r.lostUntil) {
      this.area.entities.delete(this.id);
      this.remote = null;
      this.sim.notify(this.player.id, { kind: "toast", text: r.via === "kiro" ? "Kiro went quiet, so your Familiar went home." : "Kiro left: the rr familiar bridge is gone.", icon: "familiar" });
      return;
    }
    if (this.walkPath(dt, fam, me)) return;
    // Arrived: at work in its Room until the agent says otherwise.
    if (fam.action === "walk") fam.action = "channel";
    // Working: hold position in its Room. Idle: follow the owner.
    if (r.lostUntil !== undefined || t < r.actionUntil || r.busy) return;
    fam.room = undefined;
    fam.title = undefined;
    this.follow(dt, fam, me);
  }

  /** Owner fell behind on the way: the Familiar waits ("This way!") until they catch up. */
  private waiting = false;

  /**
   * One step along the Familiar's path, if it has one (true while there is a path). It walks a
   * little slower than a Player and waits for its owner when they fall behind, so it never
   * walks off out of sight.
   */
  private walkPath(dt: number, fam: FamiliarEntity, me: { x: number; y: number }): boolean {
    if (!fam.path || fam.path.length === 0) {
      this.waiting = false;
      return false;
    }
    const behind = Math.hypot(me.x - fam.x, me.y - fam.y);
    if (this.waiting ? behind > FAMILIAR_RESUME_TILES : behind > FAMILIAR_WAIT_TILES) {
      if (!this.waiting) {
        this.waiting = true;
        fam.bubble = { kind: "alert", until: this.sim.time + 2.5 };
        this.say("This way!");
      }
      fam.flip = me.x - fam.x - (me.y - fam.y) < 0;
      return true;
    }
    this.waiting = false;
    const wp = fam.path[0]!;
    const dx = wp.x - fam.x;
    const dy = wp.y - fam.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.2) fam.path.shift();
    else {
      const sp = FAMILIAR_WALK_SPEED * dt;
      fam.x += (dx / d) * Math.min(sp, d);
      fam.y += (dy / d) * Math.min(sp, d);
      fam.flip = dx - dy < 0;
    }
    return true;
  }

  private follow(dt: number, fam: FamiliarEntity, me: { x: number; y: number }): void {
    fam.action = "follow";
    fam.pose = "idle";
    const tx = me.x - 0.9;
    const ty = me.y + 0.7;
    const dx = tx - fam.x;
    const dy = ty - fam.y;
    const d = Math.hypot(dx, dy);
    if (d > 0.35) {
      const sp = Math.min(d, (2 + d * 2.5) * dt);
      const m = moveCircle(this.area.layout, fam.x, fam.y, (dx / d) * sp, (dy / d) * sp, 0.15);
      fam.x = m.x;
      fam.y = m.y;
      if (d > 6) {
        fam.x = tx;
        fam.y = ty;
      }
      if (Math.abs(dx - dy) > 0.1) fam.flip = dx - dy < 0;
    }
  }

  /** Stop the current task (leaving the Area, or the Player disconnecting). */
  cancel(): void {
    if (this.pending) this.sim.notify(this.player.id, { kind: "permission", request: null });
    this.steps = [];
    this.stepT = -1;
    this.busy = false;
    this.pending = null;
    this.target = null;
  }

  blinkNear(x: number, y: number): void {
    const fam = this.fam;
    if (fam && fam.action === "follow") {
      fam.x = x - 0.7;
      fam.y = y + 0.5;
    }
  }

  summon(ghostId?: string): boolean {
    const fam = this.fam;
    const a = this.area;
    const toast = (text: string) => this.sim.notify(this.player.id, { kind: "toast", text, icon: "familiar" });
    if (!fam || !a.id.startsWith("crypt:")) {
      toast("Kiro works in your Guild's Crypts. Walk through a Portal first.");
      return false;
    }
    if (this.busy) {
      toast("Kiro is already on a quest. One summon at a time.");
      return false;
    }
    const ghosts = [...a.entities.values()].filter((e): e is GhostEntity => e.kind === "ghost" && (!e.claimant || e.claimant === this.player.id));
    // The named Ghost, else the one nearest the owner (their own Room first), not the Crypt's first.
    const me = a.entities.get(this.player.id);
    const order = me ? summonOrder(ghosts, me, roomAt(a.layout.rooms, me)) : ghosts;
    const target = (ghostId ? ghosts.find((g) => g.id === ghostId) : undefined) ?? order[0];
    if (!target) {
      toast("No unclaimed Ghosts here. The Crypt is clean!");
      return false;
    }
    if (!target.claimant) this.sim.claim(this.player, target.id);
    this.target = target;
    this.busy = true;
    const file = target.testFile.replace(".test", "");
    fam.path = findPath(a.layout, fam.x, fam.y, target.x - 0.9, target.y + 0.6);
    fam.action = "walk";
    fam.room = target.room;
    this.say(`Summoned to ${target.room || "the Lobby"}: ${shortTest(target.testId)}`);
    this.steps = [
      { action: "plan", seconds: 2.2, say: `Plan: find why "${shortTest(target.testId)}" fails` },
      { action: "study", seconds: 2.8, say: `Reading ${target.testFile}` },
      { action: "study", seconds: 1.6, say: `Reading ${file}` },
      { action: "attack", seconds: 2.4, say: `Editing ${file}` },
      { action: "ask", seconds: 1e9, enter: () => this.ask(`Run: pnpm rr test --changed ${file}`, target.room) },
    ];
    this.stepT = -1;
    return true;
  }

  private ask(title: string, room: string): void {
    const requestId = `perm-${this.player.id}-${this.requestSeq++}`;
    this.pending = { requestId, expiresAt: this.sim.time + CONFIG.permissionTimeoutMs / 1000 };
    this.sim.notify(this.player.id, { kind: "permission", request: { requestId, familiarName: "Kiro", title, kind: "execute", room: room || "Lobby", expiresInMs: CONFIG.permissionTimeoutMs } });
    this.sim.notify(this.player.id, { kind: "toast", text: "Kiro raises a hand: it needs your permission", icon: "familiar" });
  }

  /** The Player's answer to a Permission_Request (in the world or the terminal). */
  decide(requestId: string, allow: boolean): void {
    if (!this.pending || this.pending.requestId !== requestId) return;
    this.pending = null;
    this.sim.notify(this.player.id, { kind: "permission", request: null });
    const target = this.target;
    if (!allow || !target) {
      this.say("Permission denied. Stopping here.");
      this.steps = [{ action: "fizzle", seconds: 1.4 }];
      this.stepT = -1;
      const fam = this.fam;
      if (fam) this.sim.areaFx(this.area.id, "fizzle", fam.x, fam.y, "Denied");
      return;
    }
    this.steps = [
      { action: "cast", seconds: 2.6, say: `Running tests for ${target.testFile}` },
      {
        action: "success",
        seconds: 1.4,
        enter: () => {
          // The real path: the save hook submits a passing Test_Run, and only that banishes the Ghost.
          this.sim.ingestTestRun({ repo: target.repo, testFiles: [target.testFile], results: [{ testId: target.testId, testFile: target.testFile, status: "pass" }] }, "Kiro");
          this.sim.notify(this.player.id, { kind: "chat", channel: this.player.channel, from: "Test run", body: `${shortTest(target.testId)} passed. Reported by rr test.`, tone: "system" });
        },
      },
    ];
    this.stepT = -1;
  }

  update(dt: number): void {
    // Kiro over the web has no connection to lose: a long quiet ends the session instead.
    const r = this.remote;
    if (r?.via === "kiro" && r.lostUntil === undefined && this.sim.time - (r.seenAt ?? 0) > KIRO_IDLE_S) this.remoteDisconnect();
    const fam = this.fam;
    const me = this.area.entities.get(this.player.id);
    if (!fam || !me) return;
    if (this.remote) return this.updateRemote(dt, fam, me);
    const t = this.sim.time;
    if (this.pending && t >= this.pending.expiresAt) this.decide(this.pending.requestId, false);

    if (this.walkPath(dt, fam, me)) return;

    if (this.busy && this.steps.length > 0) {
      if (this.stepT < 0) {
        const s = this.steps[0]!;
        fam.action = s.action;
        fam.pose = s.action === "ask" ? "ask" : s.action === "study" ? "study" : s.action === "cast" ? "cast" : s.action === "attack" ? "attack" : "idle";
        if (s.say) {
          this.say(s.say);
          fam.bubble = { kind: s.action === "study" ? "scroll" : s.action === "attack" ? "sword" : "dots", until: t + s.seconds };
        }
        if (s.action === "attack") this.sim.areaFx(this.area.id, "sparkle", fam.x + 0.5, fam.y - 0.3);
        s.enter?.();
        this.stepT = 0;
      }
      this.stepT += dt;
      const s = this.steps[0]!;
      if (s.action === "ask" && this.pending) return;
      if (this.stepT >= s.seconds) {
        this.steps.shift();
        this.stepT = -1;
        if (this.steps.length === 0) {
          this.busy = false;
          fam.action = "follow";
          fam.pose = "idle";
          this.target = null;
        }
      }
      return;
    }

    // Follow the owner, hovering just behind.
    fam.action = "follow";
    fam.pose = "idle";
    const tx = me.x - 0.9;
    const ty = me.y + 0.7;
    const dx = tx - fam.x;
    const dy = ty - fam.y;
    const d = Math.hypot(dx, dy);
    if (d > 0.35) {
      const sp = Math.min(d, (2 + d * 2.5) * dt);
      const r = moveCircle(this.area.layout, fam.x, fam.y, (dx / d) * sp, (dy / d) * sp, 0.15);
      fam.x = r.x;
      fam.y = r.y;
      if (d > 6) {
        fam.x = tx;
        fam.y = ty;
      }
      if (Math.abs(dx - dy) > 0.1) fam.flip = dx - dy < 0;
    }
  }
}
