import type { Notify, StreamInfo } from "@reporealm/shared";
import { useUi } from "../store/ui.ts";
import type { CharacterEntity, WorldState } from "../world/model.ts";

/**
 * Terminal_Streams on the Client (Requirement 32). The output of the watched stream goes to
 * the read-only terminal panel through `streamBus` (never through React state); the store
 * keeps only the stream's title and status. Output is kept only while watching.
 */

/** The most output kept for a panel that opens late (the host's backlog is 64 KB too). */
const KEEP = 96 * 1024;

type StreamEvent = { kind: "reset"; text: string } | { kind: "data"; text: string };

class StreamBus {
  id: string | null = null;
  /** Everything received for the watched stream (capped), for a panel that mounts after it arrived. */
  text = "";
  private listeners = new Set<(e: StreamEvent) => void>();

  subscribe(fn: (e: StreamEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  open(id: string | null, backlog = ""): void {
    this.id = id;
    this.text = backlog;
    for (const f of this.listeners) f({ kind: "reset", text: backlog });
  }

  data(id: string, chunk: string): void {
    if (id !== this.id) return;
    this.text += chunk;
    if (this.text.length > KEEP * 2) this.text = this.text.slice(this.text.length - KEEP);
    for (const f of this.listeners) f({ kind: "data", text: chunk });
  }
}

export const streamBus = new StreamBus();

const ui = () => useUi.getState();

/** `stream` and `streamData` notifications from the host. */
export function streamNotified(n: Extract<Notify, { kind: "stream" | "streamData" }>): void {
  if (n.kind === "streamData") return streamBus.data(n.streamId, n.chunk);
  const s: StreamInfo | null = n.stream;
  if (!s) {
    streamBus.open(null);
    ui().set({ stream: null });
    return;
  }
  // A new watch brings the backlog; later updates (ended, truncated) keep what is on screen.
  if (streamBus.id !== s.id) streamBus.open(s.id, s.backlog);
  const { backlog: _backlog, ...rest } = s;
  void _backlog;
  const offer = ui().streamOffer;
  ui().set({ stream: rest, ...(offer?.streamId === s.id ? { streamOffer: null } : {}) });
}

/** Stop watching here and tell the host (a stream that ended needs no message). */
export function closeStream(act: (a: { type: "stream:unwatch"; streamId: string }) => void): void {
  const s = ui().stream;
  if (s && !s.ended) act({ type: "stream:unwatch", streamId: s.id });
  streamBus.open(null);
  ui().set({ stream: null });
}

/** A new world (another entry): nothing is being watched. */
export function resetStreams(): void {
  streamBus.open(null);
  offered.clear();
  ui().set({ stream: null, streamOffer: null });
}

/** Streams already offered, so each one is offered once. */
const offered = new Set<string>();

/** The Crypt Room at a point ("" outside Crypts), as the host counts Rooms for watching. */
function roomAt(state: WorldState, x: number, y: number): string | null {
  const layout = state.layout;
  if (layout.kind !== "crypt") return "";
  return layout.rooms.find((r) => x >= r.i && x < r.i + r.w && y >= r.j && y < r.j + r.d)?.id ?? null;
}

/**
 * Offer "<name> is streaming — Watch" once per stream when its streamer is in this Player's
 * Room (and they aren't in a Sealed_Chamber or already watching it); drop the offer when the
 * stream ends or its streamer leaves.
 */
export function checkLiveOffers(state: WorldState, me: { x: number; y: number }): void {
  const live = new Map<string, CharacterEntity>();
  for (const e of state.entities.values()) if ((e.kind === "player" || e.kind === "npc") && e.live && e.id !== state.selfId) live.set(e.live, e);
  for (const id of [...offered]) if (!live.has(id)) offered.delete(id);
  const s = ui();
  if (s.streamOffer && !live.has(s.streamOffer.streamId)) s.set({ streamOffer: null });
  if (s.sealed) return;
  const myRoom = roomAt(state, me.x, me.y);
  for (const [id, e] of live) {
    if (offered.has(id) || s.stream?.id === id) continue;
    const room = roomAt(state, e.x, e.y);
    if (myRoom === null || room === null || room !== myRoom) continue;
    offered.add(id);
    s.set({ streamOffer: { streamId: id, byName: e.name } });
    return;
  }
}
