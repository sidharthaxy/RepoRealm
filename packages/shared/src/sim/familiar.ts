import { CONFIG } from "../config.ts";
import { GUILDS } from "../demo/data.ts";
import type { FamiliarAction, FamiliarEntity, GhostEntity } from "../entities.ts";
import { moveCircle } from "../physics/movement.ts";
import { findPath } from "../physics/path.ts";
import type { AreaState, RealmSim, SimPlayer } from "./realm.ts";
import { shortTest } from "./util.ts";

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
export class FamiliarBrain {
  readonly id: string;
  private steps: Step[] = [];
  private stepT = -1;
  private target: GhostEntity | null = null;
  private pending: { requestId: string; expiresAt: number } | null = null;
  private requestSeq = 1;
  busy = false;

  constructor(
    private sim: RealmSim,
    private player: SimPlayer,
  ) {
    this.id = `kiro:${player.id}`;
  }

  /** The Familiar lives in its owner's Guild Hall and the Crypts that Guild can read. */
  private bound(areaId: string): boolean {
    const repos = GUILDS.find((g) => g.id === this.player.guild)?.repos ?? [];
    return areaId === `hall:${this.player.guild}` || repos.some((r) => areaId === `crypt:${r}`);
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
    this.cancel();
    if (this.player.visitor || !this.bound(a.id)) return;
    const e: FamiliarEntity = { id: this.id, kind: "familiar", x: spot.x - 0.8, y: spot.y + 0.6, owner: this.player.id, name: "Kiro", action: "follow", pose: "idle", flip: false };
    a.entities.set(e.id, e);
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
    const target = (ghostId ? ghosts.find((g) => g.id === ghostId) : undefined) ?? ghosts[0];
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
    const fam = this.fam;
    const me = this.area.entities.get(this.player.id);
    if (!fam || !me) return;
    const t = this.sim.time;
    if (this.pending && t >= this.pending.expiresAt) this.decide(this.pending.requestId, false);

    if (fam.path && fam.path.length > 0) {
      const wp = fam.path[0]!;
      const dx = wp.x - fam.x;
      const dy = wp.y - fam.y;
      const d = Math.hypot(dx, dy);
      if (d < 0.2) fam.path.shift();
      else {
        const sp = 4.6 * dt;
        fam.x += (dx / d) * Math.min(sp, d);
        fam.y += (dy / d) * Math.min(sp, d);
        fam.flip = dx - dy < 0;
      }
      return;
    }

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
