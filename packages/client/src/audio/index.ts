import { daylightAt, levelOf, lightIsBurning, type AreaLayout, type FamiliarAction, type Notify } from "@reporealm/shared";
import { useUi } from "../store/ui.ts";
import type { WorldState } from "../world/model.ts";
import { startDirector } from "./director.ts";
import { hearthGain } from "./mix.ts";
import type { Music } from "./music.ts";
import type { Sfx } from "./sfx.ts";
import { MUSIC_MANIFEST, parseManifest, type TrackName } from "./tracks.ts";

type HowlerLib = typeof import("howler");

/** Familiar actions that make a sound, and the pitch of their blip. */
const FAMILIAR_PITCH: Partial<Record<FamiliarAction, number>> = { study: 1, plan: 1.12, ask: 1.25, cast: 1.35, channel: 1.5, attack: 0.8, success: 1.6, fizzle: 0.6 };

interface Hearth {
  id: string;
  x: number;
  y: number;
}

/** Same rule as `hasDaylight` in world/lights.ts (kept here so the title screen doesn't load the renderer). */
const daylit = (l: AreaLayout) => l.kind === "forest" || l.backWalls.some((w) => w.decor.some((d) => d.kind === "window"));

async function fetchManifest(): Promise<TrackName[]> {
  try {
    const r = await fetch(MUSIC_MANIFEST, { cache: "no-cache" });
    return r.ok ? parseManifest(await r.json()) : [];
  } catch {
    return [];
  }
}

/**
 * The Client's audio. Nothing is created until the Player's first pointer or key press; after
 * that the director plays music from store state and Game.ts reports Notify events and frames.
 */
class GameAudio {
  private installed = false;
  private started = false;
  private lib: HowlerLib | null = null;
  private libLoading: Promise<HowlerLib | null> | null = null;
  private music: Music | null = null;
  private sfx: Sfx | null = null;
  private areaId = "";
  private ghosts = new Set<string>();
  private familiars = new Map<string, FamiliarAction>();
  private spareGhosts = new Set<string>();
  private spareFamiliars = new Map<string, FamiliarAction>();
  private hearths: Hearth[] = [];
  private daylit = false;
  private hearthAt = -1;

  install(): void {
    if (this.installed || typeof window === "undefined") return;
    this.installed = true;
    // M toggles mute on every screen (WorldView's shortcuts don't use M).
    window.addEventListener("keydown", (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() !== "m" || isTyping(e.target)) return;
      toggleMute();
    });
    if (import.meta.env.DEV) {
      Object.assign(window, { __audio: { started: () => this.started, music: () => this.music?.debug() ?? null } });
    }
    // Loading the library creates no AudioContext; that waits for the first interaction.
    this.libLoading = import("howler").then(
      (m) => (this.lib = m),
      () => null,
    );
    const go = () => {
      window.removeEventListener("pointerdown", go, true);
      window.removeEventListener("keydown", go, true);
      void this.start();
    };
    window.addEventListener("pointerdown", go, true);
    window.addEventListener("keydown", go, true);
  }

  private async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    // Create the context inside the gesture when the library is already here.
    if (this.lib) this.unlock(this.lib);
    const lib = this.lib ?? (await this.libLoading);
    if (!lib) return;
    this.unlock(lib);
    const [{ Sfx }, { Music }] = await Promise.all([import("./sfx.ts"), import("./music.ts")]);
    const ctx = lib.Howler.usingWebAudio ? lib.Howler.ctx : null;
    if (ctx) {
      const sfx = new Sfx(ctx);
      this.sfx = sfx;
      let vol = -1;
      let muted: boolean | undefined;
      const apply = (u: ReturnType<typeof useUi.getState>) => {
        if (u.settings.effectsVolume !== vol || u.settings.muted !== muted) {
          vol = u.settings.effectsVolume;
          muted = u.settings.muted;
          sfx.setVolume(vol, muted);
        }
        if (u.screen !== "world") sfx.setHearth(0);
      };
      apply(useUi.getState());
      useUi.subscribe(apply);
    }
    this.music = new Music(lib, await fetchManifest());
    startDirector(this.music);
  }

  private unlock(lib: HowlerLib): void {
    const H = lib.Howler;
    H.autoSuspend = false;
    if (!H.ctx) H.volume(1);
    const ctx = H.usingWebAudio ? H.ctx : null;
    if (ctx && ctx.state === "suspended") ctx.resume().catch(() => undefined);
  }

  /** Sounds for host notifications. Call before the store is updated (level-ups compare XP). */
  onNotify(n: Notify): void {
    const sfx = this.sfx;
    const music = this.music;
    const u = useUi.getState();
    switch (n.kind) {
      case "fx": {
        const { kind, text = "" } = n.fx;
        if (kind === "banish") {
          sfx?.play("banish");
          if (text.startsWith("Banished")) music?.stinger("stinger-banish");
        } else if (kind === "hit") sfx?.play(text.includes("HP") ? "spike" : "lich-hit");
        else if (kind === "vault") music?.stinger("stinger-lich-defeated", "stinger-vault-open");
        else if (kind === "sparkle" && text === "Signal Flare!") sfx?.play("flare");
        break;
      }
      case "self":
        if (n.xp !== undefined && levelOf(n.xp).level > levelOf(u.xp).level) music?.stinger("stinger-level-up");
        break;
      case "permission":
        if (n.request) sfx?.play("permission");
        break;
      case "chat":
        if (n.tone !== "system" && n.from !== u.selfName) sfx?.play("chat");
        break;
      case "encounter":
        if (n.encounter) sfx?.play("encounter");
        break;
      case "card":
        if (n.card) sfx?.play(n.card.kind === "flare" ? "flare" : "encounter");
        break;
      default:
        break;
    }
  }

  /** Per-frame sounds from the world: Ghosts rising, Familiar actions, the hearth crackle. */
  frame(state: WorldState): void {
    const sfx = this.sfx;
    if (!sfx) return;
    const L = state.layout;
    const fresh = L.id !== this.areaId;
    if (fresh) {
      this.areaId = L.id;
      this.daylit = daylit(L);
      this.hearths = L.props.filter((p) => p.kind === "fireplace" || p.kind === "campfire").map((p) => ({ id: p.id, x: p.i + (p.w ?? 1) / 2, y: p.j + (p.d ?? 1) / 2 }));
      this.hearthAt = -1;
    }
    const me = state.entities.get(state.selfId);
    let rise: number | null = null;
    // Two sets and two maps, swapped each frame, so nothing new is made per frame.
    const ghosts = this.spareGhosts;
    const familiars = this.spareFamiliars;
    ghosts.clear();
    familiars.clear();
    for (const e of state.entities.values()) {
      if (e.kind === "ghost") {
        ghosts.add(e.id);
        if (!fresh && !this.ghosts.has(e.id)) rise = Math.min(rise ?? Infinity, me ? Math.hypot(e.x - me.x, e.y - me.y) : 0);
      } else if (e.kind === "familiar") {
        const prev = this.familiars.get(e.id);
        if (!fresh && prev !== undefined && prev !== e.action) {
          const pitch = FAMILIAR_PITCH[e.action];
          if (pitch !== undefined) sfx.play("familiar", { pitch });
        }
        familiars.set(e.id, e.action);
      }
    }
    this.spareGhosts = this.ghosts;
    this.spareFamiliars = this.familiars;
    this.ghosts = ghosts;
    this.familiars = familiars;
    if (rise !== null) sfx.play("ghost-rise", { gain: Math.max(0.35, 1 - rise / 14) });

    if (state.time - this.hearthAt < 0.1) return;
    this.hearthAt = state.time;
    let near = Infinity;
    if (me && this.hearths.length) {
      const sun = this.daylit ? daylightAt(state.hour).sun : 0;
      for (const h of this.hearths) if (!this.daylit || lightIsBurning(sun, h.id)) near = Math.min(near, Math.hypot(h.x - me.x, h.y - me.y));
    }
    sfx.setHearth(hearthGain(near));
  }
}

export const audio = new GameAudio();

/** Text fields keep the M key (same rule as `isTyping` in game/input.ts). */
function isTyping(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  return t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable;
}

/**
 * Flip the mute switch: the HUD and title screen buttons, the M key, and Settings all use
 * `settings.muted`, which silences music and effects at once and is kept in `rr.audio`.
 */
export function toggleMute(): void {
  const u = useUi.getState();
  u.setSettings({ muted: !u.settings.muted });
}
