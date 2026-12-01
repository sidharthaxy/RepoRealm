import { addLocalDays, startOfLocalDay } from "./events.ts";

/**
 * Date math for the Almanac in the viewer's own time zone. Days are local midnights, and moving
 * by days or months goes through the calendar (a daylight-saving day is 23 or 25 hours long),
 * never through a fixed 24 hours.
 *
 * All-day RepoRealm events are stored as UTC midnight of their date (`allDayStamp`), so a Guild
 * event "on 5 December" is on 5 December for every member, whatever their time zone.
 */

export { addLocalDays, startOfLocalDay };

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;
export const MINUTES_PER_DAY = 24 * 60;

const pad = (n: number) => String(n).padStart(2, "0");

/** The local date of `t` as YYYY-MM-DD (what an `<input type="date">` holds). */
export function localDateKey(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local midnight of a YYYY-MM-DD date, or null when it isn't a real date. */
export function parseLocalDate(s: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  const t = new Date(y, mo, d);
  if (t.getFullYear() !== y || t.getMonth() !== mo || t.getDate() !== d) return null;
  return t.getTime();
}

/** "HH:MM" (24-hour, what an `<input type="time">` holds) as minutes after midnight, or null. */
export function parseTime(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

export const timeValue = (minutes: number) => `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;

/** Wall-clock minutes after local midnight: 09:30 is 570, even on a daylight-saving day. */
export function minutesOfDay(t: number): number {
  const d = new Date(t);
  return d.getHours() * 60 + d.getMinutes();
}

/** The moment `minutes` of wall-clock time after the start of the local day `day`. */
export function atMinutes(day: number, minutes: number): number {
  const d = new Date(day);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, minutes).getTime();
}

/** First day of the week in the viewer's locale: 0 Sunday … 6 Saturday; Monday when unknown. */
export function firstDayOfWeek(locale?: string): number {
  try {
    type WithWeek = Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    const loc = new Intl.Locale(locale ?? Intl.DateTimeFormat().resolvedOptions().locale) as WithWeek;
    const info = loc.getWeekInfo?.() ?? loc.weekInfo;
    if (info && Number.isInteger(info.firstDay)) return info.firstDay % 7;
  } catch {
    // Older engines have no week info.
  }
  return 1;
}

/** Local midnight of the first day of the week containing `t`. */
export function startOfWeek(t: number, firstDay: number): number {
  const day = startOfLocalDay(t);
  const dow = new Date(day).getDay();
  return addLocalDays(day, -((dow - firstDay + 7) % 7));
}

/** The seven local midnights of the week containing `t`. */
export function weekDays(t: number, firstDay: number): number[] {
  const first = startOfWeek(t, firstDay);
  return Array.from({ length: 7 }, (_, k) => addLocalDays(first, k));
}

/** Local midnight of the first of the month containing `t`. */
export function startOfMonth(t: number): number {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}

/** The first of the month `n` months after the month containing `t`. */
export function addMonths(t: number, n: number): number {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth() + n, 1).getTime();
}

export function sameMonth(a: number, b: number): boolean {
  const x = new Date(a);
  const y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth();
}

/** The month view: six weeks (42 local midnights) starting on the week of the 1st. */
export function monthGrid(t: number, firstDay: number): number[] {
  const first = startOfWeek(startOfMonth(t), firstDay);
  return Array.from({ length: 42 }, (_, k) => addLocalDays(first, k));
}

/** An all-day date as RepoRealm stores it: UTC midnight of the local date of `day`. */
export function allDayStamp(day: number): number {
  const d = new Date(day);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
}

/** A stored all-day date read as a UTC date; a stamp a few hours off midnight (a local midnight) rounds to its date. */
const utcDate = (stamp: number) => new Date(Math.round(stamp / DAY) * DAY);

/** The local midnight that shows a stored all-day date. */
export function allDayLocal(stamp: number): number {
  const d = utcDate(stamp);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()).getTime();
}

/** A stored all-day date as YYYY-MM-DD. */
export function allDayKey(stamp: number): string {
  const d = utcDate(stamp);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** `t` as RFC 3339 with the viewer's own UTC offset, e.g. 2026-12-05T03:30:00+05:30. */
export function localIso(t: number): string {
  const d = new Date(t);
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  const abs = Math.abs(off);
  return `${localDateKey(t)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

const SYNODIC_MS = 29.530588853 * DAY;
/** A known new moon: 6 January 2000, 18:14 UTC. */
const NEW_MOON = Date.UTC(2000, 0, 6, 18, 14);
export const MOON_NAMES = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"] as const;

/** The moon's phase at `t` in eighths: 0 new, 2 first quarter, 4 full, 6 last quarter. */
export function moonPhase(t: number): number {
  const f = ((((t - NEW_MOON) % SYNODIC_MS) + SYNODIC_MS) % SYNODIC_MS) / SYNODIC_MS;
  return Math.round(f * 8) % 8;
}
