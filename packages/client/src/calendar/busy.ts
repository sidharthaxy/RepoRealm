import { CONFIG } from "@reporealm/shared";
import type { CalendarEvent } from "./events.ts";

/**
 * Busy sharing (Requirement 36.5), as pure decisions. When the Player opts in, the host hears
 * only that they are in a meeting and until when: never the title, the attendees, or anything
 * else about the event.
 */

/**
 * A meeting: a timed event that blocks time. Declined invitations are dropped when events are
 * read, so the rest count as accepted. All-day and "free" events, Focus time (it has its own
 * Sealed_Chamber switch), out of office, and timed events longer than a day don't count.
 */
export const countsAsBusy = (e: CalendarEvent) => !e.allDay && !e.free && e.kind === "default" && e.end - e.start <= CONFIG.busyMaxMs;

export interface BusyInput {
  /** The "Share when I'm busy" setting. */
  enabled: boolean;
  events: readonly CalendarEvent[];
  now: number;
}

/**
 * Until when the Player is in a meeting at `now` (epoch ms), or null when they aren't or don't
 * share. Back-to-back and overlapping meetings make one stretch, up to a day ahead.
 */
export function busyUntil({ enabled, events, now }: BusyInput): number | null {
  if (!enabled) return null;
  const meetings = events.filter(countsAsBusy);
  let until = 0;
  for (const e of meetings) if (e.start <= now && now < e.end && e.end > until) until = e.end;
  if (!until) return null;
  const limit = now + CONFIG.busyMaxMs;
  for (let grew = true; grew; ) {
    grew = false;
    for (const e of meetings) {
      if (e.start <= until && e.end > until && e.end <= limit) {
        until = e.end;
        grew = true;
      }
    }
  }
  return until;
}

/** What the host was last told, on which connection. */
export interface BusyShared {
  until: number | null;
  link: number;
}

export const BUSY_NONE: BusyShared = { until: null, link: 0 };

const untilFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

/** A busy-until time as the viewer reads it: h:mm on their own clock, in their own time zone. */
export const formatBusyUntil = (t: number) => untilFmt.format(t);

/**
 * Whether to tell the host now: when the answer changed, or when the connection is new and
 * the host may have forgotten a busy time (it keeps one only while the Player is in the world).
 * Returns the `settings.busy` value to send, or undefined to send nothing.
 */
export function busyToSend(want: number | null, shared: BusyShared, link: number): { until: number } | null | undefined {
  if (want === shared.until && (want === null || link === shared.link)) return undefined;
  return want === null ? null : { until: want };
}
