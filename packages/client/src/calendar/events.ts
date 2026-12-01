/**
 * Google Calendar events for the Almanac (Requirement 36.2–36.3). The browser reads them
 * straight from Google with the Player's own token; nothing here goes to the RepoRealm Server.
 * Only the fields the Almanac shows are requested, and only those are kept.
 */

export type CalendarEventKind = "default" | "focusTime" | "outOfOffice";

export interface CalendarEvent {
  id: string;
  title: string;
  /** Epoch ms. All-day events run from local midnight to local midnight. */
  start: number;
  end: number;
  allDay: boolean;
  /** The event in Google Calendar (https only). */
  htmlLink: string | null;
  /** Its video meeting: `hangoutLink`, or the conference's video entry point (https only). */
  joinUrl: string | null;
  kind: CalendarEventKind;
  /** Shown as "free" in Google (transparency `transparent`): it doesn't block time. */
  free: boolean;
}

/** The Almanac's week: today 00:00 to seven days later, local time. */
export const AGENDA_DAYS = 7;
/** A connected calendar is read again this often while the tab is visible. */
export const REFRESH_MS = 5 * 60_000;
export const MAX_EVENTS = 100;

const EVENTS_URL = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
/** Descriptions, locations, and other attendees are never even downloaded. */
const FIELDS = "items(id,status,summary,start,end,htmlLink,hangoutLink,eventType,transparency,attendees(self,responseStatus),conferenceData/entryPoints(entryPointType,uri))";
const TITLE_MAX = 200;
const DEFAULT_TITLE: Record<CalendarEventKind, string> = { default: "(No title)", focusTime: "Focus time", outOfOffice: "Out of office" };

export function startOfLocalDay(t: number): number {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** `n` calendar days after a local midnight (daylight-saving days are 23 or 25 hours long). */
export function addLocalDays(dayStart: number, n: number): number {
  const d = new Date(dayStart);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
}

export function agendaWindow(now: number): { from: number; to: number } {
  const from = startOfLocalDay(now);
  return { from, to: addLocalDays(from, AGENDA_DAYS) };
}

/** A window longer than a week (the Almanac's month) may hold this many events. */
export const MAX_RANGE_EVENTS = 250;

/**
 * `events.list` on the primary calendar, recurring events expanded: the week from `now`, or
 * `range` (the period the Almanac shows).
 */
export function eventsUrl(now: number, range?: { from: number; to: number }): string {
  const { from, to } = range ?? agendaWindow(now);
  const q = new URLSearchParams({
    timeMin: new Date(from).toISOString(),
    timeMax: new Date(to).toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: String(range ? MAX_RANGE_EVENTS : MAX_EVENTS),
    // With more attendees than this, Google returns only the Player's own entry.
    maxAttendees: "1",
    fields: FIELDS,
  });
  return `${EVENTS_URL}?${q}`;
}

export const refreshDue = (lastAttempt: number | null, now: number) => lastAttempt === null || now - lastAttempt >= REFRESH_MS;

export type AgendaResult = { ok: true; events: CalendarEvent[] } | { ok: false; expired: boolean; message: string };

/** Read the week (or `range`) from Google. A 401 means the token expired (or was revoked). */
export async function fetchAgenda(token: string, now: number, get: (url: string, init: RequestInit) => Promise<Response> = (u, i) => fetch(u, i), range?: { from: number; to: number }): Promise<AgendaResult> {
  let res: Response;
  try {
    res = await get(eventsUrl(now, range), { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  } catch {
    return { ok: false, expired: false, message: "Google Calendar isn't reachable right now." };
  }
  if (res.status === 401) return { ok: false, expired: true, message: "Your Google sign-in expired." };
  if (!res.ok) {
    return { ok: false, expired: false, message: res.status === 403 ? "Google refused to share the calendar (403). Is the Calendar API enabled for this client?" : `Google Calendar answered ${res.status}.` };
  }
  const json: unknown = await res.json().catch(() => null);
  if (json === null) return { ok: false, expired: false, message: "Google Calendar sent something unreadable." };
  return { ok: true, events: normalizeEvents(json, range ? MAX_RANGE_EVENTS : MAX_EVENTS) };
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** An https URL, or null: the Almanac only links to https pages. */
export function httpsUrl(v: unknown): string | null {
  if (typeof v !== "string" || !v) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

/** A Google `start`/`end`: a date-time with an offset, or an all-day `date` read as local midnight. */
function when(v: unknown): { t: number; allDay: boolean } | null {
  if (!isObj(v)) return null;
  if (typeof v.dateTime === "string") {
    const t = Date.parse(v.dateTime);
    return Number.isFinite(t) ? { t, allDay: false } : null;
  }
  if (typeof v.date === "string") {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.date);
    if (!m) return null;
    const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
    return Number.isFinite(t) ? { t, allDay: true } : null;
  }
  return null;
}

const declinedBySelf = (attendees: unknown) => Array.isArray(attendees) && attendees.some((a) => isObj(a) && a.self === true && a.responseStatus === "declined");

function videoEntry(conference: unknown): string | null {
  if (!isObj(conference) || !Array.isArray(conference.entryPoints)) return null;
  for (const p of conference.entryPoints) {
    if (!isObj(p) || p.entryPointType !== "video") continue;
    const url = httpsUrl(p.uri);
    if (url) return url;
  }
  return null;
}

/** One `events.list` item as the Almanac keeps it, or null when it shouldn't be shown. */
export function normalizeEvent(raw: unknown): CalendarEvent | null {
  if (!isObj(raw) || typeof raw.id !== "string" || !raw.id) return null;
  // Cancelled instances, invitations the Player declined, and working-location markers (a place, not an event).
  if (raw.status === "cancelled" || declinedBySelf(raw.attendees) || raw.eventType === "workingLocation") return null;
  const start = when(raw.start);
  if (!start) return null;
  const end = when(raw.end);
  const kind: CalendarEventKind = raw.eventType === "focusTime" || raw.eventType === "outOfOffice" ? raw.eventType : "default";
  const title = typeof raw.summary === "string" ? raw.summary.replace(/\s+/g, " ").trim().slice(0, TITLE_MAX) : "";
  return {
    id: raw.id,
    title: title || DEFAULT_TITLE[kind],
    start: start.t,
    end: end && end.t > start.t ? end.t : start.allDay ? addLocalDays(start.t, 1) : start.t,
    allDay: start.allDay,
    htmlLink: httpsUrl(raw.htmlLink),
    joinUrl: httpsUrl(raw.hangoutLink) ?? videoEntry(raw.conferenceData),
    kind,
    free: raw.transparency === "transparent",
  };
}

/** Earliest first; on the same start, all-day events before timed ones. */
export const byStart = (a: CalendarEvent, b: CalendarEvent) => a.start - b.start || Number(b.allDay) - Number(a.allDay) || a.end - b.end || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** An `events.list` response body as the Almanac's events (at most `max`, each id once). */
export function normalizeEvents(json: unknown, max = MAX_EVENTS): CalendarEvent[] {
  const items = isObj(json) && Array.isArray(json.items) ? json.items : [];
  const seen = new Set<string>();
  const out: CalendarEvent[] = [];
  for (const raw of items) {
    const e = normalizeEvent(raw);
    if (!e || seen.has(e.id)) continue;
    seen.add(e.id);
    out.push(e);
    if (out.length === max) break;
  }
  return out.sort(byStart);
}

/** Events from several reads, each id once, in order. */
export function mergeEvents(lists: readonly (readonly CalendarEvent[])[]): CalendarEvent[] {
  const byId = new Map<string, CalendarEvent>();
  for (const list of lists) for (const e of list) if (!byId.has(e.id)) byId.set(e.id, e);
  return [...byId.values()].sort(byStart);
}
