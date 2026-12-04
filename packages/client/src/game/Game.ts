import {
  applyDelta,
  clearLine,
  CONFIG,
  drawnCreatures,
  findPath,
  easeVelocity,
  faceVelocity,
  mirrorFromSnapshot,
  moveCircle,
  MOVE,
  normalizeHour,
  planWalk,
  roomWalkTarget,
  screenInputToWorld,
  type AreaCreatures,
  type AreaDelta,
  type AreaLayout,
  type AreaSnapshot,
  type CharacterEntity,
  type ClientAction,
  type EmoteKind,
  type Entity,
  type FxEvent,
  type HauntEntity,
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
import { portalHaunts, type WorldState } from "../world/model.ts";
import type { IsoRenderer } from "../world/renderer.ts";
import { addCard, removeCard } from "../ui/joinCards.ts";
import { Input } from "./input.ts";
import { describePrompt, type Interaction } from "./interact.ts";
import { creatureLink, openInNewTab } from "./links.ts";
import { followStep, startFollow, type FollowState } from "./followFamiliar.ts";
import { newWander, stepWander, WANDER_KINDS, WANDER_STYLES, type Wander, type WanderStyle } from "../world/wander.ts";
import { buildReplayState, type ReplayView } from "./replay.ts";
import { checkLiveOffers, resetStreams, streamNotified } from "./stream.ts";
import { nearPath, pointAhead, wispTarget } from "./wisp.ts";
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

const NO_AREA_CREATURES: AreaCreatures = { horsemen: [], mummies: [], banshee: false };
const SELF_HELD_POSES = new Set(["sit", "cast", "cheer", "wave"]);

/** Mouse walking (click, hold to steer, walk up to something before opening it). */
const WALK = {
  /** How close (tiles) you must be to someone or something before its card or panel opens. */
  reach: 1.8,
  /** Holding the button this long (seconds) turns a click into steering toward the cursor. */
  holdDelay: 0.25,
  /** While steering, how often (seconds) the route is re-aimed at the cursor. */
  retarget: 0.12,
  /** Within this distance (tiles) of the end, the walk slows to a stop. */
  ease: 0.5,
  /** A walk that makes no progress for this long (seconds) gives up. */
  stuck: 0.7,
  /** A new facing must hold this long (seconds) before the sprite turns (no flicker). */
  face: 0.12,
  /** How long (seconds) the marker takes to fade once the walk ends. */
  fade: 0.35,
} as const;

interface MouseWalk {
  /** The button is held: the pointer, where it pointed in the world, when the route was last aimed. */
  hold: { cx: number; cy: number; x: number; y: number; since: number; aimedAt: number; /** Dragging your character: the world spot under the pointer when it last moved. */ drag?: { x: number; y: number } } | null;
  /** Someone or something clicked from afar: its card or panel opens on arrival. */
  pending: { id: string; kind: "card" | "inspect"; tx: number; ty: number } | null;
  /** Progress toward the current waypoint, to notice a walk that is stuck. */
  best: { d: number; at: number };
  /** A facing waiting to settle before the sprite turns. */
  face: { view: "front" | "back"; flip: boolean; since: number } | null;
}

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
  private layoutKey = "";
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
  private walk: MouseWalk = { hold: null, pending: null, best: { d: Infinity, at: 0 }, face: null };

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
    ui().set({ chat: [], toasts: [], claimed: [], cards: [], permission: null, encounter: null, panel: null, history: null, replaying: false });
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
          no_access: "You aren't a member of that Realm any more.",
          no_realm: "That Realm isn't available.",
          unauthorized: "Your sign-in expired. Sign in again.",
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

  /** Following your Familiar to where it was summoned; null when not. */
  private followFam: FollowState | null = null;

  /** Summon your Familiar (F, the HUD, a Ghost or Lich card), and walk along behind it. */
  summonFamiliar(ghostId?: string): void {
    this.act(ghostId ? { type: "summon", ghostId } : { type: "summon" });
    this.followFam = this.replay ? null : startFollow(this.state.time);
  }

  /** Each frame while following: walk after Kiro until it is at work and you stand beside it. */
  private updateFollow(): void {
    const f = this.followFam;
    if (!f) return;
    const selfId = this.state.selfId;
    let fam: Entity | undefined;
    for (const e of this.state.entities.values()) if (e.kind === "familiar" && e.owner === selfId) fam = e;
    const wasWalking = f.walked;
    const step = followStep(f, this.state.time, this.me, fam?.kind === "familiar" ? fam : null);
    if (!wasWalking && f.walked) ui().toast("Following Kiro. Move or click to stop.", "familiar");
    if (step.kind === "end") this.followFam = null;
    else if (step.kind === "walk") this.walkTo(step.x, step.y, false, this.state.layout.w * this.state.layout.h);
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
    // The same Area with another layout (a push, a repository opened to the Player): draw it again.
    if (this.layoutKey !== s.layoutKey) this.renderer?.invalidate();
    this.layoutKey = s.layoutKey;
    const firstArea = !this.ready || this.state.layout.id !== s.areaId;
    this.offset = this.state.time - s.serverTime;
    this.mirror = mirrorFromSnapshot(s);
    for (const e of this.mirror.entities.values()) this.convertTimes(e);
    this.display.clear();
    this.grid = s.visitor ? visitorGrid(layout) : layout;
    const self = this.mirror.entities.get(s.self.id) as CharacterEntity | undefined;
    this.me = { x: self?.x ?? layout.spawn.x, y: self?.y ?? layout.spawn.y, vx: 0, vy: 0, view: "front", flip: false, moving: false };
    this.walk = { hold: null, pending: null, best: { d: Infinity, at: 0 }, face: null };
    this.history.clear();
    this.wispPath = null;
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
      keepers: s.keepers ?? {},
      portals: s.portals ?? {},
    };
    this.setCreatures(s.creatures ?? NO_AREA_CREATURES);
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
      case "call":
        // Both said yes: voice opens if it wasn't on, and only the two of them hear each other.
        s.set({ call: n.with ? { withId: n.with.id, name: n.with.name, since: n.since ?? Date.now() } : null });
        if (n.with && !voice.joined) void voice.join();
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
        s.set({ panel: n.panel === "map" ? { kind: "map", tab: "realm" } : { kind: n.panel } });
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
      case "card":
        s.set({ cards: n.card ? addCard(s.cards, n.card) : removeCard(s.cards, n.id) });
        break;
      case "alliance":
        s.set({ alliance: n.proposal });
        break;
      case "hunt":
        s.set({ hunt: n.hunt ? { ...n.hunt, endsAtLocal: n.hunt.endsAt + this.offset } : null });
        break;
      case "portals":
        this.state.portals = n.portals;
        break;
      case "creatures":
        this.setCreatures(n.creatures);
        break;
      case "company":
        s.set({ companyTick: s.companyTick + 1 });
        break;
      case "invite":
        s.set({ invite: { code: n.code, guildName: n.guildName, login: n.login } });
        break;
      case "keepers":
        this.state.keepers = n.keepers;
        this.renderer?.invalidate();
        s.set({ keeperTick: s.keeperTick + 1 });
        break;
      case "keeper:list":
        s.set({ keeperList: { repo: n.repo, people: n.people } });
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
    this.updateMouseWalk();
    this.updateSelf(dt);
    this.sendInput();
    this.syncDisplay(dt);
    this.updateWisp(dt);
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
    const keyed = dir.x !== 0 || dir.y !== 0;
    // The keys always win over a mouse walk.
    if (keyed) {
      if (me.path || this.walk.pending) this.cancelWalk();
      this.followFam = null;
    } else if (me.path && me.path.length > 0) dir = this.steer(me.path);
    me.vx = easeVelocity(me.vx, dir.x * MOVE.speed, dt);
    me.vy = easeVelocity(me.vy, dir.y * MOVE.speed, dt);
    const r = moveCircle(this.grid, me.x, me.y, me.vx * dt, me.vy * dt, CONFIG.radius);
    me.x = r.x;
    me.y = r.y;
    this.face(keyed);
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
    const style = this.wanderStyle();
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
      // A wandering creature is smoothed from its real position; the wander is added after.
      const wander = this.wanderOf(id, v, style);
      if (wander) {
        v.x -= wander.ox;
        v.y -= wander.oy;
      }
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
      if (wander && style) {
        stepWander(wander, dt, v, this.grid, style, Math.random, WANDER_KINDS.get(v.kind) ?? 1);
        v.x += wander.ox;
        v.y += wander.oy;
        if (wander.to) (v as { flip: boolean }).flip = wander.flip;
      }
      out.set(id, v);
    }
    this.syncCreatures(out, dt, style);
    for (const id of this.wanders.keys()) if (!out.has(id)) this.wanders.delete(id);
    // Deleting the current key while iterating a Map is safe.
    for (const id of this.display.keys()) if (!m.entities.has(id)) this.display.delete(id);
  }

  /** Creatures wandering around where the host put them (drawing only). */
  private wanders = new Map<string, Wander>();

  /** How creatures wander on this device: not at all on Spookiness Low, or while replaying. */
  private wanderStyle(): WanderStyle | null {
    const s = ui().settings.spookiness;
    return s === "low" || this.replay ? null : WANDER_STYLES[s];
  }

  /** This entity's wander, when it is a creature that wanders and nobody has claimed it. */
  private wanderOf(id: string, e: Entity, style: WanderStyle | null): Wander | null {
    if (!style || !WANDER_KINDS.has(e.kind) || ("claimant" in e && e.claimant)) {
      this.wanders.delete(id);
      return null;
    }
    let w = this.wanders.get(id);
    if (!w) this.wanders.set(id, (w = newWander(Math.random, style)));
    return w;
  }

  private creatures: AreaCreatures = NO_AREA_CREATURES;
  private placed: { of: AreaCreatures; layout: AreaLayout; list: HauntEntity[] } | null = null;

  private setCreatures(c: AreaCreatures): void {
    this.creatures = c;
    // A Banshee's wail: tense music and green fog (Requirement 43.3).
    this.state.redMain = c.banshee;
    // A Hall's Portals say which Crypts have creatures: their signposts are drawn again.
    const inside = portalHaunts(c);
    if (JSON.stringify(inside) !== JSON.stringify(this.state.portalHaunts ?? {})) {
      this.state.portalHaunts = inside;
      this.renderer?.invalidate();
    }
    if (ui().redMain !== c.banshee) ui().set({ redMain: c.banshee });
  }

  /** The Halloween creatures (Requirement 43): placed here, from facts the host sent for this viewer alone. */
  private syncCreatures(out: Map<string, Entity>, dt: number, style: WanderStyle | null): void {
    const c = this.creatures;
    if (c.horsemen.length + c.mummies.length === 0 && !c.banshee) return;
    const layout = this.state.layout;
    // A rider moves every frame; what stands in a Crypt is placed once, and wanders around that spot.
    if (this.placed?.of !== c || this.placed.layout !== layout) this.placed = { of: c, layout, list: drawnCreatures(layout, c, this.state.time).map((p) => ({ ...p, id: `haunt:${p.id}` })) };
    for (const e of this.placed.list) {
      const w = this.wanderOf(e.id, e, style);
      if (!w || !style) {
        out.set(e.id, e);
        continue;
      }
      stepWander(w, dt, e, this.grid, style, Math.random, WANDER_KINDS.get(e.kind) ?? 1);
      out.set(e.id, { ...e, x: e.x + w.ox, y: e.y + w.oy, flip: w.to ? w.flip : e.flip });
    }
  }

  /** The person whose Join_Card this Player accepted, until they stand beside them. */
  private friend: string | null = null;
  private wispPath: { key: string; at: number; path: { x: number; y: number }[] } | null = null;

  /** A Join_Card was accepted: the Will_o_Wisp leads to whoever sent it, in the Area they are in. */
  guideTo(personId: string): void {
    this.friend = personId;
  }

  /** The Will_o_Wisp (Requirement 44.1): a path once a second, a light that floats ahead along it. */
  private updateWisp(dt: number): void {
    const st = this.state;
    const me = this.me;
    const target = wispTarget(st.entities, me, ui().claimed, this.friend);
    if (this.friend && target?.id !== this.friend && st.entities.has(this.friend)) this.friend = null;
    if (!target) {
      st.wisp = undefined;
      this.wispPath = null;
      return;
    }
    // Searched again (at most once a second) only when the target moved or the Player left the path: a search can be long.
    const key = `${target.id}@${Math.floor(target.x)},${Math.floor(target.y)}`;
    const w = this.wispPath;
    if (!w || (st.time - w.at > 1 && (w.key !== key || !nearPath(me, w.path)))) this.wispPath = { key, at: st.time, path: findPath(this.grid, me.x, me.y, target.x, target.y) };
    if (!this.wispPath) return;
    const to = pointAhead(me, this.wispPath.path, CONFIG.wispLeadTiles);
    if (!to) {
      st.wisp = undefined;
      return;
    }
    const k = st.wisp ? 1 - Math.exp(-dt * 4) : 1;
    const from = st.wisp ?? to;
    st.wisp = { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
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

  /**
   * Walk to (x, y) along a straightened route, or as near as the floor allows. `marker`
   * shows where the walk ends (mouse walks; the demo guide's walks show none). `maxNodes`
   * lets a walk across a whole Crypt search further than a click on screen needs.
   */
  walkTo(x: number, y: number, marker = false, maxNodes?: number): void {
    if (this.replay) return;
    if (this.selfSrc?.seat) {
      this.act({ type: "stand" });
      return;
    }
    const plan = planWalk(this.grid, this.me.x, this.me.y, x, y, CONFIG.radius, maxNodes);
    this.me.path = plan.path.length > 0 ? plan.path : undefined;
    this.walk.best = { d: Infinity, at: this.state.time };
    if (!marker) return;
    // While steering, the marker slides along with the route instead of popping again.
    const m = this.state.walkMarker;
    const at = this.walk.hold && m && m.doneAt === undefined ? m.at : this.state.time;
    this.state.walkMarker = { x: plan.end.x, y: plan.end.y, exact: plan.exact, at };
  }

  /** Walk to a Room of this Crypt, picked on the Room_Map (Requirement 38.3). */
  walkToRoom(roomId: string): void {
    const layout = this.state.layout;
    const room = layout.rooms.find((r) => r.id === roomId);
    const to = room && roomWalkTarget(this.grid, room);
    if (to) this.walkTo(to.x, to.y, true, layout.w * layout.h);
  }

  /** Stop a mouse walk: the route, the steering, and anything waiting to open on arrival. */
  private cancelWalk(): void {
    this.followFam = null;
    this.me.path = undefined;
    const p = this.walk.pending;
    if (p?.kind === "inspect" && this.state.highlight === p.id) this.state.highlight = undefined;
    this.walk.pending = null;
    this.walk.hold = null;
    this.endMarker();
  }

  private endMarker(): void {
    const m = this.state.walkMarker;
    if (m && m.doneAt === undefined) m.doneAt = this.state.time;
  }

  /**
   * The direction to walk along `path` this frame. Waypoints are dropped as soon as the next
   * one is in clear sight (so corners are taken in a smooth curve), and the walk slows as it
   * reaches the end instead of stopping dead. A walk that stops making progress gives up.
   */
  private steer(path: { x: number; y: number }[]): { x: number; y: number } {
    const me = this.me;
    const t = this.state.time;
    while (path.length > 1 && clearLine(this.grid, me.x, me.y, path[1]!.x, path[1]!.y, CONFIG.radius)) {
      path.shift();
      this.walk.best = { d: Infinity, at: t };
    }
    const wp = path[0]!;
    const dx = wp.x - me.x;
    const dy = wp.y - me.y;
    const d = Math.hypot(dx, dy);
    const last = path.length === 1;
    if (d < (last ? 0.06 : 0.2)) {
      path.shift();
      this.walk.best = { d: Infinity, at: t };
      if (path.length === 0) {
        me.path = undefined;
        this.endMarker();
      }
      return { x: 0, y: 0 };
    }
    if (d < this.walk.best.d - 0.05) this.walk.best = { d, at: t };
    else if (t - this.walk.best.at > WALK.stuck) {
      // Pushing against something the route didn't expect (a seated crowd, a moved prop).
      me.path = undefined;
      this.endMarker();
      return { x: 0, y: 0 };
    }
    const k = last ? Math.max(0.25, Math.min(1, d / WALK.ease)) : 1;
    return { x: (dx / d) * k, y: (dy / d) * k };
  }

  /**
   * Turn the sprite to face where it is going. Keys turn it at once; on a mouse walk a new
   * facing must hold for a moment first, so a curve through a corner never flickers. A
   * walk starting from a standstill turns at once too.
   */
  private face(keyed: boolean): void {
    const me = this.me;
    if (keyed || !me.moving) {
      faceVelocity(me, me.vx, me.vy);
      this.walk.face = null;
      return;
    }
    const next = { view: me.view, flip: me.flip };
    faceVelocity(next, me.vx, me.vy);
    if (next.view === me.view && next.flip === me.flip) {
      this.walk.face = null;
      return;
    }
    const f = this.walk.face;
    const t = this.state.time;
    if (!f || f.view !== next.view || f.flip !== next.flip) this.walk.face = { ...next, since: t };
    else if (t - f.since >= WALK.face) {
      me.view = next.view;
      me.flip = next.flip;
      this.walk.face = null;
    }
  }

  /**
   * Each frame, before moving: re-aim a held button at the cursor, open what was clicked
   * once close enough to it, and let a finished walk's marker fade.
   */
  private updateMouseWalk(): void {
    this.updateFollow();
    const w = this.walk;
    const t = this.state.time;
    const r = this.renderer;
    const keyed = this.input.left || this.input.right || this.input.up || this.input.down;
    if (w.hold && r && !keyed && t - w.hold.since >= WALK.holdDelay && t - w.hold.aimedAt >= WALK.retarget) {
      w.hold.aimedAt = t;
      // A dragged character goes where the pointer pointed; the camera following it mustn't move that spot.
      const p = w.hold.drag ?? r.screenToWorld(w.hold.cx, w.hold.cy);
      const far = Math.hypot(p.x - this.me.x, p.y - this.me.y) > 0.3;
      if (far && (Math.hypot(p.x - w.hold.x, p.y - w.hold.y) > 0.2 || !this.me.path)) {
        w.hold.x = p.x;
        w.hold.y = p.y;
        this.walkTo(p.x, p.y, true);
      }
    }
    if (w.pending) {
      const e = this.entity(w.pending.id);
      if (!e) w.pending = null;
      else if (Math.hypot(e.x - this.me.x, e.y - this.me.y) <= WALK.reach) {
        this.me.path = undefined;
        this.endMarker();
        this.open(w.pending.id, w.pending.kind);
      } else if (!this.me.path) {
        // As close as the floor allows (behind a rope, across a table): open it anyway.
        this.open(w.pending.id, w.pending.kind);
      } else if (Math.hypot(e.x - w.pending.tx, e.y - w.pending.ty) > 1) {
        // Someone walking away: follow them.
        w.pending.tx = e.x;
        w.pending.ty = e.y;
        this.walkTo(e.x, e.y, true);
      }
    }
    const m = this.state.walkMarker;
    if (m) {
      if (m.doneAt === undefined && !this.me.path && !w.hold) m.doneAt = t;
      if (m.doneAt !== undefined && t - m.doneAt > WALK.fade) this.state.walkMarker = undefined;
    }
  }

  /** Where a tour target is on screen (viewport pixels), if it is in this Area (Requirement 62). */
  tourAnchor(what: "self" | "board" | "ghost" | "lich" | "familiar"): { x: number; y: number; w: number; h: number } | null {
    const r = this.renderer;
    if (!r) return null;
    const c = r.app.canvas.getBoundingClientRect();
    if (what === "board") {
      const b = r.nearestBoardRect();
      return b && { x: b.x + c.left, y: b.y + c.top, w: b.w, h: b.h };
    }
    const me = this.state.entities.get(this.state.selfId);
    // The one nearest the player: the moment just played happened next to them.
    const e =
      what === "self"
        ? me
        : [...this.state.entities.values()].filter((x) => x.kind === what).sort((a, b) => (me ? Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y) : 0))[0];
    if (!e) return null;
    const z = r.zoom;
    const p = r.worldToScreen(e.x, e.y, 14);
    const rect = { x: c.left + p.x - 13 * z, y: c.top + p.y - 20 * z, w: 26 * z, h: 34 * z };
    // Off screen, there is nothing to point at.
    return rect.x + rect.w < c.left || rect.y + rect.h < c.top || rect.x > c.right || rect.y > c.bottom ? null : rect;
  }

  /** Creatures open GitHub only for signed-in Players: the Demo Realm's repositories aren't real. */
  private githubLinks(): boolean {
    return useUi.getState().entry?.kind === "player";
  }

  /** Whether a canvas point is on a creature that opens something on GitHub (the hover cursor). */
  linkAt(cx: number, cy: number): boolean {
    const r = this.renderer;
    if (!r || !this.ready || this.replay || !this.githubLinks()) return false;
    const hit = r.pick(cx, cy, this.state);
    const e = hit ? this.entity(hit) : undefined;
    return !!e && !!creatureLink(e);
  }

  /** Whether a canvas point is on (or right around) your own character: a press there drags it (Requirement 61.5). */
  onSelf(cx: number, cy: number): boolean {
    const r = this.renderer;
    const me = this.state.entities.get(this.state.selfId);
    if (!r || !me || !this.ready || this.replay) return false;
    const z = r.zoom;
    const p = r.worldToScreen(me.x, me.y, 14);
    return Math.abs(cx - p.x) <= 16 * z && cy >= p.y - 24 * z && cy <= p.y + 16 * z;
  }

  /** Start dragging your character: it walks toward the pointer until the button comes up. */
  grabSelf(cx: number, cy: number): void {
    const r = this.renderer;
    if (!r || !this.ready || this.replay) return;
    this.followFam = null;
    this.walk.pending = null;
    const w = r.screenToWorld(cx, cy);
    const t = this.state.time;
    this.walk.hold = { cx, cy, x: w.x, y: w.y, since: t, aimedAt: t, drag: w };
    r.selfGrabbed = true;
  }

  /** The mouse button moved while held (canvas pixels). */
  holdMove(cx: number, cy: number): void {
    if (!this.walk.hold) return;
    this.walk.hold.cx = cx;
    this.walk.hold.cy = cy;
    if (this.walk.hold.drag && this.renderer) this.walk.hold.drag = this.renderer.screenToWorld(cx, cy);
  }

  /** The mouse button came up: the walk in progress finishes; steering stops. */
  release(): void {
    this.walk.hold = null;
    if (this.renderer) this.renderer.selfGrabbed = false;
  }

  /** Walk up to someone or something, then open its card or panel; at once if already close. */
  private approach(id: string, kind: "card" | "inspect"): void {
    const e = this.entity(id);
    if (!e) return;
    if (Math.hypot(e.x - this.me.x, e.y - this.me.y) <= WALK.reach) return this.open(id, kind);
    if (kind === "inspect") this.state.highlight = id;
    this.walkTo(e.x, e.y, true);
    this.walk.pending = { id, kind, tx: e.x, ty: e.y };
  }

  private open(id: string, kind: "card" | "inspect"): void {
    this.walk.pending = null;
    if (kind === "card") ui().set({ panel: { kind: "card", personId: id } });
    else {
      ui().set({ panel: { kind: "inspect", id } });
      this.state.highlight = id;
    }
  }

  emote(kind: EmoteKind): void {
    this.act({ type: "emote", kind });
  }

  sendChat(body: string): void {
    const text = body.trim().slice(0, CONFIG.chatMaxLen);
    if (text) this.act({ type: "chat", body: text });
  }

  /**
   * A click on the world (canvas pixels): people and things are walked up to, then their card
   * or panel opens; the floor is walked to. A press that drags looks around instead (Requirement 61).
   */
  clickWorld(cx: number, cy: number): void {
    const r = this.renderer;
    if (!r || !this.ready || this.replay) return;
    this.followFam = null;
    const was = this.walk.pending;
    if (was?.kind === "inspect" && this.state.highlight === was.id) this.state.highlight = undefined;
    this.walk.pending = null;
    this.walk.hold = null;
    // A door's name board: straight through that door (Requirement 59.4).
    const door = r.pickBoard(cx, cy);
    if (door) {
      this.act({ type: "door", zoneId: door });
      return;
    }
    const hit = r.pick(cx, cy, this.state);
    if (hit) {
      const e = this.entity(hit)!;
      // Signed in, a creature standing for an issue or pull request opens it on GitHub, in a new tab.
      if (this.githubLinks()) {
        const link = creatureLink(e);
        if (link?.kind === "url") {
          openInNewTab(link.url);
          return;
        }
        if (link?.kind === "list" && (e.kind === "horseman" || e.kind === "mummy")) {
          useUi.getState().set({ panel: { kind: "creature", creature: e.kind, pulls: e.pulls } });
          return;
        }
      }
      if (e.kind === "npc" || e.kind === "player") {
        if (e.kind === "player" || e.guild !== "resident") this.approach(e.id, "card");
        else this.walkTo(e.x, e.y + 1, true);
        return;
      }
      if (e.kind !== "familiar" && e.kind !== "chest") {
        this.approach(hit, "inspect");
        return;
      }
    }
    const w = r.screenToWorld(cx, cy);
    this.walkTo(w.x, w.y, true);
    const t = this.state.time;
    this.walk.hold = { cx, cy, x: w.x, y: w.y, since: t, aimedAt: t };
  }
}

function blankState(): WorldState {
  return { layout: EMPTY_LAYOUT, entities: new Map(), selfId: "", time: 0, fx: [], haunt: new Map(), vaultOpen: false, visitor: false, keepers: {}, portals: {}, epoch: 0, hour: localHour() };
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
