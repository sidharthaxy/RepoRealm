import type { CalendarItem, CalendarEvent as RrEvent } from "@reporealm/shared";
import { addLocalDays, allDayLocal, MIN } from "./dates.ts";
import type { CalendarEvent } from "./events.ts";
import { isDemoId, itemKey, rrKey } from "./model.ts";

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

/* ---------------- RepoRealm events and items (Requirement 36.5) ---------------- */

/** An "at the time" reminder may still show this long after the moment (a tab that was hidden). */
export const AT_TIME_GRACE_MS = 5 * 60_000;
/** Deadlines (and Claims, milestones, hunts) warn this long before. */
export const DEADLINE_WARN_MS = 5 * 60_000;

export interface RrToast {
  /** Fired at most once: the item, its time, and the kind of toast. */
  key: string;
  text: string;
  icon: "reminder" | "deadline" | "calendar";
  /** The Almanac entry it opens. */
  open: string;
}

const clockFmt = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "long", hour: "2-digit", minute: "2-digit" });
const OPEN = " · Open in Almanac (K)";

function inWords(at: number, now: number): string {
  const ms = at - now;
  if (ms <= 30_000) return "now";
  const minutes = Math.ceil(ms / MIN);
  if (minutes < 60) return `in ${minutes} minute${minutes === 1 ? "" : "s"}`;
  if (ms < 20 * 60 * MIN) return `at ${clockFmt.format(at)}`;
  return `on ${dayFmt.format(at)}`;
}

/** When an event's own reminder is due, and the moment it's about (local midnight for all-day ones). */
function reminderAt(e: RrEvent): { at: number; due: number } | null {
  if (e.remindMinutes === null || !Number.isFinite(e.remindMinutes)) return null;
  const at = e.allDay ? allDayLocal(e.start) : e.start;
  return { at, due: at - e.remindMinutes * MIN };
}

function eventText(e: RrEvent, at: number, now: number): string {
  if (e.allDay) {
    const when = at <= now ? "today" : at - now <= 24 * 60 * MIN ? "tomorrow" : `on ${new Intl.DateTimeFormat(undefined, { weekday: "long" }).format(at)}`;
    return e.kind === "deadline" ? `${e.title} is due ${when}` : e.kind === "reminder" ? `Reminder: ${e.title} (${when})` : `${e.title} is ${when}`;
  }
  const w = inWords(at, now);
  if (e.kind === "deadline") return w === "now" ? `${e.title} is due now` : `${e.title} is due ${w}`;
  if (e.kind === "reminder") return w === "now" ? `Reminder: ${e.title}` : `Reminder: ${e.title} ${w}`;
  return w === "now" ? `${e.title} starts now` : `${e.title} starts ${w}`;
}

function itemText(i: CalendarItem, now: number): string {
  const w = inWords(i.at, now);
  if (i.source === "claim") return w === "now" ? `Your Claim on ${i.title} lapses now` : `Your Claim on ${i.title} lapses ${w}`;
  if (i.source === "hunt") return w === "now" ? `${i.title} now` : `${i.title} ${w}`;
  return w === "now" ? `${i.title}: due now` : `${i.title}: due ${w}`;
}

/**
 * The toasts due at `now` for RepoRealm events and items, each at most once (`fired` holds the
 * keys already shown): an event's own reminder at its time, and a warning 5 minutes before
 * every deadline, Claim expiry, milestone, and hunt end. An all-day deadline is announced once
 * on its day. Demo Guild events (other people's) never remind a Guest.
 */
export function dueRrToasts(events: readonly RrEvent[], items: readonly CalendarItem[], now: number, fired: { has(key: string): boolean }): RrToast[] {
  const out: RrToast[] = [];
  const push = (t: RrToast) => {
    if (!fired.has(t.key) && !out.some((o) => o.key === t.key)) out.push(t);
  };
  for (const e of events) {
    if (isDemoId(e.id)) continue;
    const r = reminderAt(e);
    if (r) {
      // Before the start: until it starts. At the time: a few minutes' grace. All-day: that whole day.
      const until = e.allDay ? addLocalDays(r.at, 1) : e.remindMinutes === 0 ? r.at + AT_TIME_GRACE_MS : r.at;
      if (r.due <= now && now < until) push({ key: `rem:${e.id}@${e.start}:${e.remindMinutes}`, text: eventText(e, r.at, now) + OPEN, icon: e.kind === "deadline" ? "deadline" : "reminder", open: rrKey(e.id) });
    }
    if (e.kind !== "deadline" || e.remindMinutes === 5) continue;
    if (e.allDay) {
      const day = allDayLocal(e.start);
      if (day <= now && now < addLocalDays(day, 1)) push({ key: `due:${e.id}@${e.start}`, text: `Due today: ${e.title}${OPEN}`, icon: "deadline", open: rrKey(e.id) });
    } else if (e.start - DEADLINE_WARN_MS <= now && now < e.start) {
      push({ key: `due:${e.id}@${e.start}`, text: eventText(e, e.start, now) + OPEN, icon: "deadline", open: rrKey(e.id) });
    }
  }
  for (const i of items) {
    if (i.at - DEADLINE_WARN_MS <= now && now < i.at) push({ key: `due:${i.id}@${i.at}`, text: itemText(i, now) + OPEN, icon: i.source === "hunt" ? "calendar" : "deadline", open: itemKey(i.id) });
  }
  return out;
}

/* ---------------- Remembered across reloads ---------------- */

export const FIRED_KEY = "rr.almanac.fired";
const FIRED_MAX = 300;

/** Fired keys are kept hashed in sessionStorage, so a reload doesn't repeat a toast and no event data is stored. */
export function firedHash(key: string): string {
  let h = 0x811c9dc5;
  for (let k = 0; k < key.length; k++) {
    h ^= key.charCodeAt(k);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export function loadFired(): Set<string> {
  try {
    const raw = globalThis.sessionStorage?.getItem(FIRED_KEY);
    const v: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(-FIRED_MAX) : []);
  } catch {
    return new Set();
  }
}

export function saveFired(fired: ReadonlySet<string>): void {
  try {
    globalThis.sessionStorage?.setItem(FIRED_KEY, JSON.stringify([...fired].slice(-FIRED_MAX)));
  } catch {
    // Blocked storage: toasts may repeat after a reload, nothing worse.
  }
}
