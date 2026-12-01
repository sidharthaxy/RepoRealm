import type { CalendarItem, CalendarEvent as RrEvent } from "@reporealm/shared";
import { addLocalDays, allDayLocal, MIN, minutesOfDay, MINUTES_PER_DAY } from "./dates.ts";
import type { CalendarEvent as GoogleEvent } from "./events.ts";

/**
 * What the Almanac draws (Requirement 36.1, 36.4): one `Entry` per RepoRealm event, Realm item,
 * or Google event, with its look and its place in time. Pure, so the views stay thin.
 */

export type EntryStyle = "mine" | "guild" | "deadline" | "reminder" | "claim" | "milestone" | "hunt" | "google" | "focus" | "away";

export interface GuildInfo {
  name: string;
  color: string;
}

export interface Entry {
  /** `rr:<id>`, `item:<id>`, or `g:<id>`. */
  key: string;
  style: EntryStyle;
  title: string;
  /** Epoch ms. All-day entries: local midnight of the first day. */
  start: number;
  /** Exclusive end. All-day: local midnight after the last day. A moment: equals `start`. */
  end: number;
  allDay: boolean;
  /** A point in time (deadlines, reminders, claims, milestones, hunts), not a span. */
  moment: boolean;
  /** The viewer may change it here (their own or, as Guildmaster, their Guild's RepoRealm events). */
  editable: boolean;
  guild?: GuildInfo & { id: string };
  /** Google's "free" (doesn't block time). */
  free?: boolean;
  /** Part of the Hollowmere demo calendar. */
  demo?: boolean;
  rr?: RrEvent;
  item?: CalendarItem;
  google?: GoogleEvent;
}

/** A timed RepoRealm event without an end shows as half an hour. */
export const DEFAULT_EVENT_MS = 30 * MIN;

export const rrKey = (id: string) => `rr:${id}`;
export const itemKey = (id: string) => `item:${id}`;
export const googleKey = (id: string) => `g:${id}`;

/** Demo entries (the Hollowmere calendar and the demo Guild's events) never drive reminders, busy, or seals. */
export const isDemoId = (id: string) => id.startsWith("demo-");

export function rrEntry(e: RrEvent, guilds: Readonly<Record<string, GuildInfo>> = {}): Entry {
  let start: number;
  let end: number;
  if (e.allDay) {
    start = allDayLocal(e.start);
    const last = e.end !== undefined && e.end > e.start ? allDayLocal(e.end) : 0;
    end = last > start ? last : addLocalDays(start, 1);
  } else {
    start = e.start;
    end = e.kind !== "event" ? start : e.end !== undefined && e.end > e.start ? e.end : start + DEFAULT_EVENT_MS;
  }
  const g = e.scope === "guild" && e.guildId ? { id: e.guildId, ...(guilds[e.guildId] ?? { name: e.guildId, color: "#a8875a" }) } : undefined;
  return {
    key: rrKey(e.id),
    style: e.kind === "deadline" ? "deadline" : e.kind === "reminder" ? "reminder" : g ? "guild" : "mine",
    title: e.title,
    start,
    end,
    allDay: e.allDay,
    moment: e.kind !== "event",
    editable: e.canEdit,
    ...(g ? { guild: g } : {}),
    ...(isDemoId(e.id) ? { demo: true } : {}),
    rr: e,
  };
}

export function itemEntry(i: CalendarItem): Entry {
  return { key: itemKey(i.id), style: i.source, title: i.title, start: i.at, end: i.at, allDay: false, moment: true, editable: false, ...(isDemoId(i.id) ? { demo: true } : {}), item: i };
}

export function googleEntry(g: GoogleEvent, demo = false): Entry {
  return {
    key: googleKey(g.id),
    style: g.kind === "focusTime" ? "focus" : g.kind === "outOfOffice" ? "away" : "google",
    title: g.title,
    start: g.start,
    end: g.end > g.start ? g.end : g.start + (g.allDay ? 0 : DEFAULT_EVENT_MS),
    allDay: g.allDay,
    moment: false,
    editable: false,
    free: g.free,
    ...(demo ? { demo: true } : {}),
    google: g,
  };
}

/** Earliest first; on the same start all-day before timed, then spans before moments, then by key. */
export function byEntry(a: Entry, b: Entry): number {
  return a.start - b.start || Number(b.allDay) - Number(a.allDay) || Number(a.moment) - Number(b.moment) || a.end - b.end || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
}

export interface EntrySources {
  events: readonly RrEvent[];
  items: readonly CalendarItem[];
  google: readonly GoogleEvent[];
  /** The Google events are the Hollowmere demo calendar. */
  googleDemo?: boolean;
  guilds?: Readonly<Record<string, GuildInfo>>;
}

export function buildEntries(s: EntrySources): Entry[] {
  const out: Entry[] = [];
  const seen = new Set<string>();
  const add = (e: Entry) => {
    if (seen.has(e.key)) return;
    seen.add(e.key);
    out.push(e);
  };
  for (const e of s.events) add(rrEntry(e, s.guilds));
  for (const i of s.items) add(itemEntry(i));
  for (const g of s.google) add(googleEntry(g, s.googleDemo));
  return out.sort(byEntry);
}

/** Does the entry show on the local day starting at `day`? A moment sits on the day it falls in. */
export function onDay(e: Entry, day: number, next = addLocalDays(day, 1)): boolean {
  return e.moment ? e.start >= day && e.start < next : e.start < next && e.end > day;
}

export function entriesOnDay(entries: readonly Entry[], day: number): Entry[] {
  const next = addLocalDays(day, 1);
  return entries.filter((e) => onDay(e, day, next));
}

/** Entries between two instants (for the agenda), in order. */
export function entriesBetween(entries: readonly Entry[], from: number, to: number): Entry[] {
  return entries.filter((e) => (e.moment ? e.start >= from && e.start < to : e.start < to && e.end > from));
}

export interface Placed {
  entry: Entry;
  /** Minutes after local midnight (wall clock). */
  top: number;
  /** Minutes tall, at least `minMinutes`. */
  height: number;
  /** Side-by-side lane among overlapping entries, and how many lanes the group uses. */
  lane: number;
  lanes: number;
}

/**
 * The week view's layout for one day: each timed entry (and moment) at its wall-clock time,
 * overlapping ones side by side. Spans crossing midnight are cut at the day's edges.
 */
export function placeDay(entries: readonly Entry[], day: number, minMinutes = 20): Placed[] {
  const next = addLocalDays(day, 1);
  const boxes: { entry: Entry; top: number; bottom: number }[] = [];
  for (const e of entries) {
    if (e.allDay || !onDay(e, day, next)) continue;
    let top = e.start <= day ? 0 : minutesOfDay(e.start);
    let bottom = e.moment ? top + minMinutes : e.end >= next ? MINUTES_PER_DAY : minutesOfDay(e.end);
    if (bottom - top < minMinutes) bottom = top + minMinutes;
    if (bottom > MINUTES_PER_DAY) {
      top = Math.max(0, MINUTES_PER_DAY - (bottom - top));
      bottom = MINUTES_PER_DAY;
    }
    boxes.push({ entry: e, top, bottom });
  }
  boxes.sort((a, b) => a.top - b.top || b.bottom - a.bottom || byEntry(a.entry, b.entry));
  const out: Placed[] = [];
  let group: Placed[] = [];
  let groupEnd = -1;
  let laneEnds: number[] = [];
  const flush = () => {
    for (const p of group) p.lanes = laneEnds.length;
    group = [];
    laneEnds = [];
  };
  for (const b of boxes) {
    if (b.top >= groupEnd) flush();
    let lane = laneEnds.findIndex((end) => end <= b.top);
    if (lane < 0) lane = laneEnds.push(b.bottom) - 1;
    else laneEnds[lane] = b.bottom;
    const p: Placed = { entry: b.entry, top: b.top, height: b.bottom - b.top, lane, lanes: 1 };
    group.push(p);
    out.push(p);
    groupEnd = Math.max(groupEnd, b.bottom);
  }
  flush();
  return out;
}
