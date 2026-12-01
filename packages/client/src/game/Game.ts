import {
  applyDelta,
  CONFIG,
  easeVelocity,
  findPath,
  faceVelocity,
  mirrorFromSnapshot,
  moveCircle,
  MOVE,
  normalizeHour,
  screenInputToWorld,
  type AreaDelta,
  type AreaLayout,
  type AreaSnapshot,
  type CharacterEntity,
  type ClientAction,
  type EmoteKind,
  type Entity,
  type FxEvent,
  type Mirror,
  type Notify,
  type Request,
  type ResponseOf,
  type WalkGrid,
} from "@reporealm/shared";
import { audio } from "../audio/index.ts";
import { calendarNotified } from "../calendar/store.ts";
import { connectWorld, sameEntry, type Entry } from "../net/connect.ts";
import type { SourceStatus, WorldSource } from "../net/source.ts";
import { useUi } from "../store/ui.ts";
import type { WorldState } from "../world/model.ts";
import type { IsoRenderer } from "../world/renderer.ts";
import { Input } from "./input.ts";
import { describePrompt, type Interaction } from "./interact.ts";
import { buildReplayState, type ReplayView } from "./replay.ts";
import { checkLiveOffers, resetStreams, streamNotified } from "./stream.ts";
import { voice } from "../voice/index.ts";

const ui = () => useUi.getState();

/** A blank layout shown for the instant before the first snapshot arrives. */
const EMPTY_LAYOUT: AreaLayout = {
  id: "",
  kind: "hall",
  name: "",
  theme: "hall",
  w: 1,
  h: 1,
  floor: ["none"],
  solid: [1],
  wallH: [0],
  backWalls: [],
  props: [],
  zones: [],
  rooms: [],
  spawn: { x: 0.5, y: 0.5 },
  arrivals: {},
  slabDepth: 20,
};

const SELF_HELD_POSES = new Set(["sit", "cast", "cheer", "wave"]);

interface Predicted {
  x: number;
  y: number;
  vx: number;
  vy: number;
  path?: { x: number; y: number }[];
  view: "front" | "back";
  flip: boolean;
  moving: boolean;
}

/**
 * The Client game. It mirrors the Area the host (Server or offline demo) sends, predicts
 * the Player's own movement so it feels instant, smooths everyone else, computes what E
 * does, and turns UI intents into actions. The host is the authority on everything else.
 */
export class Game {
  readonly input = new Input();
  renderer: IsoRenderer | null = null;
  source: WorldSource | null = null;
  state: WorldState = blankState();
  ready = false;
  private mirror: Mirror | null = null;
  private display = new Map<string, { src: Entity; view: Entity }>();
  /** Client time minus host time, from the latest message. */
  private offset = 0;
  private me: Predicted = { x: 0, y: 0, vx: 0, vy: 0, view: "front", flip: false, moving: false };
  private grid: WalkGrid = EMPTY_LAYOUT;
  private seq = 0;
  /** The host's latest position fence; sent with every position report. */
  private fence = 0;
  private history = new Map<number, { x: number; y: number }>();
  private lastSentAt = -1;
  private lastSent = { x: 0, y: 0 };
  private standRequested = false;
  private interaction: Interaction | null = null;
  private hudAt = 0;
  private starting: Promise<void> | null = null;
  private entry: Entry | null = null;
  private cycleOrigin: { hour: number; t: number } | null = null;
  private serverCounts = { ghosts: 0, gremlins: 0, liches: 0, spikes: 0 };
  /** A History_Replay on screen (Requirement 34): drawn instead of the live Crypt, which keeps running underneath. */
  private replay: { repo: string; sha: string; state: WorldState } | null = null;
  /** When the History_Slider last moved: picks wait a moment so a dragged slider asks once. */
  private pickTimer: ReturnType<typeof setTimeout> | null = null;

  /* ================= Connection ================= */

  /**
   * Connect for an entry (Guest, or a Player's Realm). Entering again with the same entry
   * keeps the running world; a different one replaces it.
   */
  start(entry: Entry = ui().entry ?? { kind: "guest" }): Promise<void> {
    if (this.starting && sameEntry(this.entry, entry)) return this.starting;
    this.source?.stop();
    this.source = null;
    this.ready = false;
    this.mirror = null;
    this.display.clear();
    this.state = blankState();
    this.entry = entry;
    this.replay = null;
    ui().set({ chat: [], toasts: [], claimed: [], permission: null, encounter: null, panel: null, history: null, replaying: false });
    resetStreams();
    voice.reset();
    voice.bind({
      selfId: () => this.state.selfId,
      allowed: () => this.source?.mode === "server" && this.entry?.kind === "player",
      act: (a) => this.act(a),
      signal: (m) => this.source?.voiceSignal?.(m),
      ice: () => this.source?.voiceIce?.() ?? Promise.resolve(null),
    });
    const attempt = connectWorld(
      {
        enter: (s, layout) => this.onEnter(s, layout),
        delta: (d) => this.onDelta(d),
        notify: (n) => this.onNotify(n),
        status: (s) => this.onStatus(s),
        voiceSignal: (m) => voice.onSignal(m),
      },
      entry,
    ).then(
      (src) => {
        if (this.entry !== entry) return src.stop();
        this.source = src;
        if (src.mode === "offline") ui().say({ channel: "system", from: "RepoRealm", body: "Offline demo: the server isn't reachable, so you're exploring a local copy of Hollowmere on your own.", tone: "system" });
      },
      (err: Error) => {
        if (this.entry !== entry) return;
        this.starting = null;
        this.entry = null;
        const why: Record<string, string> = {
          no_access: "You aren't a member of that Realm on GitHub any more.",
          no_realm: "That Realm isn't available.",
          unauthorized: "Your sign-in expired. Sign in with GitHub again.",
        };
        ui().set({ screen: "title", notice: why[err.message] ?? "The RepoRealm server isn't reachable right now." });
      },
    );
    this.starting = attempt;
    return attempt;
  }

  private onStatus(s: SourceStatus): void {
    const was = ui().connection;
    ui().set({ connection: s });
    // Back after a drop: the Server took us out of voice with the old socket.
    if (s === "online" && was === "reconnecting") voice.onReconnect();
    if (s === "expired") voice.reset();
    if (s === "expired") {
      const player = this.entry?.kind === "player";
      this.starting = null;
      this.entry = null;
      ui().set({ screen: "title", notice: player ? "Your access changed or your sign-in expired. Sign in again." : "Your guest pass expired. Enter again to keep playing." });
    }
  }

  act(a: ClientAction): void {
    this.source?.act(a);
  }

  request<K extends Request["kind"]>(r: Extract<Request, { kind: K }>): Promise<ResponseOf[K] | null> {
    return this.source ? this.source.request(r) : Promise.resolve(null);
  }

  get offline(): boolean {
    return this.source?.mode === "offline";
  }

  /* ================= Host messages ================= */

  private onEnter(s: AreaSnapshot, layout: AreaLayout): void {
    // Moved out of the Crypt being remembered (a teleport, a flare): back to the live world.
    const hist = ui().history;
    if (hist && s.areaId !== `crypt:${hist.repo}`) this.closeHistory(false);
    const firstArea = !this.ready || this.state.layout.id !== s.areaId;
    this.offset = this.state.time - s.serverTime;
    this.mirror = mirrorFromSnapshot(s);
    for (const e of this.mirror.entities.values()) this.convertTimes(e);
    this.display.clear();
    this.grid = s.visitor ? visitorGrid(layout) : layout;
    const self = this.mirror.entities.get(s.self.id) as CharacterEntity | undefined;
    this.me = { x: self?.x ?? layout.spawn.x, y: self?.y ?? layout.spawn.y, vx: 0, vy: 0, view: "front", flip: false, moving: false };
    this.history.clear();
    this.fence = s.self.fence;
    this.lastSent = { x: this.me.x, y: this.me.y };
    this.standRequested = false;
    this.state = {
      ...blankState(),
      layout,
      selfId: s.self.id,
      time: this.state.time,
      hour: this.state.hour,
      vaultOpen: s.vaultOpen,
      visitor: s.visitor,
    };
    this.serverCounts = s.counts;
    for (const [zoneId, topic] of Object.entries(s.topics ?? {})) this.applyTopic(zoneId, topic);
    this.ready = true;
    this.syncDisplay(0);
    this.interaction = null;
    ui().set({
      areaId: s.areaId,
      areaKind: s.areaKind,
      areaName: s.areaName,
      roomName: "",
      bannerKey: firstArea ? ui().bannerKey + 1 : ui().bannerKey,
      prompt: null,
      encounter: null,
      channel: s.channel,
      hp: s.self.hp,
      maxHp: s.self.maxHp,
      xp: s.self.xp,
      claimed: s.self.claimed,
      counts: s.counts,
      selfId: s.self.id,
      selfName: s.self.name,
      selfAppearance: s.self.appearance,
      guildName: s.self.guildName,
      guildmasterOf: s.self.guildmasterOf ?? [],
      guildSettings: s.self.guildSettings ?? null,
      sealed: !!s.self.sealed,
      onLeaderboard: !!s.self.leaderboard,
      slack: s.slack ?? "",
      trophies: s.trophies ?? [],
      warRoom: s.warRoom ?? null,
      realmId: s.realmId ?? "demo",
      hunt: s.hunt ? { ...s.hunt, endsAtLocal: s.hunt.endsAt + this.offset } : null,
      fading: false,
    });
    if (firstArea) this.fx({ kind: "teleport", x: this.me.x, y: this.me.y });
    voice.setSealed(!!s.self.sealed);
    this.updateHud(true);
  }

  private convertTimes(e: Entity): void {
    if ("bubble" in e && e.bubble) e.bubble = { ...e.bubble, until: e.bubble.until + this.offset };
    if ((e.kind === "player" || e.kind === "npc") && e.buffUntil !== undefined) e.buffUntil += this.offset;
  }

  private onDelta(d: AreaDelta): void {
    const m = this.mirror;
    if (!m) return;
    // While remembering, live changes aren't drawn or kept: closing asks for a fresh snapshot.
    if (this.replay) return;
    this.offset = this.state.time - d.serverTime;
    const r = applyDelta(m, d, (_prev, next) => this.convertTimes(next));
    if (r === "gap") {
      this.source?.resync();
      return;
    }
    if (r === "stale") return;
    if (d.vaultOpen !== undefined) this.state.vaultOpen = d.vaultOpen;
    // Reconcile: compare where the host put us with where we were when it applied that input.
    const self = m.entities.get(this.state.selfId) as CharacterEntity | undefined;
    if (!self) return;
    if (self.seat) {
      this.me.x = self.x;
      this.me.y = self.y;
      this.me.path = undefined;
      return;
    }
    this.standRequested = false;
    const then = this.history.get(d.ackInput);
    if (then && Math.hypot(then.x - self.x, then.y - self.y) > CONFIG.snapDistance) this.snapTo(self.x, self.y, this.fence);
    for (const k of this.history.keys()) if (k < d.ackInput - 120) this.history.delete(k);
  }

  /** A Table's topic sign (from the host): the zone and its sign prop. */
  private applyTopic(zoneId: string, topic: string): void {
    const L = this.state.layout;
    const z = L.zones.find((x) => x.id === zoneId);
    if (z) z.topic = topic;
    for (const p of L.props) if (p.kind === "sign" && p.zone === zoneId) p.label = topic;
  }

  private snapTo(x: number, y: number, fence: number): void {
    this.fence = fence;
    this.me.x = x;
    this.me.y = y;
    this.me.vx = 0;
    this.me.vy = 0;
    this.me.path = undefined;
    this.history.clear();
    this.lastSent = { x, y };
  }

  private onNotify(n: Notify): void {
    audio.onNotify(n);
    const s = ui();
    switch (n.kind) {
      case "toast":
        s.toast(n.text, n.icon);
        break;
      case "chat":
        s.say({ channel: n.channel, from: n.from, body: n.body, tone: n.tone });
        break;
      case "permission":
        s.set({ permission: n.request ? { requestId: n.request.requestId, familiarName: n.request.familiarName, title: n.request.title, kind: n.request.kind, room: n.request.room, deadline: performance.now() + n.request.expiresInMs } : null });
        break;
      case "encounter":
        s.set({ encounter: n.encounter ? { personId: n.encounter.personId, name: n.encounter.name, guild: n.encounter.guild, cls: n.encounter.cls, appearance: n.encounter.appearance } : null });
        break;
      case "self":
        s.set({ ...(n.hp !== undefined ? { hp: n.hp } : {}), ...(n.xp !== undefined ? { xp: n.xp } : {}), ...(n.claimed ? { claimed: n.claimed } : {}), ...(n.sealed !== undefined ? { sealed: n.sealed } : {}), ...(n.leaderboard !== undefined ? { onLeaderboard: n.leaderboard } : {}) });
        if (n.sealed !== undefined) voice.setSealed(n.sealed);
        break;
      case "voice":
        voice.onPeers(n.peers);
        break;
      case "counts":
        this.serverCounts = n.counts;
        this.updateHud(true);
        break;
      case "fx":
        this.fx(n.fx);
        break;
      case "demoStep":
        s.set({ demoStep: Math.max(s.demoStep, n.step + 1) });
        break;
      case "snap":
        this.snapTo(n.x, n.y, n.fence);
        break;
      case "walkTo":
        this.walkTo(n.x, n.y);
        break;
      case "panel":
        s.set({ panel: { kind: n.panel } });
        break;
      case "channel":
        s.set({ channel: n.channel });
        break;
      case "calendar":
        calendarNotified(n);
        break;
      case "history": {
        // Joining a channel shows its last messages; system notes stay.
        const keep = s.chat.filter((c) => c.channel === "system").slice(-4);
        s.set({ chat: [] });
        for (const c of keep) s.say({ channel: c.channel, from: c.from, body: c.body, tone: c.tone });
        for (const l of n.lines) s.say({ channel: n.channel, from: l.from, body: l.body, tone: l.tone });
        break;
      }
      case "invite":
        s.set({ invite: n.invite });
        break;
      case "flare":
        s.set({ flare: n.flare });
        break;
      case "knock":
        s.set({ knock: n.knock });
        break;
      case "alliance":
        s.set({ alliance: n.proposal });
        break;
      case "hunt":
        s.set({ hunt: n.hunt ? { ...n.hunt, endsAtLocal: n.hunt.endsAt + this.offset } : null });
        break;
      case "topic":
        this.applyTopic(n.zoneId, n.topic);
        this.renderer?.invalidate();
        s.set({ topicTick: s.topicTick + 1 });
        break;
      case "stream":
      case "streamData":
        streamNotified(n);
        break;
      case "replay:list":
        this.onReplayList(n);
        break;
      case "diff":
        // A new Diff_View shows again even if the last one was hidden.
        s.set({ diff: n.diff, ...(n.diff?.id !== s.diffHidden ? { diffHidden: "" } : {}) });
        break;
      case "diffFiles":
        if (s.diffFiles && s.diffFiles.repo === n.repo && s.diffFiles.pr === n.pr) s.set({ diffFiles: { ...s.diffFiles, files: n.files } });
        break;
      case "replay:view":
        this.onReplayView(n);
        break;
      case "error":
        if (n.code === "invalid_payload") console.warn("[server]", n.message);
        break;
    }
  }

  /* ================= Frame ================= */

  tick(dt: number): void {
    dt = Math.min(0.05, dt);
    const s = this.state;
    s.time += dt;
    s.hour = this.clockHour();
    this.source?.step?.(dt);
    if (!this.ready) return;
    if (this.replay) return this.tickReplay(dt);
    this.updateSelf(dt);
    this.sendInput();
    this.syncDisplay(dt);
    this.updatePrompt();
    this.animateHaunt(dt);
    audio.frame(s);
    s.speaking = voice.speaking;
    if (s.time - this.hudAt > 0.25) {
      this.updateHud(false);
      checkLiveOffers(s, this.me);
    }
    // Drop effects older than 3 s, in place.
    let live = 0;
    for (const f of s.fx) if (s.time - f.at < 3) s.fx[live++] = f;
    s.fx.length = live;
  }

  fx(f: Omit<FxEvent, "at">): void {
    this.state.fx.push({ ...f, at: this.state.time });
  }

  private clockHour(): number {
    const st = ui().settings;
    if (st.clock === "fixed") {
      this.cycleOrigin = null;
      return st.fixedHour;
    }
    if (st.clock === "cycle") {
      if (!this.cycleOrigin) this.cycleOrigin = { hour: this.state.hour, t: this.state.time };
      return normalizeHour(this.cycleOrigin.hour + ((this.state.time - this.cycleOrigin.t) * 24) / CONFIG.cycleSecondsPerDay);
    }
    this.cycleOrigin = null;
    return localHour();
  }

  private get selfSrc(): CharacterEntity | undefined {
    return this.mirror?.entities.get(this.state.selfId) as CharacterEntity | undefined;
  }

  private updateSelf(dt: number): void {
    const me = this.me;
    const src = this.selfSrc;
    const inp = this.input;
    let dir = screenInputToWorld(inp.left, inp.right, inp.up, inp.down);
    if (src?.seat) {
      // Seated: moving stands you up (the host moves you off the chair).
      if ((dir.x !== 0 || dir.y !== 0) && !this.standRequested) {
        this.standRequested = true;
        this.act({ type: "stand" });
      }
      me.vx = 0;
      me.vy = 0;
      me.moving = false;
      return;
    }
    if (dir.x !== 0 || dir.y !== 0) me.path = undefined;
    else if (me.path && me.path.length > 0) {
      const wp = me.path[0]!;
      const dx = wp.x - me.x;
      const dy = wp.y - me.y;
      const d = Math.hypot(dx, dy);
      if (d < 0.18) {
        me.path.shift();
        if (me.path.length === 0) me.path = undefined;
      } else dir = { x: dx / d, y: dy / d };
    }
    me.vx = easeVelocity(me.vx, dir.x * MOVE.speed, dt);
    me.vy = easeVelocity(me.vy, dir.y * MOVE.speed, dt);
    const r = moveCircle(this.grid, me.x, me.y, me.vx * dt, me.vy * dt, CONFIG.radius);
    me.x = r.x;
    me.y = r.y;
    faceVelocity(me, me.vx, me.vy);
    me.moving = Math.hypot(me.vx, me.vy) > 0.4;
  }

  /** Report the predicted position to the host at most every 50 ms while it changes. */
  private sendInput(): void {
    const t = this.state.time;
    const moved = Math.hypot(this.me.x - this.lastSent.x, this.me.y - this.lastSent.y) > 0.01;
    if (!moved || t - this.lastSentAt < 0.05) return;
    this.lastSentAt = t;
    this.lastSent = { x: this.me.x, y: this.me.y };
    const seq = ++this.seq;
    this.history.set(seq, { x: this.me.x, y: this.me.y });
    this.source?.input({ seq, x: this.me.x, y: this.me.y, fence: this.fence });
  }

  /** Build the renderer's entity map: predicted self, smoothed others. */
  private syncDisplay(dt: number): void {
    const m = this.mirror;
    if (!m) return;
    const k = 1 - Math.exp(-dt * 14);
    const out = this.state.entities;
    out.clear();
    for (const [id, src] of m.entities) {
      let d = this.display.get(id);
      if (!d || d.src !== src) {
        const view = { ...src } as Entity;
        if (d) {
          view.x = d.view.x;
          view.y = d.view.y;
        }
        d = { src, view };
        this.display.set(id, d);
      } else {
        const { x, y } = d.view;
        Object.assign(d.view, src);
        d.view.x = x;
        d.view.y = y;
      }
      const v = d.view;
      if (id === this.state.selfId && v.kind === "player") {
        v.x = this.me.x;
        v.y = this.me.y;
        if (!SELF_HELD_POSES.has(src.kind === "player" ? src.pose : "")) {
          v.view = this.me.view;
          v.flip = this.me.flip;
          v.pose = this.me.moving ? "walk" : "idle";
        }
      } else {
        const dist = Math.hypot(src.x - v.x, src.y - v.y);
        if (dist > 3 || dt === 0) {
          v.x = src.x;
          v.y = src.y;
        } else {
          v.x += (src.x - v.x) * k;
          v.y += (src.y - v.y) * k;
        }
      }
      out.set(id, v);
    }
    // Deleting the current key while iterating a Map is safe.
    for (const id of this.display.keys()) if (!m.entities.has(id)) this.display.delete(id);
  }

  private updatePrompt(): void {
    const me = this.self;
    if (!me) return;
    const next = describePrompt(this, me);
    const prev = this.interaction;
    this.interaction = next;
    if ((prev?.label ?? null) !== (next?.label ?? null)) ui().set({ prompt: next ? { label: next.label, key: "E" } : null });
  }

  /** Enemies per Room, refilled each frame. */
  private hauntCounts = new Map<string, number>();

  private animateHaunt(dt: number, st: WorldState = this.state): void {
    const layout = st.layout;
    if (layout.kind !== "crypt") return;
    const counts = this.hauntCounts;
    counts.clear();
    for (const r of layout.rooms) counts.set(r.id, 0);
    for (const e of st.entities.values()) if ((e.kind === "ghost" || e.kind === "gremlin" || e.kind === "spike") && counts.has(e.room)) counts.set(e.room, counts.get(e.room)! + 1);
    const k = Math.min(1, (dt / 1.5) * 3);
    for (const [room, n] of counts) {
      const target = Math.min(1, n / 4);
      const cur = st.haunt.get(room) ?? target;
      st.haunt.set(room, cur + (target - cur) * k);
    }
  }

  updateHud(force: boolean): void {
    this.hudAt = this.state.time;
    // The HUD describes what is drawn: the remembered Crypt while replaying.
    const shown = this.view;
    const layout = shown.layout;
    let counts = this.serverCounts;
    if (layout.kind === "crypt") {
      counts = { ghosts: 0, gremlins: 0, liches: 0, spikes: 0 };
      for (const e of shown.entities.values()) {
        if (e.kind === "ghost") counts.ghosts++;
        else if (e.kind === "gremlin") counts.gremlins++;
        else if (e.kind === "lich") counts.liches++;
        else if (e.kind === "spike") counts.spikes++;
      }
    }
    let roomName = "";
    const me = (this.replay && shown.focus) || this.me;
    if (layout.kind === "crypt") {
      const room = layout.rooms.find((r) => me.x >= r.i && me.x < r.i + r.w && me.y >= r.j && me.y < r.j + r.d);
      roomName = room ? (room.id === "" ? "Lobby · /" : room.id) : "Corridor";
    }
    const cur = ui();
    const same = cur.counts.ghosts === counts.ghosts && cur.counts.gremlins === counts.gremlins && cur.counts.liches === counts.liches && cur.counts.spikes === counts.spikes;
    const hour = Math.floor(this.state.hour * 60) / 60;
    if (force || !same || cur.roomName !== roomName || cur.hour !== hour) ui().set({ counts, roomName, hour });
  }

  /* ================= History_Replay (Requirement 34) ================= */

  /** What the renderer draws: the remembered Crypt while replaying, else the live Area. */
  get view(): WorldState {
    return this.replay?.state ?? this.state;
  }

  get replaying(): boolean {
    return !!this.replay;
  }

  /** Open the History_Slider for the Crypt the Player stands in. */
  openHistory(): void {
    const layout = this.state.layout;
    if (!this.ready || layout.kind !== "crypt") {
      ui().toast("The History Slider opens inside a Crypt.", "door");
      return;
    }
    const repo = layout.id.slice(6);
    this.me.vx = 0;
    this.me.vy = 0;
    this.me.path = undefined;
    ui().set({ history: { repo, commits: null, sha: null, view: null }, replaying: true, prompt: null, panel: null });
    this.act({ type: "replay:open", repo });
  }

  /** Show a commit; while the slider is dragged only the last pick is asked for. */
  pickCommit(sha: string, wait = 180): void {
    const h = ui().history;
    if (!h || h.sha === sha) return;
    ui().set({ history: { ...h, sha } });
    if (this.pickTimer) clearTimeout(this.pickTimer);
    this.pickTimer = setTimeout(() => {
      this.pickTimer = null;
      const now = ui().history;
      if (now?.sha === sha) this.act({ type: "replay:pick", repo: now.repo, sha });
    }, wait);
  }

  /** Close the History_Slider and return to the live Crypt (Requirement 34.5). */
  closeHistory(resync = true): void {
    if (this.pickTimer) clearTimeout(this.pickTimer);
    this.pickTimer = null;
    const wasReplaying = !!this.replay;
    const open = !!ui().history;
    this.replay = null;
    if (open) ui().set({ history: null, replaying: false });
    if (!open && !wasReplaying) return;
    this.act({ type: "replay:close" });
    this.renderer?.invalidate();
    // Live deltas were dropped while remembering: start again from a fresh snapshot.
    if (resync && wasReplaying) this.source?.resync();
    this.updateHud(true);
  }

  private onReplayList(n: Extract<Notify, { kind: "replay:list" }>): void {
    const h = ui().history;
    if (!h || h.repo !== n.repo) return;
    if (n.commits.length === 0) {
      // Refused or empty: the toast says why.
      this.closeHistory();
      return;
    }
    ui().set({ history: { ...h, commits: n.commits } });
    // Open on the newest commit: the Crypt as its head remembers it.
    this.pickCommit(n.commits[0]!.sha, 0);
  }

  private onReplayView(n: ReplayView): void {
    const h = ui().history;
    if (!h || h.repo !== n.repo || h.sha !== n.sha) return;
    const live = this.state.layout.rooms.find((r) => this.me.x >= r.i && this.me.x < r.i + r.w && this.me.y >= r.j && this.me.y < r.j + r.d);
    const keepFocus = this.replay?.state.focus;
    const state = buildReplayState(n, { time: this.state.time, hour: this.state.hour, ...(live ? { focusRoom: live.id } : {}) });
    // Moving along the slider keeps the camera where the Player panned it, when that spot still exists.
    if (keepFocus && keepFocus.x < state.layout.w && keepFocus.y < state.layout.h) state.focus = keepFocus;
    this.replay = { repo: n.repo, sha: n.sha, state };
    ui().set({ history: { ...h, view: { sha: n.sha, date: n.date, message: n.message, ...(n.snapshotSha ? { snapshotSha: n.snapshotSha } : {}), hasEnemies: !!n.enemies } } });
    this.renderer?.invalidate();
    this.updateHud(true);
  }

  /** A frame while remembering: the character stays put; the movement keys look around instead. */
  private tickReplay(dt: number): void {
    const r = this.replay!.state;
    r.time = this.state.time;
    r.hour = this.state.hour;
    const f = r.focus ?? (r.focus = { x: r.layout.spawn.x, y: r.layout.spawn.y });
    const dir = screenInputToWorld(this.input.left, this.input.right, this.input.up, this.input.down);
    f.x = Math.max(0, Math.min(r.layout.w, f.x + dir.x * MOVE.speed * 1.5 * dt));
    f.y = Math.max(0, Math.min(r.layout.h, f.y + dir.y * MOVE.speed * 1.5 * dt));
    this.animateHaunt(dt, r);
    audio.frame(r);
    if (this.state.time - this.hudAt > 0.25) this.updateHud(false);
    r.fx = [];
  }

  /* ================= Used by the UI ================= */

  get self(): CharacterEntity | undefined {
    return this.state.entities.get(this.state.selfId) as CharacterEntity | undefined;
  }

  get areaId(): string {
    return this.state.layout.id;
  }

  entity(id: string): Entity | undefined {
    return this.state.entities.get(id);
  }

  /** Run the current interaction (the E key). */
  interact(): void {
    if (this.replay) return;
    this.interaction?.run();
  }

  walkTo(x: number, y: number): void {
    if (this.replay) return;
    if (this.selfSrc?.seat) {
      this.act({ type: "stand" });
      return;
    }
    this.me.path = findPath(this.grid, this.me.x, this.me.y, x, y);
  }

  emote(kind: EmoteKind): void {
    this.act({ type: "emote", kind });
  }

  sendChat(body: string): void {
    const text = body.trim().slice(0, CONFIG.chatMaxLen);
    if (text) this.act({ type: "chat", body: text });
  }

  clickWorld(cx: number, cy: number): void {
    const r = this.renderer;
    if (!r || !this.ready || this.replay) return;
    const hit = r.pick(cx, cy, this.state);
    if (hit) {
      const e = this.entity(hit)!;
      if (e.kind === "npc" || e.kind === "player") {
        if (e.kind === "player" || e.guild !== "resident") ui().set({ panel: { kind: "card", personId: e.id } });
        else this.walkTo(e.x, e.y + 1);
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

function blankState(): WorldState {
  return { layout: EMPTY_LAYOUT, entities: new Map(), selfId: "", time: 0, fx: [], haunt: new Map(), vaultOpen: false, visitor: false, epoch: 0, hour: localHour() };
}

/** Visitors walk the Hall with the velvet rope solid. */
function visitorGrid(layout: AreaLayout): WalkGrid {
  if (layout.kind !== "hall") return layout;
  const solid = [...layout.solid];
  for (const p of layout.props) if (p.kind === "rope") solid[Math.floor(p.j) * layout.w + Math.floor(p.i)] = 1;
  return { w: layout.w, h: layout.h, solid };
}

function localHour(): number {
  const now = new Date();
  return now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
}

export const game = new Game();
