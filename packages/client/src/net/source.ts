import type { AreaDelta, AreaLayout, AreaSnapshot, ClientAction, InputMsg, Notify, Request, ResponseOf, VoiceIce, VoiceSignal, VoiceSignalIn } from "@reporealm/shared";

export type SourceStatus = "connecting" | "online" | "reconnecting" | "offline" | "expired";

export interface SourceHandlers {
  enter(s: AreaSnapshot, layout: AreaLayout): void;
  delta(d: AreaDelta): void;
  notify(n: Notify): void;
  status(s: SourceStatus): void;
  /** WebRTC signalling from a voice peer (Server only). */
  voiceSignal?(m: VoiceSignalIn): void;
}

/**
 * Where the world comes from. `ServerSource` talks to the RepoRealm Server over Socket.io;
 * `LocalSource` runs the same simulation in the browser as an offline fallback. Both
 * deliver the same snapshots, deltas, and notifications.
 */
export interface WorldSource {
  readonly mode: "server" | "offline";
  start(h: SourceHandlers): Promise<void>;
  input(m: InputMsg): void;
  act(a: ClientAction): void;
  request<K extends Request["kind"]>(r: Extract<Request, { kind: K }>): Promise<ResponseOf[K] | null>;
  /** Ask for a fresh snapshot (after a sequence gap). */
  resync(): void;
  /** Offline only: advance the local simulation. */
  step?(dt: number): void;
  /** Proximity voice (Server only): send WebRTC signalling to a peer, and get ICE servers. */
  voiceSignal?(m: VoiceSignal): void;
  voiceIce?(): Promise<VoiceIce | null>;
  stop(): void;
}
