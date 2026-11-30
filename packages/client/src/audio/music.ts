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

/**
 * Music: one looping track at a time with 1.5 s crossfades, and stingers that duck the loop
 * by 60 % for their length (4 s at most). Only files listed in the manifest are requested;
 * a file that fails to load is marked unavailable and stays silent.
 */
export class Music {
  private loops = new Map<LoopTrack, Loop>();
  private stingers = new Map<Stinger, Howl>();
  private available: Set<TrackName>;
  private volume = 0.6;
  private muted = false;
  private duck = 1;
  private duckUntil = 0;
  private last = performance.now() / 1000;
  private timer: number | null = null;

  constructor(
    private lib: HowlerLib,
    tracks: TrackName[],
  ) {
    this.available = new Set(tracks);
    for (const s of STINGERS) if (this.available.has(s)) this.stingerHowl(s);
  }

  setVolume(volume: number, muted: boolean): void {
    this.volume = volume;
    this.muted = muted;
    for (const h of this.stingers.values()) h.volume(channelGain(volume, muted));
    this.apply(true);
  }

  playLoop(name: LoopTrack | null): void {
    if (name && this.available.has(name) && !this.loops.has(name)) this.createLoop(name);
    for (const [n, l] of this.loops) l.target = n === name ? 1 : 0;
    this.ensureTimer();
  }

  /** Play a stinger, then `next` after it (the Lich falls, then the Vault opens). */
  stinger(name: Stinger, next?: Stinger): void {
    const h = this.available.has(name) ? this.stingers.get(name) : undefined;
    if (!h || h.state() !== "loaded") {
      if (next) this.stinger(next);
      return;
    }
    const len = stingerSeconds(h.duration());
    const id = h.play();
    h.volume(channelGain(this.volume, this.muted), id);
    this.duckUntil = Math.max(this.duckUntil, this.now() + len);
    window.setTimeout(() => h.fade(h.volume(id) as number, 0, STINGER_TAIL_S * 1000, id), Math.max(0, len - STINGER_TAIL_S) * 1000);
    window.setTimeout(() => h.stop(id), len * 1000);
    if (next) window.setTimeout(() => this.stinger(next), Math.max(0, len - STINGER_TAIL_S) * 1000);
    this.ensureTimer();
  }

  private stingerHowl(name: Stinger): void {
    const h = new this.lib.Howl({
      src: [trackUrl(name)],
      format: ["mp3"],
      preload: true,
      volume: channelGain(this.volume, this.muted),
      onloaderror: () => {
        this.available.delete(name);
        this.stingers.delete(name);
        h.unload();
      },
    });
    this.stingers.set(name, h);
  }

  private createLoop(name: LoopTrack): void {
    const loop: Loop = { howl: null as unknown as Howl, fade: 0, target: 0, loaded: false, playing: false, applied: -1 };
    loop.howl = new this.lib.Howl({
      src: [trackUrl(name)],
      format: ["mp3"],
      loop: true,
      preload: true,
      volume: 0,
      onload: () => {
        loop.loaded = true;
        this.ensureTimer();
      },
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
