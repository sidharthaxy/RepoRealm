import type { StreamInfo } from "../protocol.ts";
import type { RealmSim, SimPlayer } from "./realm.ts";

/**
 * Terminal_Streams in the simulation (Requirement 32): who streams, the last 64 KB of output
 * (in memory only, never persisted), and who watches. Only Players in the streamer's Area
 * and Room may watch: in a Crypt that is the Room the streamer stands in, elsewhere the whole
 * Area. Watchers are checked when they ask and again as anyone moves; leaving the Room stops
 * watching. Output only ever flows from the streamer to watchers.
 */

/** The most output kept for Players who start watching late (characters, about 64 KB). */
export const STREAM_BACKLOG = 64 * 1024;

/** The Demo_Realm's scripted stream: a cast member in the Frontend Guild_Hall runs `pnpm build`. */
export const DEMO_STREAM = { by: "mira", areaId: "hall:frontend", title: "pnpm build", firstAt: 15, every: 120 } as const;

interface LiveStream {
  id: string;
  by: string;
  byName: string;
  title: string;
  /** A cast member's fixed Area (the Demo_Realm); Players stream from wherever they stand. */
  castArea?: string;
  backlog: string;
  watchers: Set<string>;
  truncated: boolean;
}

/** Where a Player stands, as far as watching goes: their Area, and their Room in a Crypt. */
export function streamPlace(p: SimPlayer): { areaId: string; room: string } {
  return { areaId: p.areaId, room: p.areaId.startsWith("crypt:") ? p.room : "" };
}

export class StreamBoard {
  private streams = new Map<string, LiveStream>();
  private demoRuns = 0;

  constructor(private sim: RealmSim) {}

  /** Live streams (read-only use by hosts and tests). */
  get size(): number {
    return this.streams.size;
  }

  has(id: string): boolean {
    return this.streams.has(id);
  }

  backlogOf(id: string): string | undefined {
    return this.streams.get(id)?.backlog;
  }

  watchersOf(id: string): string[] {
    return [...(this.streams.get(id)?.watchers ?? [])];
  }

  /** A Player starts streaming (host command). A stream they already had ends first. */
  start(by: string, id: string, title: string, cast?: { name: string; areaId: string }): boolean {
    if (this.streams.has(id)) return false;
    const p = cast ? undefined : this.sim.players.get(by);
    if (!cast && (!p || p.isGuest)) return false;
    for (const s of [...this.streams.values()]) if (s.by === by) this.end(s.id, null);
    const s: LiveStream = { id, by, byName: cast?.name ?? p!.name, title: title.slice(0, 120), ...(cast ? { castArea: cast.areaId } : {}), backlog: "", watchers: new Set(), truncated: false };
    this.streams.set(id, s);
    this.mark(s);
    return true;
  }

  /** More output: kept (the last 64 KB) and sent to every watcher. */
  data(id: string, chunk: string): void {
    const s = this.streams.get(id);
    if (!s || s.truncated || !chunk) return;
    s.backlog = trimBacklog(s.backlog + chunk);
    for (const w of s.watchers) this.sim.notify(w, { kind: "streamData", streamId: id, chunk });
  }

  /** Over the size cap: watchers are told, and no more output is shown. */
  truncate(id: string): void {
    const s = this.streams.get(id);
    if (!s || s.truncated) return;
    s.truncated = true;
    for (const w of s.watchers) this.sim.notify(w, { kind: "stream", stream: this.info(s, false) });
  }

  /** The command exited (or the stream stopped): watchers see the exit status, and the stream is gone. */
  end(id: string, code: number | null): void {
    const s = this.streams.get(id);
    if (!s) return;
    this.streams.delete(id);
    for (const w of s.watchers) this.sim.notify(w, { kind: "stream", stream: { ...this.info(s, false), ended: { code } } });
    s.watchers.clear();
    const e = this.entityOf(s);
    if (e && e.live === id) e.live = undefined;
  }

  watch(p: SimPlayer, id: string): void {
    const s = this.streams.get(id);
    if (!s) {
      this.sim.notify(p.id, { kind: "stream", stream: null });
      this.sim.notify(p.id, { kind: "toast", text: "That stream has ended.", icon: "chat" });
      return;
    }
    if (!this.sameRoom(s, p)) {
      const where = p.areaId.startsWith("crypt:") ? "the same Room as" : "the same place as";
      this.sim.notify(p.id, { kind: "toast", text: `Walk into ${where} ${s.byName} to watch their stream.`, icon: "chat" });
      return;
    }
    // One stream at a time.
    for (const other of this.streams.values()) if (other !== s) other.watchers.delete(p.id);
    s.watchers.add(p.id);
    this.sim.notify(p.id, { kind: "stream", stream: this.info(s, true) });
  }

  unwatch(p: SimPlayer, id: string): void {
    this.streams.get(id)?.watchers.delete(p.id);
    this.sim.notify(p.id, { kind: "stream", stream: null });
  }

  /** Every step: watchers who left the streamer's Room stop watching; LIVE markers follow the streamer. */
  tick(): void {
    for (const s of this.streams.values()) {
      this.mark(s);
      for (const w of [...s.watchers]) {
        const p = this.sim.players.get(w);
        if (!p) {
          s.watchers.delete(w);
          continue;
        }
        if (this.sameRoom(s, p)) continue;
        s.watchers.delete(w);
        this.sim.notify(w, { kind: "stream", stream: null });
        this.sim.notify(w, { kind: "toast", text: `You left ${s.byName}'s Room, so you stopped watching their stream.`, icon: "chat" });
      }
    }
  }

  /** A Player left the world: their stream ends, and they stop watching. */
  leave(playerId: string): void {
    for (const s of [...this.streams.values()]) {
      if (s.by === playerId && !s.castArea) this.end(s.id, null);
      else s.watchers.delete(playerId);
    }
  }

  /* ---------------- The Demo_Realm's scripted stream ---------------- */

  /** Start the scripted `pnpm build` loop (Requirement 32.7): deterministic lines on simulation timers. */
  scheduleDemo(): void {
    if (!this.sim.people.has(DEMO_STREAM.by) || !this.sim.guildOf(DEMO_STREAM.areaId.slice("hall:".length))) return;
    this.sim.after(DEMO_STREAM.firstAt, () => this.runDemo());
  }

  private runDemo(): void {
    const run = this.demoRuns++;
    const id = `demo-build-${run}`;
    // Every other run fails type-checking, so Guests see a red exit status too.
    const fail = run % 2 === 1;
    const name = this.sim.people.get(DEMO_STREAM.by)?.name ?? DEMO_STREAM.by;
    this.start(DEMO_STREAM.by, id, DEMO_STREAM.title, { name, areaId: DEMO_STREAM.areaId });
    let t = 0;
    for (const [dt, text] of demoBuildOutput(fail)) {
      t += dt;
      this.sim.after(t, () => this.data(id, text));
    }
    this.sim.after(t + 1.5, () => this.end(id, fail ? 1 : 0));
    this.sim.after(DEMO_STREAM.every, () => this.runDemo());
  }

  /* ---------------- Helpers ---------------- */

  private placeOf(s: LiveStream): { areaId: string; room: string } | null {
    if (s.castArea) return { areaId: s.castArea, room: "" };
    const p = this.sim.players.get(s.by);
    return p ? streamPlace(p) : null;
  }

  private sameRoom(s: LiveStream, p: SimPlayer): boolean {
    const at = this.placeOf(s);
    if (!at) return false;
    const me = streamPlace(p);
    return at.areaId === me.areaId && at.room === me.room;
  }

  private entityOf(s: LiveStream) {
    const at = this.placeOf(s);
    const e = at ? this.sim.areas.get(at.areaId)?.entities.get(s.by) : undefined;
    return e && (e.kind === "player" || e.kind === "npc") ? e : undefined;
  }

  /** The LIVE marker on the streamer's character (a new entity after every Transition gets it again). */
  private mark(s: LiveStream): void {
    const e = this.entityOf(s);
    if (e && e.live !== s.id) e.live = s.id;
  }

  private info(s: LiveStream, withBacklog: boolean): StreamInfo {
    return { id: s.id, title: s.title, by: s.by, byName: s.byName, backlog: withBacklog ? s.backlog : "", ...(s.truncated ? { truncated: true as const } : {}) };
  }
}

/** Keep the last `STREAM_BACKLOG` characters, starting at a line when one begins near the cut. */
export function trimBacklog(text: string, max = STREAM_BACKLOG): string {
  if (text.length <= max) return text;
  let cut = text.length - max;
  const nl = text.indexOf("\n", cut);
  if (nl >= 0 && nl - cut < 1024) cut = nl + 1;
  return text.slice(cut);
}

const ESC = "\u001b[";
const c = { reset: `${ESC}0m`, bold: `${ESC}1m`, dim: `${ESC}2m`, red: `${ESC}31m`, green: `${ESC}32m`, yellow: `${ESC}33m`, magenta: `${ESC}35m`, cyan: `${ESC}36m`, gray: `${ESC}90m`, onRed: `${ESC}41m${ESC}30m`, off: `${ESC}39m${ESC}49m` };

/** Plausible `pnpm build` output for `hollowmere-web` (tsc, then Vite), as [seconds after the previous line, text]. */
export function demoBuildOutput(fail: boolean): [number, string][] {
  const head: [number, string][] = [
    [0.2, `${c.gray}$${c.reset} pnpm build\n`],
    [0.6, `\n> hollowmere-web@2.4.0 build\n> tsc -b && vite build\n\n`],
  ];
  if (fail)
    return [
      ...head,
      [2.6, `${c.cyan}src/lantern/flicker.ts${c.reset}:${c.yellow}42${c.reset}:${c.yellow}9${c.reset} - ${c.red}error${c.reset}${c.gray} TS2322: ${c.reset}Type 'string' is not assignable to type 'number'.\n\n`],
      [0.1, `${ESC}7m42${c.reset}   const delay: number = props.flickerMs ?? "120";\n${ESC}7m  ${c.reset}           ${c.red}~~~~~${c.reset}\n\n`],
      [0.3, `\nFound 1 error.\n\n`],
      [0.4, `${c.onRed} ELIFECYCLE ${c.off} ${c.red}Command failed with exit code 1.${c.reset}\n`],
    ];
  const row = (file: string, color: string, size: string, gzip: string) => `${c.dim}dist/${c.reset}${color}${file}${c.reset} ${c.bold}${c.dim}${size}${c.reset}${c.dim} │ gzip: ${gzip}${c.reset}\n`;
  return [
    ...head,
    [2.4, `${c.cyan}vite v6.3.5 ${c.green}building for production...${c.reset}\n`],
    [1.1, `transforming...\n`],
    [1.6, `${c.green}✓${c.reset} 412 modules transformed.\n`],
    [0.5, `rendering chunks...\n`],
    [0.7, `computing gzip size...\n`],
    [0.3, row("index.html                ", c.green, "  0.62 kB", " 0.38 kB")],
    [0.1, row("assets/lantern-Bx3kQ9aL.css", c.magenta, " 18.40 kB", " 4.12 kB")],
    [0.1, row("assets/index-D1a7fPzQ.js  ", c.cyan, "246.18 kB", "78.90 kB")],
    [0.3, `${c.green}✓ built in 3.42s${c.reset}\n`],
  ];
}
