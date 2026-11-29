import { easeVelocity, findPath, moveCircle, MOVE, normalizeHour, screenInputToWorld, type AreaLayout, type AreaRef, type Zone } from "@reporealm/shared";
import { applySeatFacing, DemoRealm, FAMILIAR_ID, SELF_GUILD, SELF_ID, TAVERN_CHATTER } from "../demo/sim.ts";
import { GUILDS } from "../demo/realm.ts";
import { useUi } from "../store/ui.ts";
import type { CharacterEntity, Entity, FxEvent, WorldState } from "../world/model.ts";
import type { IsoRenderer } from "../world/renderer.ts";
import { Director } from "./director.ts";
import { Input } from "./input.ts";
import { describePrompt, type Interaction } from "./interact.ts";

const ui = () => useUi.getState();

/** The client game: owns the world state the renderer draws, runs the demo realm, and exposes actions to the UI. */
export class Game {
  readonly realm = new DemoRealm();
  readonly input = new Input();
  readonly director: Director;
  renderer: IsoRenderer | null = null;
  state: WorldState;
  private hudAt = 0;
  private chatterAt = 6;
  private chatterIdx = 0;
  private encounterSeen = new Map<string, number>();
  private interaction: Interaction | null = null;
  private travelling = false;
  private hp = 100;
  private spikeTick = 0;
  /** The Guild whose Hall we are visiting as a guest, if any. */
  visiting: string | null = null;
  private timers: { at: number; fn: () => void }[] = [];
  private enteredAt = 0;

  /** Run `fn` after `seconds` of game time. */
  after(seconds: number, fn: () => void): void {
    this.timers.push({ at: this.state.time + seconds, fn });
  }

  constructor() {
    const areaId = `hall:${SELF_GUILD}`;
    const layout = this.realm.layout(areaId);
    this.state = this.freshState(areaId, layout);
    this.director = new Director(this);
  }

  private freshState(areaId: string, layout: AreaLayout): WorldState {
    return {
      layout,
      entities: this.realm.entities(areaId),
      selfId: SELF_ID,
      time: this.state?.time ?? 0,
      fx: [],
      haunt: new Map(),
      vaultOpen: this.realm.vaultOpen,
      visitor: false,
      epoch: 0,
      hour: this.state?.hour ?? localHour(),
    };
  }

  private cycleOrigin: { hour: number; t: number } | null = null;

  /** The viewer's time of day from the clock setting. */
  private clockHour(): number {
    const s = ui().settings;
    if (s.clock === "fixed") {
      this.cycleOrigin = null;
      return s.fixedHour;
    }
    if (s.clock === "cycle") {
      // A whole day every 4 minutes, continuing from whatever hour was showing.
      if (!this.cycleOrigin) this.cycleOrigin = { hour: this.state.hour, t: this.state.time };
      return normalizeHour(this.cycleOrigin.hour + ((this.state.time - this.cycleOrigin.t) * 24) / 240);
    }
    this.cycleOrigin = null;
    return localHour();
  }

  get self(): CharacterEntity {
    return this.state.entities.get(SELF_ID) as CharacterEntity;
  }

  get areaId(): string {
    return this.state.layout.id;
  }

  /* ---------------- Areas and travel ---------------- */

  start(): void {
    this.enterArea(`hall:${SELF_GUILD}`, "from:waystone");
    ui().say({ channel: "system", from: "RepoRealm", body: "Welcome to Hollowmere Inc. You are a guest in the Frontend Guild.", tone: "system" });
  }

  enterArea(areaId: string, arrival: string, opts: { visitor?: boolean } = {}): void {
    const prev = this.state.entities;
    prev.delete(SELF_ID);
    prev.delete(FAMILIAR_ID);
    const layout = this.realm.layout(areaId);
    const ents = this.realm.entities(areaId);
    const spot = layout.arrivals[arrival] ?? layout.spawn;
    const look = this.realm.heroLook;
    const me = this.realm.selfEntity(spot.x, spot.y, look);
    ents.set(SELF_ID, me);
    const [kind, id] = areaId.split(":") as [string, string];
    const familiarHere = (kind === "hall" && id === SELF_GUILD) || (kind === "crypt" && id === "hollowmere-web");
    if (familiarHere) ents.set(FAMILIAR_ID, this.realm.familiar(spot.x - 0.8, spot.y + 0.6));
    this.state = this.freshState(areaId, layout);
    this.enteredAt = this.state.time;
    this.state.visitor = !!opts.visitor;
    this.visiting = opts.visitor ? id : null;
    if (kind === "crypt") this.state.haunt = this.realm.hauntTargets(id);
    if (kind === "forest") this.realm.syncForest(id, ents);
    this.applyVisitorRope();
    this.director.onArea(areaId);
    this.interaction = null;
    const guildName = GUILDS.find((g) => g.id === id)?.name ?? "";
    ui().set({
      areaId,
      areaKind: layout.kind,
      areaName: kind === "hall" ? `${guildName} Guild Hall` : layout.name,
      roomName: "",
      bannerKey: ui().bannerKey + 1,
      prompt: null,
      encounter: null,
      channel: kind === "crypt" ? `#${id}` : kind === "hall" ? `#${id}-hall` : kind === "tavern" ? "#tavern" : `#${id}-forest`,
    });
    this.fx("teleport", spot.x, spot.y);
    this.updateHud(true);
  }

  /** Visitors are held inside the Foyer by the velvet rope. */
  private applyVisitorRope(): void {
    const layout = this.state.layout;
    if (layout.kind !== "hall") return;
    for (const p of layout.props) {
      if (p.kind !== "rope") continue;
      layout.solid[Math.floor(p.j) * layout.w + Math.floor(p.i)] = this.state.visitor ? 1 : 0;
    }
  }

  travel(ref: AreaRef, arrival: string, opts: { visitor?: boolean } = {}): void {
    if (this.travelling) return;
    this.travelling = true;
    ui().set({ fading: true, panel: null });
    this.after(0.32, () => {
      this.enterArea(this.realm.areaIdFor(ref), arrival, opts);
      ui().set({ fading: false });
      this.travelling = false;
    });
  }

  /** Where a door or portal zone leads, and the arrival point on the other side. */
  followZone(z: Zone): void {
    if (!z.target) return;
    const here = this.areaId;
    const [kind, id] = here.split(":") as [string, string];
    if (z.target.kind === "crypt") {
      if (this.visiting) {
        ui().toast(`You can't enter ${z.target.id}: GitHub doesn't give you access to it.`, "door");
        return;
      }
      this.travel(z.target, "from:hall");
      return;
    }
    if (z.target.kind === "hall") {
      const arrival = kind === "tavern" ? "from:tavern" : kind === "forest" ? "from:forest" : `from:crypt:${id}`;
      this.travel({ kind: "hall", id: "home" }, arrival);
      return;
    }
    if (z.target.kind === "tavern") {
      this.travel(z.target, "from:door");
      return;
    }
    if (z.target.kind === "forest") {
      if (this.visiting) {
        ui().toast("Only Guild members can enter this Guild's Haunted Forest.", "door");
        return;
      }
      this.travel({ kind: "forest", id: SELF_GUILD }, "from:hall");
    }
  }

  /* ---------------- Frame ---------------- */

  tick(dt: number): void {
    dt = Math.min(0.05, dt);
    let s = this.state;
    s.time += dt;
    s.hour = this.clockHour();
    if (this.timers.length) {
      const due = this.timers.filter((t) => t.at <= s.time);
      this.timers = this.timers.filter((t) => t.at > s.time);
      for (const t of due) t.fn();
      s = this.state;
    }
    this.updateSelf(dt);
    this.updateNpcs(dt);
    this.director.update(dt);
    this.updateZones();
    this.updatePrompt();
    this.updateEncounters();
    this.updateChatter(dt);
    this.updateSpikes(dt);
    this.drainEvents();
    this.animateHaunt(dt);
    if (s.time - this.hudAt > 0.25) this.updateHud(false);
    s.fx = s.fx.filter((f) => s.time - f.at < 3);
  }

  fx(kind: FxEvent["kind"], x: number, y: number, text?: string): void {
    this.state.fx.push({ kind, x, y, text, at: this.state.time });
  }

  private updateSelf(dt: number): void {
    const me = this.self;
    if (!me) return;
    const layout = this.state.layout;
    const inp = this.input;
    let dir = screenInputToWorld(inp.left, inp.right, inp.up, inp.down);
    if (dir.x !== 0 || dir.y !== 0) {
      me.path = undefined;
      if (me.seat) this.standUp(me);
    } else if (me.path && me.path.length > 0) {
      const wp = me.path[0]!;
      const dx = wp.x - me.x;
      const dy = wp.y - me.y;
      const d = Math.hypot(dx, dy);
      if (d < 0.18) {
        me.path.shift();
        if (me.path.length === 0) {
          me.path = undefined;
          this.onArrive();
        }
      } else dir = { x: dx / d, y: dy / d };
    }
    if (me.seat) return;
    me.vx = easeVelocity(me.vx, dir.x * MOVE.speed, dt);
    me.vy = easeVelocity(me.vy, dir.y * MOVE.speed, dt);
    const r = moveCircle(layout, me.x, me.y, me.vx * dt, me.vy * dt);
    me.x = r.x;
    me.y = r.y;
    faceVelocity(me, me.vx, me.vy);
    const speed = Math.hypot(me.vx, me.vy);
    if (me.poseUntil && me.poseUntil > this.state.time && speed < 0.5) return;
    me.poseUntil = undefined;
    me.pose = speed > 0.4 ? "walk" : "idle";
  }

  private pendingArrive: (() => void) | null = null;

  /** Walk the player to a world point, then run `then`. */
  walkTo(x: number, y: number, then?: () => void): void {
    const me = this.self;
    if (!me) return;
    if (me.seat) this.standUp(me);
    me.path = findPath(this.state.layout, me.x, me.y, x, y);
    this.pendingArrive = then ?? null;
    if (me.path.length === 0 && then) {
      this.pendingArrive = null;
      then();
    }
  }

  private onArrive(): void {
    const f = this.pendingArrive;
    this.pendingArrive = null;
    f?.();
  }

  private standUp(me: CharacterEntity): void {
    me.seat = undefined;
    me.pose = "idle";
    const free = findPath(this.state.layout, me.x, me.y, me.x + 0.01, me.y + 0.01);
    void free;
    // Step off the chair onto the nearest walkable tile.
    for (const [dx, dy] of [
      [0, 1],
      [1, 0],
      [0, -1],
      [-1, 0],
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ] as [number, number][]) {
      const nx = Math.floor(me.x) + dx;
      const ny = Math.floor(me.y) + dy;
      if (this.state.layout.solid[ny * this.state.layout.w + nx] === 0) {
        me.x = nx + 0.5;
        me.y = ny + 0.5;
        break;
      }
    }
  }

  sitAt(zone: Zone): void {
    const me = this.self;
    const seats = zone.seats ?? [];
    const taken = new Set<string>();
    for (const e of this.state.entities.values()) if (e.kind === "npc" && e.seat?.zone === zone.id) taken.add(`${Math.floor(e.x)},${Math.floor(e.y)}`);
    const seat = seats.find((s) => !taken.has(`${Math.floor(s.x)},${Math.floor(s.y)}`));
    if (!seat) {
      ui().toast("This Table is full.", "chat");
      return;
    }
    me.path = undefined;
    me.x = seat.x;
    me.y = seat.y;
    me.vx = 0;
    me.vy = 0;
    me.seat = { zone: zone.id, facing: seat.facing };
    me.pose = "sit";
    applySeatFacing(me, seat.facing);
    ui().set({ channel: `#${zone.id}` });
    ui().say({ channel: `#${zone.id}`, from: "RepoRealm", body: `You sit at ${zone.label}. Topic: ${zone.topic ?? "open"}. Voice joins at full volume for everyone at this Table.`, tone: "system" });
  }

  private updateNpcs(dt: number): void {
    const t = this.state.time;
    const layout = this.state.layout;
    for (const e of this.state.entities.values()) {
      if (e.kind === "npc") {
        if (e.seat) {
          e.pose = e.poseUntil && e.poseUntil > t ? e.pose : "sit";
          continue;
        }
        if (e.poseUntil && e.poseUntil > t) continue;
        if (!e.home) {
          e.pose = e.idlePose ?? "idle";
          continue;
        }
        if (!e.path || e.path.length === 0) {
          e.pose = "idle";
          if ((e.nextWander ?? 0) < t) {
            const a = (Math.sin(t * 7.3 + e.x * 3.1) + 1) * Math.PI;
            const rr = e.home.r * (0.3 + ((Math.cos(t * 3.7 + e.y) + 1) / 2) * 0.7);
            e.path = findPath(layout, e.x, e.y, e.home.x + Math.cos(a) * rr, e.home.y + Math.sin(a) * rr).slice(0, 8);
            e.nextWander = t + 3 + ((Math.sin(t + e.x) + 1) / 2) * 5;
          }
          continue;
        }
        stepAlong(layout, e, dt, MOVE.speed * 0.45);
      } else if (e.kind === "gremlin" || e.kind === "creature") {
        const home = e.kind === "creature" ? e.home : null;
        const phase = this.realm.hashSeed(e.id);
        const hx = home ? home.x : e.x;
        const hy = home ? home.y : e.y;
        if (e.kind === "creature") {
          const ang = t * 0.35 + phase;
          const tx = hx + Math.cos(ang) * 1.2;
          const ty = hy + Math.sin(ang * 1.3) * 1.2;
          const r = moveCircle(layout, e.x, e.y, (tx - e.x) * dt * 1.2, (ty - e.y) * dt * 1.2, 0.25);
          e.flip = r.x < e.x;
          e.x = r.x;
          e.y = r.y;
        } else {
          e.flip = Math.sin(t * 0.5 + phase) < 0;
        }
      }
    }
  }

  private updateZones(): void {
    const me = this.self;
    if (!me || this.travelling) return;
    for (const z of this.state.layout.zones) {
      if (!z.target) continue;
      if (me.x < z.i || me.x > z.i + z.w || me.y < z.j || me.y > z.j + z.d) continue;
      const alongJ = z.d >= z.w;
      const near = alongJ ? me.x - z.i < 0.42 : me.y - z.j < 0.42;
      if (near) {
        this.followZone(z);
        return;
      }
    }
  }

  private updatePrompt(): void {
    const me = this.self;
    if (!me) return;
    const next = describePrompt(this, me);
    const prev = this.interaction;
    this.interaction = next;
    const label = next?.label ?? null;
    if ((prev?.label ?? null) !== label) ui().set({ prompt: next ? { label: next.label, key: "E" } : null });
  }

  /** Run the current interaction (the E key). */
  interact(): void {
    this.interaction?.run();
  }

  private updateEncounters(): void {
    const s = ui();
    if (!s.settings.encounters || this.state.layout.kind !== "tavern") {
      if (s.encounter) ui().set({ encounter: null });
      return;
    }
    const me = this.self;
    if (!me) return;
    const t = this.state.time;
    // Let the Area title banner finish before anyone says hello.
    if (t - this.enteredAt < 3.6) return;
    if (s.encounter) {
      const other = this.state.entities.get(s.encounter.personId);
      if (!other || Math.hypot(other.x - me.x, other.y - me.y) > 3.4) ui().set({ encounter: null });
      return;
    }
    for (const e of this.state.entities.values()) {
      if (e.kind !== "npc" || e.guild === "resident") continue;
      const d = Math.hypot(e.x - me.x, e.y - me.y);
      if (d > 2.1) continue;
      if ((this.encounterSeen.get(e.id) ?? -999) > t - 90) continue;
      this.encounterSeen.set(e.id, t);
      const p = this.realm.people.get(e.id);
      if (!p) continue;
      const guild = GUILDS.find((g) => g.id === p.guild)?.name ?? p.guild;
      ui().set({ encounter: { personId: e.id, name: p.name, guild, cls: p.cls } });
      e.bubble = { kind: "dots", until: t + 3 };
      return;
    }
  }

  private updateChatter(dt: number): void {
    if (this.state.layout.kind !== "tavern") return;
    this.chatterAt -= dt;
    if (this.chatterAt > 0) return;
    this.chatterAt = 7 + (this.chatterIdx % 3) * 2;
    const line = TAVERN_CHATTER[this.chatterIdx++ % TAVERN_CHATTER.length]!;
    const e = this.state.entities.get(line.who);
    const p = this.realm.people.get(line.who);
    if (!e || !p || e.kind !== "npc") return;
    e.bubble = { kind: line.bubble, until: this.state.time + 4 };
    ui().say({ channel: "#tavern", from: p.name, body: line.body, tone: "person" });
  }

  private updateSpikes(dt: number): void {
    const me = this.self;
    if (!me || this.state.layout.kind !== "crypt") return;
    this.spikeTick -= dt;
    let onSpike = false;
    for (const e of this.state.entities.values()) if (e.kind === "spike" && Math.abs(e.x - me.x) < 0.45 && Math.abs(e.y - me.y) < 0.45) onSpike = true;
    if (onSpike && this.spikeTick <= 0) {
      this.spikeTick = 0.5;
      this.hp = Math.max(0, this.hp - 5);
      this.fx("hit", me.x, me.y, "-5 HP");
      if (this.hp === 0) {
        ui().toast("You fell to the spike traps. Fix the lint errors to disarm them.", "spike");
        this.hp = 100;
        const spawn = this.state.layout.spawn;
        me.x = spawn.x;
        me.y = spawn.y;
        this.fx("teleport", me.x, me.y);
      }
      this.updateHud(true);
    } else if (!onSpike && this.hp < 100 && this.spikeTick < -3) {
      this.hp = Math.min(100, this.hp + 5);
      this.spikeTick = -2.5;
      this.updateHud(true);
    }
  }

  private drainEvents(): void {
    const evs = this.realm.events.splice(0);
    const here = this.areaId;
    for (const ev of evs) {
      switch (ev.kind) {
        case "ghostRose": {
          const room = ev.ghost.room || "the Lobby";
          ui().toast(`A Ghost rose in ${room}`, "ghost");
          ui().say({ channel: "system", from: "Test run", body: `${ev.ghost.testId.split(" > ").slice(1).join(" › ")} is failing.`, tone: "system" });
          if (here === `crypt:${ev.ghost.repo}`) this.fx("teleport", ev.ghost.x, ev.ghost.y);
          break;
        }
        case "ghostBanished": {
          const short = ev.ghost.testId.split(" > ").slice(-1)[0];
          ui().toast(`Ghost banished: ${short}`, "ghost");
          if (here === `crypt:${ev.ghost.repo}`) this.fx("banish", ev.ghost.x, ev.ghost.y, "Banished!");
          break;
        }
        case "lichHit":
          if (here === this.realm.lichArea) this.fx("hit", ev.lich.x, ev.lich.y, `-${ev.damage}`);
          ui().toast(`The Merge Lich takes ${ev.damage} damage (${ev.lich.hp}/${ev.lich.maxHp} HP)`, "lich");
          break;
        case "lichDefeated": {
          const layout = this.realm.layout(this.realm.lichArea);
          const vault = layout.zones.find((z) => z.kind === "vault")!;
          if (here === this.realm.lichArea) this.fx("vault", vault.i + 1.5, vault.j + 0.5, "The Vault opens!");
          this.state.vaultOpen = true;
          ui().toast(`PR #${ev.lich.pr} is green. The Merge Lich falls and the Vault opens!`, "star");
          ui().toast("Trophy: Lich Slayer added to the Frontend trophy wall", "star");
          break;
        }
        case "lichSummoned":
          this.state.vaultOpen = false;
          ui().toast(`PR #${ev.lich.pr} has ${ev.lich.hp} failing tests. The Merge Lich seals the Vault.`, "lich");
          if (here === this.realm.lichArea) this.fx("teleport", ev.lich.x, ev.lich.y);
          break;
        case "xp":
          ui().set({ xp: ui().xp + ev.amount });
          ui().toast(`+${ev.amount} XP · ${ev.reason}`, "xp");
          break;
      }
    }
    if (evs.length && this.state.layout.kind === "crypt") {
      const repo = this.areaId.slice(6);
      this.realm.syncCryptEnemies(repo, this.state.entities);
      this.state.vaultOpen = this.realm.vaultOpen;
    }
  }

  private animateHaunt(dt: number): void {
    if (this.state.layout.kind !== "crypt") return;
    const targets = this.realm.hauntTargets(this.areaId.slice(6));
    const k = Math.min(1, dt / 1.5);
    for (const [room, target] of targets) {
      const cur = this.state.haunt.get(room) ?? target;
      this.state.haunt.set(room, cur + (target - cur) * k * 3);
    }
  }

  updateHud(force: boolean): void {
    this.hudAt = this.state.time;
    const layout = this.state.layout;
    let counts = { ghosts: 0, gremlins: 0, liches: 0, spikes: 0 };
    if (layout.kind === "crypt") {
      for (const e of this.state.entities.values()) {
        if (e.kind === "ghost") counts.ghosts++;
        else if (e.kind === "gremlin") counts.gremlins++;
        else if (e.kind === "lich") counts.liches++;
        else if (e.kind === "spike") counts.spikes++;
      }
    } else counts = this.realm.guildCounts(this.visiting ?? SELF_GUILD);
    let roomName = "";
    const me = this.self;
    if (me && layout.kind === "crypt") {
      const room = layout.rooms.find((r) => me.x >= r.i && me.x < r.i + r.w && me.y >= r.j && me.y < r.j + r.d);
      roomName = room ? (room.id === "" ? "Lobby · /" : room.id) : "Corridor";
    }
    const cur = ui();
    const same = cur.counts.ghosts === counts.ghosts && cur.counts.gremlins === counts.gremlins && cur.counts.liches === counts.liches && cur.counts.spikes === counts.spikes;
    // The HUD clock only needs to change once a game minute.
    const hour = Math.floor(this.state.hour * 60) / 60;
    if (force || !same || cur.roomName !== roomName || cur.hp !== this.hp || cur.hour !== hour) ui().set({ counts, roomName, hp: this.hp, hour });
  }

  /* ---------------- Actions used by the UI ---------------- */

  entity(id: string): Entity | undefined {
    return this.state.entities.get(id);
  }

  claim(id: string): void {
    const e = this.entity(id);
    if (!e) return;
    if (this.realm.claim(e, SELF_ID)) {
      this.fx("claim", e.x, e.y, "Claimed");
      ui().set({ claimed: [...ui().claimed, id] });
      ui().toast(e.kind === "ghost" ? "Ghost claimed. Fix the test and save to banish it." : "Gremlin claimed. Close the issue on GitHub to defeat it.", "flag");
    } else ui().toast("Someone else already claimed this.", "flag");
  }

  release(id: string): void {
    const e = this.entity(id);
    if (!e) return;
    this.realm.release(e, SELF_ID);
    ui().set({ claimed: ui().claimed.filter((c) => c !== id) });
  }

  emote(kind: "wave" | "cheer" | "dance" | "highfive"): void {
    const me = this.self;
    if (!me) return;
    const t = this.state.time;
    if (me.seat && kind !== "wave") this.standUp(me);
    me.pose = kind === "wave" ? "wave" : kind === "dance" ? "cheer" : "cheer";
    me.poseUntil = t + 1.6;
    me.bubble = { kind: kind === "dance" ? "note" : "heart", until: t + 1.6 };
    if (kind === "highfive") {
      const near = [...this.state.entities.values()].find((e) => e.kind === "npc" && e.guild !== "resident" && Math.hypot(e.x - me.x, e.y - me.y) < 2.2) as CharacterEntity | undefined;
      if (near) this.highFive(near.id);
      else ui().toast("Stand next to someone to high-five.", "chat");
    }
  }

  highFive(personId: string): void {
    const me = this.self;
    const other = this.entity(personId) as CharacterEntity | undefined;
    if (!me || !other) return;
    const t = this.state.time;
    for (const c of [me, other]) {
      c.pose = "cheer";
      c.poseUntil = t + 1.4;
      c.bubble = { kind: "heart", until: t + 2 };
    }
    // Face each other.
    faceVelocity(me, other.x - me.x, other.y - me.y);
    if (!other.seat) faceVelocity(other, me.x - other.x, me.y - other.y);
    this.fx("highfive", (me.x + other.x) / 2, (me.y + other.y) / 2, "High five!");
    ui().toast(`You high-fived ${other.name}!`, "star");
  }

  sendChat(body: string): void {
    const text = body.trim().slice(0, 500);
    if (!text) return;
    const me = this.self;
    ui().say({ channel: ui().channel, from: me?.name ?? "You", body: text, tone: "person" });
    if (me) me.bubble = { kind: "dots", until: this.state.time + 3 };
  }

  /** Teleport within the current Area (used by the demo script). */
  blink(x: number, y: number): void {
    const me = this.self;
    if (!me) return;
    if (me.seat) this.standUp(me);
    this.fx("teleport", me.x, me.y);
    me.x = x;
    me.y = y;
    me.path = undefined;
    this.fx("teleport", x, y);
    const fam = this.entity(FAMILIAR_ID);
    if (fam && fam.kind === "familiar" && fam.action === "follow") {
      fam.x = x - 0.7;
      fam.y = y + 0.5;
    }
  }

  clickWorld(cx: number, cy: number): void {
    const r = this.renderer;
    if (!r) return;
    const hit = r.pick(cx, cy, this.state);
    if (hit) {
      const e = this.entity(hit)!;
      if (e.kind === "npc") {
        const p = this.realm.people.get(e.id);
        if (p) ui().set({ panel: { kind: "card", personId: e.id } });
        return;
      }
      if (e.kind !== "familiar" && e.kind !== "chest") {
        ui().set({ panel: { kind: "inspect", id: hit } });
        this.state.highlight = hit;
        return;
      }
    }
    const w = r.screenToWorld(cx, cy);
    this.walkTo(w.x, w.y);
  }
}

function localHour(): number {
  const now = new Date();
  return now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
}

export function faceVelocity(e: CharacterEntity, vx: number, vy: number): void {
  const sx = vx - vy;
  const sy = (vx + vy) * 0.5;
  if (Math.abs(sx) + Math.abs(sy) < 0.05) return;
  e.view = sy < -0.05 ? "back" : sy > 0.05 ? "front" : e.view;
  if (Math.abs(sx) > 0.05) e.flip = sx < 0;
}

function stepAlong(layout: AreaLayout, e: CharacterEntity, dt: number, speed: number): void {
  const wp = e.path![0]!;
  const dx = wp.x - e.x;
  const dy = wp.y - e.y;
  const d = Math.hypot(dx, dy);
  if (d < 0.15) {
    e.path!.shift();
    return;
  }
  const r = moveCircle(layout, e.x, e.y, (dx / d) * speed * dt, (dy / d) * speed * dt);
  e.x = r.x;
  e.y = r.y;
  faceVelocity(e, dx, dy);
  e.pose = "walk";
}

export const game = new Game();
