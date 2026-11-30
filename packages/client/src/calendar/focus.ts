import type { CalendarEvent } from "./events.ts";

/**
 * Focus-time sealing (Requirement 36.6), as pure decisions: enter the Sealed_Chamber when a
 * Focus time event starts and leave it when the event ends, unless the Player sealed
 * themselves. A chamber the Client didn't open counts as sealed manually and is never lifted
 * by the Client; a Player who leaves the Client's chamber early stays out for that event.
 */

export interface FocusMemory {
  /** The Focus time event the Client sealed the Player for, while that seal lasts. */
  sealedFor: string | null;
  /** Focus time events already acted on (sealed for, or left alone), so each seals at most once. */
  handled: readonly string[];
}

export const FOCUS_IDLE: FocusMemory = { sealedFor: null, handled: [] };

export interface FocusInput {
  /** The "Seal me during Focus time" setting. */
  enabled: boolean;
  events: readonly CalendarEvent[];
  now: number;
  /** The Player is in a Sealed_Chamber now. */
  sealed: boolean;
  memory: FocusMemory;
}

export interface FocusStep {
  action: "seal" | "unseal" | null;
  /** The Focus time event behind the action, when there is one. */
  event: CalendarEvent | null;
  memory: FocusMemory;
}

const KEEP = 50;
const remember = (handled: readonly string[], id: string) => (handled.includes(id) ? handled : [...handled, id].slice(-KEEP));

/** The Focus time event running at `now` (the one ending last when they overlap). */
export function activeFocus(events: readonly CalendarEvent[], now: number): CalendarEvent | null {
  let best: CalendarEvent | null = null;
  for (const e of events) if (e.kind === "focusTime" && e.start <= now && now < e.end && (!best || e.end > best.end)) best = e;
  return best;
}

/** What to do now, and what to remember for next time. */
export function focusStep({ enabled, events, now, sealed, memory }: FocusInput): FocusStep {
  const active = activeFocus(events, now);
  if (memory.sealedFor !== null) {
    // The Player left the Client's chamber themselves: they stay out.
    if (!sealed) return { action: null, event: null, memory: { ...memory, sealedFor: null } };
    if (!enabled || !active) return { action: "unseal", event: events.find((e) => e.id === memory.sealedFor) ?? null, memory: { ...memory, sealedFor: null } };
    // Back-to-back or overlapping Focus time: stay sealed under the one still running.
    if (active.id !== memory.sealedFor) return { action: null, event: active, memory: { sealedFor: active.id, handled: remember(memory.handled, active.id) } };
    return { action: null, event: active, memory };
  }
  if (!enabled || !active || memory.handled.includes(active.id)) return { action: null, event: null, memory };
  // Sealed manually: the chamber is the Player's to keep, now and when Focus time ends.
  if (sealed) return { action: null, event: active, memory: { ...memory, handled: remember(memory.handled, active.id) } };
  return { action: "seal", event: active, memory: { sealedFor: active.id, handled: remember(memory.handled, active.id) } };
}
