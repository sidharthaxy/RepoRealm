import type { CalendarEvent } from "./events.ts";

/** Reminder toasts 5 minutes before an event starts (Requirement 36.4). Pure: the caller keeps the reminded set. */

export const REMIND_BEFORE_MS = 5 * 60_000;

/** One reminder per event and start time, so a meeting moved later is reminded again. */
export const reminderKey = (e: CalendarEvent) => `${e.id}@${e.start}`;

/**
 * Timed events that block time get a reminder; all-day and "free" ones don't. Declined
 * invitations never get here (they're dropped when events are read), so the rest count as accepted.
 */
export const remindable = (e: CalendarEvent) => !e.allDay && !e.free;

/** Events whose reminder is due at `now`: starting within 5 minutes, not started yet, not reminded yet. */
export function dueReminders(events: readonly CalendarEvent[], now: number, reminded: ReadonlySet<string>): CalendarEvent[] {
  return events.filter((e) => remindable(e) && e.start > now && e.start - now <= REMIND_BEFORE_MS && !reminded.has(reminderKey(e)));
}

/** The toast's text. Toasts can't hold links, so an event with a video meeting points to the Almanac. */
export function reminderText(e: CalendarEvent, now: number, demo = false): string {
  const minutes = Math.max(1, Math.ceil((e.start - now) / 60_000));
  const join = e.joinUrl ? ". Join from the Almanac (K)" : "";
  return `${demo ? "Demo calendar: " : ""}${e.title} starts in ${minutes} minute${minutes === 1 ? "" : "s"}${join}`;
}
