import type { Howl } from "howler";
import { approach, channelGain, CROSSFADE_S, duckTarget, loopGain, stepDuck, stingerSeconds } from "./mix.ts";
import { STINGERS, trackUrl, type LoopTrack, type Stinger, type TrackName } from "./tracks.ts";

type HowlerLib = typeof import("howler");

interface Loop {
  howl: Howl;
  /** Crossfade level, 0..1. */
  fade: number;
  target: number;
  loaded: boolean;
  playing: boolean;
  applied: number;
}

const TICK_MS = 40;
const STINGER_TAIL_S = 0.25;
/** A stinger that loads later than this after its event is skipped. */
const STINGER_LATE_S = 1.5;
/** Stingers are fetched this long after the first loop starts (or on first use). */
const STINGER_WARM_MS = 4000;

/** What the Music is doing, for the dev-only `window.__audio` handle. */
export interface MusicDebug {
  track: LoopTrack | null;
  playing: { name: LoopTrack; fade: number; volume: number; html5: boolean; loop: boolean }[];
  muted: boolean;
  stingers: Stinger[];
}

/** howler's sounds, for the native `loop` flag on their HTML5 audio elements. */
type Html5Sounds = { _sounds?: { _node?: unknown }[] };

/**
 * Music: one looping track at a time with 1.5 s crossfades, and stingers that duck the loop
 * by 60 % for their length (4 s at most). Only files listed in the manifest are requested;
 * a file that fails to load is marked unavailable and stays silent.
 *
 * Loops stream through HTML5 audio (they start before the whole file arrives) and only the
 * current one is loaded. They loop with the element's own `loop` flag, which restarts without
 * howler's timer-and-seek gap. Stingers are short Web Audio buffers fetched lazily.
 */
export class Music {
  private loops = new Map<LoopTrack, Loop>();
  private stingers = new Map<Stinger, Howl>();
  private waiting = new Map<Stinger, { at: number; next?: Stinger }>();
  private available: Set<TrackName>;
  private volume = 0.6;
  private muted = false;
  private duck = 1;
  private duckUntil = 0;
  private last = performance.now() / 1000;
  private timer: number | null = null;
  private track: LoopTrack | null = null;
  private warmTimer: number | null = null;

  constructor(
    private lib: HowlerLib,
    tracks: TrackName[],
  ) {
    this.available = new Set(tracks);
  }

  setVolume(volume: number, muted: boolean): void {
    this.volume = volume;
    this.muted = muted;
    for (const h of this.stingers.values()) {
      h.volume(channelGain(volume, muted));
      h.mute(muted);
    }
    // `mute` also silences HTML5 audio where `volume` is ignored (iOS Safari).
    for (const l of this.loops.values()) l.howl.mute(muted);
    this.apply(true);
  }

  playLoop(name: LoopTrack | null): void {
    this.track = name;
    if (name && this.available.has(name) && !this.loops.has(name)) this.createLoop(name);
    for (const [n, l] of this.loops) l.target = n === name ? 1 : 0;
    this.ensureTimer();
  }

  /** Play a stinger, then `next` after it (the Lich falls, then the Vault opens). */
  stinger(name: Stinger, next?: Stinger): void {
    if (!this.available.has(name)) {
      if (next) this.stinger(next);
      return;
    }
    const h = this.stingers.get(name) ?? this.stingerHowl(name);
    if (h.state() !== "loaded") {
      // Fetched on first use; it plays when it arrives unless that is too late.
      this.waiting.set(name, { at: this.now(), next });
      return;
    }
    this.playStinger(h, next);
  }

  debug(): MusicDebug {
    const playing: MusicDebug["playing"] = [];
    for (const [name, l] of this.loops) {
      if (!l.playing) continue;
      const sounds = (l.howl as unknown as Html5Sounds)._sounds ?? [];
      const node = sounds[0]?._node;
      const html5 = typeof HTMLAudioElement !== "undefined" && node instanceof HTMLAudioElement;
      playing.push({ name, fade: l.fade, volume: l.howl.volume() as number, html5, loop: html5 ? (node as HTMLAudioElement).loop : l.howl.loop() });
    }
    return { track: this.track, playing, muted: this.muted, stingers: [...this.stingers].filter(([, h]) => h.state() === "loaded").map(([n]) => n) };
  }

  private playStinger(h: Howl, next?: Stinger): void {
    const len = stingerSeconds(h.duration());
    const id = h.play();
    h.volume(channelGain(this.volume, this.muted), id);
    this.duckUntil = Math.max(this.duckUntil, this.now() + len);
    window.setTimeout(() => h.fade(h.volume(id) as number, 0, STINGER_TAIL_S * 1000, id), Math.max(0, len - STINGER_TAIL_S) * 1000);
    window.setTimeout(() => h.stop(id), len * 1000);
    if (next) window.setTimeout(() => this.stinger(next), Math.max(0, len - STINGER_TAIL_S) * 1000);
    this.ensureTimer();
  }

  private stingerHowl(name: Stinger): Howl {
    const h = new this.lib.Howl({
      src: [trackUrl(name)],
      format: ["mp3"],
      preload: true,
      volume: channelGain(this.volume, this.muted),
      mute: this.muted,
      onload: () => {
        const w = this.waiting.get(name);
        if (!w) return;
        this.waiting.delete(name);
        if (this.now() - w.at <= STINGER_LATE_S) this.playStinger(h, w.next);
        else if (w.next) this.stinger(w.next);
      },
      onloaderror: () => {
        const w = this.waiting.get(name);
        this.waiting.delete(name);
        this.available.delete(name);
        this.stingers.delete(name);
        h.unload();
        if (w?.next) this.stinger(w.next);
      },
    });
    this.stingers.set(name, h);
    return h;
  }

  /** Fetch the stingers once the first loop is playing, so the first one is on time. */
  private warmStingers(): void {
    if (this.warmTimer !== null) return;
    this.warmTimer = window.setTimeout(() => {
      for (const s of STINGERS) if (this.available.has(s) && !this.stingers.has(s)) this.stingerHowl(s);
    }, STINGER_WARM_MS);
  }

  private createLoop(name: LoopTrack): void {
    const loop: Loop = { howl: null as unknown as Howl, fade: 0, target: 0, loaded: false, playing: false, applied: -1 };
    const native = () => {
      const sounds = (loop.howl as unknown as Html5Sounds)._sounds;
      const nodes = sounds?.map((s) => s._node).filter((n): n is HTMLAudioElement => n instanceof HTMLAudioElement) ?? [];
      if (nodes.length) for (const n of nodes) n.loop = true;
      // Web Audio fallback (no HTML5 element): howler's own loop is gapless there.
      else loop.howl.loop(true);
    };
    loop.howl = new this.lib.Howl({
      src: [trackUrl(name)],
      format: ["mp3"],
      html5: true,
      preload: true,
      volume: 0,
      mute: this.muted,
      onload: () => {
        loop.loaded = true;
        native();
        this.ensureTimer();
        this.warmStingers();
      },
      onplay: native,
      onloaderror: () => this.drop(name),
      onplayerror: () => {
        // Locked until the page is unlocked; howler retries on its unlock event.
        loop.playing = false;
        loop.howl.once("unlock", () => this.ensureTimer());
      },
    });
    this.loops.set(name, loop);
  }

  private drop(name: TrackName): void {
    this.available.delete(name);
    const l = this.loops.get(name as LoopTrack);
    if (l) {
      l.howl.unload();
      this.loops.delete(name as LoopTrack);
    }
  }

  private now(): number {
    return performance.now() / 1000;
  }

  private ensureTimer(): void {
    if (this.timer === null) {
      this.last = this.now();
      this.timer = window.setInterval(() => this.tick(), TICK_MS);
    }
  }

  private tick(): void {
    const now = this.now();
    const dt = Math.min(0.5, now - this.last);
    this.last = now;
    this.duck = stepDuck(this.duck, duckTarget(now, this.duckUntil), dt);
    let busy = this.duck !== 1;
    for (const [name, l] of this.loops) {
      if (!l.loaded) {
        busy = true;
        continue;
      }
      if (l.target > 0 && !l.playing) {
        l.howl.volume(0);
        l.howl.play();
        l.playing = true;
        l.applied = 0;
      }
      l.fade = approach(l.fade, l.target, dt, CROSSFADE_S);
      if (l.fade !== l.target) busy = true;
      if (l.fade === 0 && l.target === 0) {
        // Faded out: free the decoded audio; it reloads from the browser cache if needed.
        l.howl.unload();
        this.loops.delete(name);
      }
    }
    this.apply(false);
    if (!busy && this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }

  private apply(force: boolean): void {
    for (const l of this.loops.values()) {
      if (!l.playing) continue;
      const g = loopGain(this.volume, this.muted, l.fade, this.duck);
      if (force || Math.abs(g - l.applied) > 0.001) {
        l.howl.volume(g);
        l.applied = g;
      }
    }
  }
}
