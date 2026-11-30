import { channelGain } from "./mix.ts";

export type SfxKind = "ghost-rise" | "banish" | "lich-hit" | "spike" | "flare" | "familiar" | "permission" | "chat" | "encounter";

/** Shortest gap between two plays of the same effect, in seconds (one event can arrive twice). */
const COOLDOWN: Partial<Record<SfxKind, number>> = { flare: 1.5, chat: 0.12, "ghost-rise": 0.25, encounter: 1, permission: 0.5 };
const SILENT = 0.0001;

/**
 * Sound effects synthesized with WebAudio oscillators and noise (no files), plus a looping
 * hearth crackle whose level follows the distance to the nearest lit fire.
 */
export class Sfx {
  private out: GainNode;
  private noiseBuf: AudioBuffer;
  private lastAt = new Map<SfxKind, number>();
  private hearth: GainNode;
  private hearthSrc: AudioBufferSourceNode | null = null;
  private hearthLevel = 0;
  private crackleTimer: number | null = null;
  private hearthOffAt = 0;

  constructor(private ctx: AudioContext) {
    this.out = ctx.createGain();
    this.out.gain.value = 0.8;
    this.out.connect(ctx.destination);
    this.hearth = ctx.createGain();
    this.hearth.gain.value = 0;
    this.hearth.connect(this.out);
    const len = Math.floor(ctx.sampleRate * 2);
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  setVolume(volume: number, muted: boolean): void {
    this.out.gain.setTargetAtTime(channelGain(volume, muted), this.ctx.currentTime, 0.02);
  }

  play(kind: SfxKind, opts: { pitch?: number; gain?: number } = {}): void {
    if (this.ctx.state !== "running") return;
    const t = this.ctx.currentTime;
    const prev = this.lastAt.get(kind) ?? -Infinity;
    if (t - prev < (COOLDOWN[kind] ?? 0.05)) return;
    this.lastAt.set(kind, t);
    const p = opts.pitch ?? 1;
    const g = opts.gain ?? 1;
    switch (kind) {
      case "ghost-rise": {
        // A wavering wail rising out of a breathy whoosh.
        const o = this.tone("sine", 240 * p, 620 * p, t, 0.9, 0.22 * g, 0.12);
        const lfo = this.ctx.createOscillator();
        const depth = this.ctx.createGain();
        lfo.frequency.value = 6.5;
        depth.gain.value = 18 * p;
        lfo.connect(depth).connect(o.frequency);
        lfo.start(t);
        lfo.stop(t + 1);
        this.noise(t, 0.7, 0.12 * g, "bandpass", 500, 1600, 1.2, 0.2);
        break;
      }
      case "banish":
        // Upward sparkle arpeggio.
        [1047, 1319, 1568, 2093, 2637].forEach((f, k) => this.tone("triangle", f * p, f * p, t + k * 0.05, 0.25, 0.12 * g, 0.004));
        this.noise(t, 0.4, 0.05 * g, "highpass", 6000, 6000, 0.7);
        break;
      case "lich-hit":
        // A heavy thump with a crunchy edge.
        this.tone("sine", 140 * p, 45 * p, t, 0.32, 0.5 * g, 0.003);
        this.tone("square", 95 * p, 60 * p, t, 0.14, 0.08 * g, 0.002);
        this.noise(t, 0.18, 0.25 * g, "lowpass", 1400, 300, 0.8);
        break;
      case "spike":
        // A metallic snap.
        this.tone("square", 1420 * p, 1300 * p, t, 0.09, 0.06 * g, 0.001);
        this.tone("square", 1890 * p, 1760 * p, t, 0.07, 0.05 * g, 0.001);
        this.noise(t, 0.06, 0.2 * g, "highpass", 3000, 3000, 0.7);
        this.tone("sine", 180 * p, 90 * p, t, 0.12, 0.2 * g, 0.002);
        break;
      case "flare":
        // A fizzing whoosh that bursts into a pop.
        this.noise(t, 0.55, 0.2 * g, "bandpass", 400, 3500, 2, 0.25);
        this.tone("sine", 300 * p, 900 * p, t, 0.5, 0.05 * g, 0.2);
        this.noise(t + 0.5, 0.25, 0.3 * g, "lowpass", 2500, 500, 0.8);
        break;
      case "familiar":
        // A soft two-step blip; the pitch says which action.
        this.tone("sine", 660 * p, 990 * p, t, 0.09, 0.1 * g, 0.004);
        this.tone("sine", 990 * p, 1320 * p, t + 0.07, 0.12, 0.08 * g, 0.004);
        break;
      case "permission":
        // A two-note bell (with a quiet octave partial).
        for (const [f, at] of [[988, 0], [1319, 0.16]] as const) {
          this.tone("sine", f * p, f * p, t + at, 0.7, 0.14 * g, 0.004);
          this.tone("sine", f * 2.01 * p, f * 2.01 * p, t + at, 0.35, 0.04 * g, 0.004);
        }
        break;
      case "chat":
        this.tone("sine", 520 * p, 900 * p, t, 0.07, 0.09 * g, 0.003);
        break;
      case "encounter":
        // A friendly rising triad.
        [523, 659, 784].forEach((f, k) => this.tone("triangle", f * p, f * p, t + k * 0.08, 0.35, 0.1 * g, 0.006));
        break;
    }
  }

  /** Crackle level 0..1 (already shaped by distance); 0 fades it out and stops it. */
  setHearth(level: number): void {
    const target = Math.max(0, Math.min(1, level));
    const t = this.ctx.currentTime;
    if (Math.abs(target - this.hearthLevel) >= 0.005 || (target === 0 && this.hearthLevel !== 0)) {
      this.hearthLevel = target;
      this.hearth.gain.setTargetAtTime(target * 0.55, t, 0.25);
    }
    if (target > 0) {
      this.hearthOffAt = 0;
      if (!this.hearthSrc && this.ctx.state === "running") this.startHearth();
    } else if (this.hearthSrc && !this.hearthOffAt) {
      this.hearthOffAt = t + 1.5;
    }
  }

  private startHearth(): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const lp = this.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 420;
    const rumble = this.ctx.createGain();
    rumble.gain.value = 0.35;
    src.connect(lp).connect(rumble).connect(this.hearth);
    src.start();
    this.hearthSrc = src;
    this.crackleTimer = window.setInterval(() => this.crackle(), 55);
  }

  private stopHearth(): void {
    this.hearthSrc?.stop();
    this.hearthSrc?.disconnect();
    this.hearthSrc = null;
    if (this.crackleTimer !== null) window.clearInterval(this.crackleTimer);
    this.crackleTimer = null;
    this.hearthOffAt = 0;
  }

  /** Random pops and snaps on top of the rumble. */
  private crackle(): void {
    const t = this.ctx.currentTime;
    if (this.hearthOffAt && t >= this.hearthOffAt) return this.stopHearth();
    if (Math.random() > 0.38) return;
    const f = 1500 + Math.random() * 3500;
    this.noise(t + Math.random() * 0.04, 0.008 + Math.random() * 0.03, 0.25 + Math.random() * 0.55, "bandpass", f, f, 1.5, 0.001, this.hearth);
  }

  private tone(type: OscillatorType, f0: number, f1: number, t0: number, dur: number, peak: number, attack: number): OscillatorNode {
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    this.envelope(g, t0, dur, peak, attack);
    o.connect(g).connect(this.out);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
    return o;
  }

  private noise(t0: number, dur: number, peak: number, type: BiquadFilterType, f0: number, f1: number, q: number, attack = 0.002, dest: AudioNode = this.out): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) filter.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    const g = this.ctx.createGain();
    this.envelope(g, t0, dur, peak, attack);
    src.connect(filter).connect(g).connect(dest);
    src.start(t0, Math.random() * 1.5);
    src.stop(t0 + dur + 0.05);
  }

  private envelope(g: GainNode, t0: number, dur: number, peak: number, attack: number): void {
    g.gain.setValueAtTime(SILENT, t0);
    g.gain.linearRampToValueAtTime(Math.max(SILENT, peak), t0 + Math.min(attack, dur / 2));
    g.gain.exponentialRampToValueAtTime(SILENT, t0 + dur);
  }
}
