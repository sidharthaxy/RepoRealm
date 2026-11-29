import { findPath, moveCircle } from "@reporealm/shared";
import { FAMILIAR_ID, SELF_GUILD, SELF_ID } from "../demo/sim.ts";
import { PRS, SCRIPTED_GHOST } from "../demo/realm.ts";
import { useUi } from "../store/ui.ts";
import type { FamiliarAction, FamiliarEntity, GhostEntity } from "../world/model.ts";
import type { Game } from "./Game.ts";

const ui = () => useUi.getState();

interface Step {
  action: FamiliarAction;
  seconds: number;
  say?: string;
  enter?: () => void;
}

/**
 * Drives the Familiar the way the Familiar_Bridge would: each step mirrors an ACP
 * session update (plan, read, edit, execute) and only summaries reach the world.
 * The Familiar never changes enemies itself: the Ghost goes only when a test run passes.
 */
export class Director {
  private steps: Step[] = [];
  private stepT = 0;
  private target: GhostEntity | null = null;
  private waiting = false;
  private requestSeq = 1;
  busy = false;

  constructor(private game: Game) {}

  onArea(areaId: string): void {
    if (!areaId.startsWith("crypt:hollowmere-web")) {
      this.steps = [];
      this.busy = false;
      this.waiting = false;
      if (ui().permission) ui().set({ permission: null });
    }
  }

  private get fam(): FamiliarEntity | undefined {
    const e = this.game.state.entities.get(FAMILIAR_ID);
    return e && e.kind === "familiar" ? e : undefined;
  }

  /** Summon the Familiar onto a Ghost. Refused when busy or not in a Crypt it can see. */
  summon(ghostId?: string): boolean {
    const fam = this.fam;
    const s = this.game.state;
    if (!fam || !s.layout.id.startsWith("crypt:")) {
      ui().toast("Kiro is bound to the hollowmere-web Crypt. Walk through its Portal first.", "familiar");
      return false;
    }
    if (this.busy) {
      ui().toast("Kiro is already on a quest. One summon at a time.", "familiar");
      return false;
    }
    const ghosts = [...s.entities.values()].filter((e): e is GhostEntity => e.kind === "ghost" && (!e.claimant || e.claimant === SELF_ID));
    const target = (ghostId ? ghosts.find((g) => g.id === ghostId) : undefined) ?? ghosts[0];
    if (!target) {
      ui().toast("No unclaimed Ghosts here. The Crypt is clean!", "familiar");
      return false;
    }
    if (!target.claimant) this.game.claim(target.id);
    this.target = target;
    this.busy = true;
    const file = target.testFile.replace(".test", "");
    const path = findPath(s.layout, fam.x, fam.y, target.x - 0.9, target.y + 0.6);
    fam.path = path;
    fam.action = "walk";
    fam.room = target.room;
    ui().say({ channel: ui().channel, from: "Kiro", body: `Summoned to ${target.room || "the Lobby"}: ${short(target.testId)}`, tone: "familiar" });
    this.steps = [
      { action: "plan", seconds: 2.2, say: `Plan: find why "${short(target.testId)}" fails` },
      { action: "study", seconds: 2.8, say: `Reading ${target.testFile}` },
      { action: "study", seconds: 1.6, say: `Reading ${file}` },
      { action: "attack", seconds: 2.4, say: `Editing ${file}` },
      { action: "ask", seconds: 999, enter: () => this.ask(`Run: pnpm rr test --changed ${file}`, target.room) },
    ];
    this.stepT = -1;
    return true;
  }

  private ask(title: string, room: string): void {
    this.waiting = true;
    ui().set({
      permission: {
        requestId: `perm-${this.requestSeq++}`,
        familiarName: "Kiro",
        title,
        kind: "execute",
        room: room || "Lobby",
        deadline: performance.now() + 120_000,
      },
    });
    ui().toast("Kiro raises a hand: it needs your permission", "familiar");
  }

  /** The player's answer to a permission request (in the world or the terminal). */
  decide(allow: boolean): void {
    if (!this.waiting) return;
    this.waiting = false;
    ui().set({ permission: null });
    const target = this.target;
    if (!allow || !target) {
      ui().say({ channel: ui().channel, from: "Kiro", body: "Permission denied. Stopping here.", tone: "familiar" });
      this.steps = [{ action: "fizzle", seconds: 1.4 }];
      this.stepT = -1;
      const fam = this.fam;
      if (fam) this.game.fx("fizzle", fam.x, fam.y, "Denied");
      return;
    }
    this.steps = [
      { action: "cast", seconds: 2.6, say: `Running tests for ${target.testFile}` },
      {
        action: "success",
        seconds: 1.4,
        enter: () => {
          // The real Test_Run path: the hook submits a passing run, and only that banishes the Ghost.
          this.game.realm.ingestTestRun({ repo: target.repo, testFiles: [target.testFile], results: [{ testId: target.testId, testFile: target.testFile, status: "pass" }] }, "Kiro");
          ui().say({ channel: ui().channel, from: "Test run", body: `${short(target.testId)} passed. Reported by rr test.`, tone: "system" });
        },
      },
    ];
    this.stepT = -1;
  }

  update(dt: number): void {
    const fam = this.fam;
    const me = this.game.state.entities.get(SELF_ID);
    if (!fam || !me) return;
    const layout = this.game.state.layout;
    const t = this.game.state.time;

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
        if (s.say) {
          ui().say({ channel: ui().channel, from: "Kiro", body: s.say.slice(0, 80), tone: "familiar" });
          fam.bubble = { kind: s.action === "study" ? "scroll" : s.action === "attack" ? "sword" : "dots", until: t + s.seconds };
        }
        if (s.action === "attack") this.game.fx("sparkle", fam.x + 0.5, fam.y - 0.3);
        s.enter?.();
        this.stepT = 0;
      }
      this.stepT += dt;
      const s = this.steps[0]!;
      if (s.action === "ask" && this.waiting) return;
      if (this.stepT >= s.seconds) {
        this.steps.shift();
        this.stepT = -1;
        if (this.steps.length === 0) {
          this.busy = false;
          fam.action = "follow";
          this.target = null;
        }
      }
      return;
    }

    // Follow the owner, hovering just behind.
    fam.action = "follow";
    const tx = me.x - 0.9;
    const ty = me.y + 0.7;
    const dx = tx - fam.x;
    const dy = ty - fam.y;
    const d = Math.hypot(dx, dy);
    if (d > 0.35) {
      const sp = Math.min(d, (2 + d * 2.5) * dt);
      const r = moveCircle(layout, fam.x, fam.y, (dx / d) * sp, (dy / d) * sp, 0.15);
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

function short(testId: string): string {
  return testId.split(" > ").slice(1).join(" › ");
}

/* ---------------- Demo script (the judges' guide) ---------------- */

export const DEMO_STEPS = [
  { title: "Save a broken test", hint: "A Ghost rises and its Room goes dark" },
  { title: "Claim it and push the fix", hint: "The Ghost is banished, torches light up" },
  { title: "Open a failing pull request", hint: "The Merge Lich seals the Vault" },
  { title: "Fix the PR's tests", hint: "Each passing test hits the Lich" },
  { title: "Summon your Familiar", hint: "Approve its test run in the world" },
  { title: "Walk into the Tavern", hint: "One door, chance encounters, high-fives" },
  { title: "Roll the Dice in the Forest", hint: "Pick up a small open bug" },
] as const;

export class DemoScript {
  constructor(private game: Game) {}

  /** setTimeout on the game clock, so the script pauses with the game and replays the same way. */
  private later(fn: () => void, ms: number): void {
    this.game.after(ms / 1000, fn);
  }

  private ensureCrypt(then: () => void): void {
    if (this.game.areaId === "crypt:hollowmere-web") then();
    else {
      this.game.travel({ kind: "crypt", id: "hollowmere-web" }, "from:hall");
      this.later(then, 700);
    }
  }

  private goRoom(roomId: string): void {
    const layout = this.game.state.layout;
    const room = layout.rooms.find((r) => r.id === roomId);
    if (!room) return;
    for (let k = 0; k < room.w * room.d; k++) {
      const i = room.i + 1 + (k % (room.w - 2));
      const j = room.j + room.d - 2 - Math.floor(k / (room.w - 2));
      if (layout.solid[j * layout.w + i] === 0) {
        this.game.blink(i + 0.5, j + 0.5);
        return;
      }
    }
  }

  run(step: number): void {
    ui().set({ demoStep: Math.max(ui().demoStep, step + 1) });
    const g = this.game;
    switch (step) {
      case 0:
        this.ensureCrypt(() => {
          this.goRoom("src/lib");
          this.later(() => {
            g.realm.ingestTestRun({ repo: SCRIPTED_GHOST.repo, testFiles: [SCRIPTED_GHOST.testFile], results: [{ testId: SCRIPTED_GHOST.testId, testFile: SCRIPTED_GHOST.testFile, status: "fail", message: SCRIPTED_GHOST.message }] });
            ui().say({ channel: ui().channel, from: "Kiro hook", body: "Saved src/lib/brew.test.ts → pnpm rr test --changed (1 failing)", tone: "system" });
          }, 600);
        });
        break;
      case 1:
        this.ensureCrypt(() => {
          const id = `ghost:${SCRIPTED_GHOST.repo}:${SCRIPTED_GHOST.testId}`;
          if (!g.entity(id)) {
            ui().toast("Run step 1 first to raise the Ghost.", "ghost");
            return;
          }
          this.goRoom("src/lib");
          g.claim(id);
          this.later(() => {
            g.realm.ingestTestRun({ repo: SCRIPTED_GHOST.repo, testFiles: [SCRIPTED_GHOST.testFile], results: [{ testId: SCRIPTED_GHOST.testId, testFile: SCRIPTED_GHOST.testFile, status: "pass" }] });
            ui().say({ channel: ui().channel, from: "Kiro hook", body: "Saved src/lib/brew.ts → pnpm rr test --changed (all passing)", tone: "system" });
          }, 1600);
        });
        break;
      case 2:
        this.ensureCrypt(() => {
          g.realm.summonLich();
          const lich = g.realm.lich!;
          g.blink(lich.x - 1, lich.y + 2.4);
        });
        break;
      case 3:
        this.ensureCrypt(() => {
          const lich = g.realm.lich;
          if (!lich) {
            ui().toast("No Merge Lich right now. Run step 3 to open a failing PR.", "lich");
            return;
          }
          if (Math.hypot(g.self.x - lich.x, g.self.y - lich.y) > 5) g.blink(lich.x - 1, lich.y + 2.4);
          const fixed = Math.min(2, lich.failing.length);
          g.realm.ingestPrRun(lich.failing.slice(fixed));
          ui().say({ channel: ui().channel, from: "CI", body: `PR #${lich.pr}: ${lich.failing.length} failing after the latest push.`, tone: "system" });
        });
        break;
      case 4:
        this.ensureCrypt(() => {
          const ghost = [...g.state.entities.values()].find((e) => e.kind === "ghost" && (!e.claimant || e.claimant === SELF_ID));
          if (ghost) g.blink(ghost.x - 1.6, ghost.y + 1.6);
          this.later(() => g.director.summon(ghost?.id), 400);
        });
        break;
      case 5: {
        const go = () => {
          const z = g.state.layout.zones.find((zz) => zz.id === "hall-tavern-door")!;
          g.walkTo(z.i + 0.5, z.j + 1);
        };
        if (g.areaId === `hall:${SELF_GUILD}`) {
          g.blink(3, 4.5);
          this.later(go, 300);
        } else {
          g.travel({ kind: "hall", id: "home" }, "from:tavern");
          this.later(() => {
            g.blink(3, 4.5);
            this.later(go, 300);
          }, 700);
        }
        break;
      }
      case 6: {
        const open = () => ui().set({ panel: { kind: "bounty" } });
        if (g.areaId.startsWith("forest:")) open();
        else {
          g.travel({ kind: "forest", id: SELF_GUILD }, "from:hall");
          this.later(open, 900);
        }
        break;
      }
    }
  }
}

export const PR_TITLE = PRS[0]!.title;
