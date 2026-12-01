import { randomBytes } from "node:crypto";
import type { StreamStartAck } from "@reporealm/shared";
import type { RealmRuntime } from "../runtime/RealmRuntime.ts";

/**
 * Terminal_Streams of one Realm (Requirement 32): one per Player (a new `rr stream` replaces
 * the old one), 32 KB/s and 5 MB per stream, and a 30-second grace period when the CLI's
 * connection drops. Output is relayed to the simulation with `runtime.command` and never
 * written anywhere; the simulation keeps the last 64 KB in memory for late watchers.
 *
 * A stream starts only while its Player is in the world (connected, or inside their grace
 * period): watchers are found from where the streamer's character stands, so the CLI is
 * refused until the Player has entered RepoRealm in a browser.
 */

export const STREAM_HUB_LIMITS = {
  /** Bytes per second per stream (token bucket; bursts up to two seconds' worth). */
  ratePerS: 32 * 1024,
  burst: 64 * 1024,
  /** Bytes per stream in total; past this viewers are told the stream was truncated. */
  totalBytes: 5 * 1024 * 1024,
  /** How long a stream waits for its CLI to reconnect. */
  graceMs: 30_000,
};
export type StreamHubLimits = typeof STREAM_HUB_LIMITS;

/** Shown to viewers (at most once a second) when output arrives faster than the rate. */
export const SKIPPED_NOTE = "\r\n\u001b[2m[RepoRealm: output skipped, over 32 KB/s]\u001b[0m\r\n";

export interface StreamLink {
  /** The connection id (a reconnect brings a new one). */
  id: string;
  close(reason: string): void;
}

interface Live {
  id: string;
  playerId: string;
  link: StreamLink | null;
  /** The last `seq` relayed (duplicates after a resume are ignored). */
  seq: number;
  bytes: number;
  tokens: number;
  refilledAt: number;
  truncated: boolean;
  skippedAt: number;
  cancelGrace: (() => void) | null;
}

export class Streams {
  limits: StreamHubLimits = { ...STREAM_HUB_LIMITS };
  private byPlayer = new Map<string, Live>();

  constructor(
    private runtime: () => RealmRuntime,
    private clock: { now: () => number; later: (ms: number, fn: () => void) => () => void } = {
      now: Date.now,
      later: (ms, fn) => {
        const t = setTimeout(fn, ms);
        t.unref?.();
        return () => clearTimeout(t);
      },
    },
  ) {}

  /** Live streams here (a Realm with any isn't idle). */
  count(): number {
    return this.byPlayer.size;
  }

  /** The Player's current stream id, if any. */
  streamOf(playerId: string): string | undefined {
    return this.byPlayer.get(playerId)?.id;
  }

  start(playerId: string, link: StreamLink, title: string, resume?: string): StreamStartAck {
    const p = this.runtime().sim.players.get(playerId);
    if (!p) return { ok: false, message: "Enter RepoRealm in your browser first: your Room watches from where your character stands." };
    if (p.isGuest) return { ok: false, message: "Guests can't stream." };
    const cur = this.byPlayer.get(playerId);
    if (resume) {
      if (!cur || cur.id !== resume) return { ok: false, message: "That stream has ended." };
      cur.cancelGrace?.();
      cur.cancelGrace = null;
      if (cur.link && cur.link.id !== link.id) cur.link.close("resumed elsewhere");
      cur.link = link;
      return { ok: true, streamId: cur.id, message: "Back on the stream.", lastSeq: cur.seq };
    }
    if (cur) {
      this.stop(cur, null);
      if (cur.link && cur.link.id !== link.id) cur.link.close("Another `rr stream` took over for this account.");
    }
    const id = `st-${randomBytes(9).toString("base64url")}`;
    const now = this.clock.now();
    this.byPlayer.set(playerId, { id, playerId, link, seq: 0, bytes: 0, tokens: this.limits.burst, refilledAt: now, truncated: false, skippedAt: -Infinity, cancelGrace: null });
    this.runtime().command((sim) => sim.streamStart(playerId, id, title));
    return { ok: true, streamId: id, message: `Streaming to your Room in RepoRealm: "${title}". Viewers can't type into it.` };
  }

  data(playerId: string, linkId: string, seq: number, chunk: string): void {
    const s = this.byPlayer.get(playerId);
    if (!s || s.link?.id !== linkId || seq <= s.seq) return;
    s.seq = seq;
    if (s.truncated) return;
    const bytes = Buffer.byteLength(chunk, "utf8");
    if (s.bytes + bytes > this.limits.totalBytes) {
      s.truncated = true;
      this.runtime().command((sim) => sim.streamTruncated(s.id));
      return;
    }
    const now = this.clock.now();
    s.tokens = Math.min(this.limits.burst, s.tokens + ((now - s.refilledAt) / 1000) * this.limits.ratePerS);
    s.refilledAt = now;
    if (s.tokens < bytes) {
      if (now - s.skippedAt >= 1000) {
        s.skippedAt = now;
        this.runtime().command((sim) => sim.streamData(s.id, SKIPPED_NOTE));
      }
      return;
    }
    s.tokens -= bytes;
    s.bytes += bytes;
    this.runtime().command((sim) => sim.streamData(s.id, chunk));
  }

  end(playerId: string, linkId: string, code: number | null): void {
    const s = this.byPlayer.get(playerId);
    if (s && s.link?.id === linkId) this.stop(s, code);
  }

  /** The CLI's connection dropped: wait 30 s for it to resume, then end the stream. */
  disconnect(playerId: string, linkId: string): void {
    const s = this.byPlayer.get(playerId);
    if (!s || s.link?.id !== linkId) return;
    s.link = null;
    s.cancelGrace?.();
    s.cancelGrace = this.clock.later(this.limits.graceMs, () => {
      if (this.byPlayer.get(playerId) === s && !s.link) this.stop(s, null);
    });
  }

  /** Close every stream (the Realm unloads). */
  stopAll(): void {
    for (const s of [...this.byPlayer.values()]) {
      this.stop(s, null);
      s.link?.close("RepoRealm stopped this Realm.");
    }
  }

  private stop(s: Live, code: number | null): void {
    s.cancelGrace?.();
    s.cancelGrace = null;
    if (this.byPlayer.get(s.playerId) === s) this.byPlayer.delete(s.playerId);
    this.runtime().command((sim) => sim.streamEnd(s.id, code));
  }
}
