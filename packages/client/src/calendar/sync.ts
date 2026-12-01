import { CALENDAR_MAX_RANGE_MS, type CalendarFeed, type CalendarItem, type CalendarEvent as RrEvent } from "@reporealm/shared";
import { addLocalDays, allDayKey, DAY, localIso, MIN, startOfLocalDay } from "./dates.ts";
import { httpsUrl } from "./events.ts";

/**
 * One-way sync from RepoRealm to a "RepoRealm" calendar in the Player's Google account
 * (Requirement 36.7–36.8), straight from the browser with the Player's own token
 * (`calendar.app.created`: only calendars this app made). Every RepoRealm event the Player can
 * see and every Claim and milestone deadline becomes one Google event whose id is derived from
 * the RepoRealm id, so a sync can run any number of times. Changes made in Google to that
 * calendar are replaced on the next sync; the Player's other calendars are never touched.
 *
 * How items map (all times in the viewer's time zone):
 * - an event with start and end: a timed Google event (`dateTime` with the viewer's offset and `timeZone`);
 * - an all-day event: `date` to the day after its last day (Google's end date is exclusive);
 * - a deadline, a reminder, a Claim's expiry, or a milestone's due time: a 15-minute block starting
 *   at that moment ("Due: …", "Reminder: …", "Claim lapses: …", "Milestone due: …"), shown as free;
 *   an all-day deadline or reminder is an all-day Google event on its date.
 */

const API = "https://www.googleapis.com/calendar/v3";
export const SYNC_CALENDAR = { summary: "RepoRealm", description: "Events and deadlines from RepoRealm" } as const;
/** A synced deadline, reminder, or item lasts this long in Google. */
export const MOMENT_MS = 15 * MIN;
/** Sync runs at most this often on a timer while the tab is visible (and after every change). */
export const SYNC_EVERY_MS = 5 * 60_000;
/** At most this many writes per run; the rest wait for the next one. */
export const MAX_WRITES = 200;
const MAX_PAGES = 4;
const FOOTER = "From RepoRealm. Edits made here are replaced on the next sync.";

/* ---------------- Event ids ---------------- */

const B32HEX = "0123456789abcdefghijklmnopqrstuv";

/** RFC 4648 base32hex, lowercase and unpadded: the characters Google allows in event ids. */
export function base32hex(bytes: Uint8Array): string {
  let out = "";
  let bits = 0;
  let value = 0;
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32HEX[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  if (bits > 0) out += B32HEX[(value << (5 - bits)) & 31];
  return out;
}

function fnv(s: string, seed: number): string {
  let h = seed >>> 0;
  for (let k = 0; k < s.length; k++) {
    h ^= s.charCodeAt(k);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/**
 * The Google event id of a RepoRealm event or item: base32hex of "rr" + its id (5 to 1024
 * characters of [a-v0-9]). Ids too long for that are hashed first ("rr~" + 128 bits).
 */
export function googleEventId(id: string): string {
  const bytes = new TextEncoder().encode(`rr${id}`);
  if (bytes.length <= 600) return base32hex(bytes);
  const hash = fnv(id, 0x811c9dc5) + fnv(id, 0x9747b28c) + fnv(id, 0x2b8e3f1d) + fnv(`${id.length}:${id}`, 0x5bd1e995);
  return base32hex(new TextEncoder().encode(`rr~${hash}`));
}

/* ---------------- Mapping ---------------- */

export interface GTime {
  date?: string;
  dateTime?: string;
  timeZone?: string;
}

export interface GoogleBody {
  id: string;
  summary: string;
  description: string;
  start: GTime;
  end: GTime;
  transparency: "opaque" | "transparent";
  status: "confirmed";
  reminders: { useDefault: false; overrides: { method: "popup"; minutes: number }[] };
  extendedProperties: { private: { rr: "1"; rrh: string } };
}

const timed = (t: number, zone: string): GTime => ({ dateTime: localIso(t), timeZone: zone });

function body(id: string, summary: string, lines: (string | null | undefined)[], start: GTime, end: GTime, transparent: boolean, remind: number | null): GoogleBody {
  const description = [...lines.filter((l): l is string => !!l && l.trim() !== "").map((l) => l.trim()), FOOTER].join("\n\n");
  const b: Omit<GoogleBody, "extendedProperties"> = {
    id,
    summary: summary.slice(0, 200),
    description,
    start,
    end,
    transparency: transparent ? "transparent" : "opaque",
    status: "confirmed",
    reminders: { useDefault: false, overrides: remind === null ? [] : [{ method: "popup", minutes: remind }] },
  };
  return { ...b, extendedProperties: { private: { rr: "1", rrh: fnv(JSON.stringify(b), 0x811c9dc5) } } };
}

/** A RepoRealm event as its Google copy. `guildName` names a Guild event's Guild. */
export function eventBody(e: RrEvent, zone: string, guildName?: string): GoogleBody {
  const id = googleEventId(e.id);
  const who = e.scope === "guild" ? `${guildName ?? e.guildId ?? "Guild"} Guild event, added by ${e.createdByName}` : "Your RepoRealm event";
  const lines = [e.notes, httpsUrl(e.link), who];
  const remind = e.remindMinutes;
  if (e.allDay) {
    const last = e.kind === "event" && e.end !== undefined && e.end > e.start ? e.end : e.start + DAY;
    // Stored all-day dates are UTC midnights; Google wants the dates themselves.
    const end = Math.max(last, e.start + DAY);
    const prefix = e.kind === "deadline" ? "Due: " : e.kind === "reminder" ? "Reminder: " : "";
    return body(id, prefix + e.title, lines, { date: allDayKey(e.start) }, { date: allDayKey(end) }, e.kind !== "event", remind);
  }
  if (e.kind === "event") {
    const end = e.end !== undefined && e.end > e.start ? e.end : e.start + 30 * MIN;
    return body(id, e.title, lines, timed(e.start, zone), timed(end, zone), false, remind);
  }
  // A deadline also gets the 5-minute warning the Almanac shows, unless it has its own reminder.
  const warn = remind ?? (e.kind === "deadline" ? 5 : null);
  return body(id, `${e.kind === "deadline" ? "Due" : "Reminder"}: ${e.title}`, lines, timed(e.start, zone), timed(e.start + MOMENT_MS, zone), true, warn);
}

/** A Claim's expiry or a milestone's due time as its Google copy (hunts aren't synced). */
export function itemBody(i: CalendarItem, zone: string): GoogleBody {
  const label = i.source === "claim" ? "Claim lapses" : i.source === "milestone" ? "Milestone due" : "Ends";
  return body(googleEventId(i.id), `${label}: ${i.title}`, [i.detail, i.repo ? `Repository: ${i.repo}` : null, httpsUrl(i.url)], timed(i.at, zone), timed(i.at + MOMENT_MS, zone), true, 5);
}

/** Everything that should be in the RepoRealm calendar for a feed. */
export function desiredBodies(feed: Pick<CalendarFeed, "events" | "items">, zone: string, guildNames: Readonly<Record<string, string>> = {}): GoogleBody[] {
  const out = new Map<string, GoogleBody>();
  for (const e of feed.events) out.set(googleEventId(e.id), eventBody(e, zone, e.guildId ? guildNames[e.guildId] : undefined));
  for (const i of feed.items) if (i.source === "claim" || i.source === "milestone") out.set(googleEventId(i.id), itemBody(i, zone));
  return [...out.values()];
}

/* ---------------- Planning ---------------- */

/** An event in the RepoRealm calendar as `events.list` returns it. */
export interface GoogleExisting {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  transparency?: string;
  start?: GTime;
  end?: GTime;
  extendedProperties?: { private?: Record<string, string> };
}

export interface SyncPlan {
  insert: GoogleBody[];
  update: GoogleBody[];
  remove: string[];
  unchanged: number;
}

function sameTime(a: GTime | undefined, b: GTime | undefined): boolean {
  if (!a || !b) return false;
  if (a.date !== undefined || b.date !== undefined) return a.date === b.date && a.dateTime === undefined && b.dateTime === undefined;
  if (a.dateTime === undefined || b.dateTime === undefined) return false;
  return Date.parse(a.dateTime) === Date.parse(b.dateTime);
}

const text = (s: string | undefined) => (s ?? "").replace(/\r\n/g, "\n").trim();

/** Whether Google's copy still matches (someone may have edited it in Google). */
export function matches(want: GoogleBody, have: GoogleExisting): boolean {
  return (
    have.status !== "cancelled" &&
    text(have.summary) === text(want.summary) &&
    text(have.description) === text(want.description) &&
    (have.transparency ?? "opaque") === want.transparency &&
    sameTime(have.start, want.start) &&
    sameTime(have.end, want.end) &&
    have.extendedProperties?.private?.rrh === want.extendedProperties.private.rrh
  );
}

/**
 * Inserts for new ids, updates for copies that differ (or were deleted in Google), and deletes
 * for our events (`rr=1`) that RepoRealm no longer has. Pure: same input, same plan.
 */
export function planSync(desired: readonly GoogleBody[], existing: readonly GoogleExisting[]): SyncPlan {
  const have = new Map(existing.map((e) => [e.id, e]));
  const want = new Set(desired.map((d) => d.id));
  const plan: SyncPlan = { insert: [], update: [], remove: [], unchanged: 0 };
  for (const d of desired) {
    const e = have.get(d.id);
    if (!e) plan.insert.push(d);
    else if (!matches(d, e)) plan.update.push(d);
    else plan.unchanged++;
  }
  for (const e of existing) if (!want.has(e.id) && e.status !== "cancelled" && e.extendedProperties?.private?.rr === "1") plan.remove.push(e.id);
  return plan;
}

/** The span a sync covers: a week back and the rest of the Server's 62-day limit ahead. */
export function syncWindow(now: number): { from: number; to: number } {
  const from = addLocalDays(startOfLocalDay(now), -7);
  return { from, to: from + CALENDAR_MAX_RANGE_MS };
}

/* ---------------- Running ---------------- */

export type ApiAnswer<T> = { ok: true; data: T } | { ok: false; status: number; message: string };

export interface SyncDeps {
  /** The Google access token (with `calendar.app.created`), or null. */
  token: () => string | null;
  /** `GET /api/calendar` for the sync window. */
  feed: (from: number, to: number) => Promise<ApiAnswer<CalendarFeed>>;
  /** `PUT /api/calendar/google`. */
  saveCalendarId: (calendarId: string) => Promise<ApiAnswer<unknown>>;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  now: () => number;
  zone: string;
  guildNames: () => Readonly<Record<string, string>>;
}

/** What one browser session remembers between runs. */
export interface SyncMemory {
  /** The calendar this session made, until the Server has its id. */
  calendarId: string | null;
  /** The Server doesn't know `calendarId` yet: tell it again. */
  unsaved: boolean;
  /**
   * A missing calendar was replaced in this visit. Only once: two devices signed in to different
   * Google accounts would otherwise keep replacing each other's calendar.
   */
  replaced: boolean;
}

export const freshMemory = (): SyncMemory => ({ calendarId: null, unsaved: false, replaced: false });

export type SyncOutcome =
  | { ok: true; calendarId: string; inserted: number; updated: number; deleted: number; total: number; more: boolean }
  | { ok: false; reason: "expired" | "consent" | "backoff" | "server" | "error"; message: string; retryAfterMs?: number };

type Kind = "ok" | "expired" | "gone" | "conflict" | "rate" | "consent" | "error";

interface Answer {
  status: number;
  kind: Kind;
  json: unknown;
  retryAfterMs?: number;
}

const RATE_REASONS = new Set(["rateLimitExceeded", "userRateLimitExceeded", "quotaExceeded", "dailyLimitExceeded"]);

function classify(status: number, json: unknown): Kind {
  if (status >= 200 && status < 300) return "ok";
  if (status === 401) return "expired";
  if (status === 404 || status === 410) return "gone";
  if (status === 409) return "conflict";
  if (status === 429 || status >= 500) return "rate";
  if (status === 403) {
    const err = (json as { error?: { status?: string; errors?: { reason?: string }[] } } | null)?.error;
    const reasons = (err?.errors ?? []).map((e) => e.reason ?? "");
    if (reasons.some((r) => RATE_REASONS.has(r))) return "rate";
    if (reasons.includes("insufficientPermissions") || err?.status === "PERMISSION_DENIED") return "consent";
    return "rate";
  }
  return "error";
}

async function call(deps: SyncDeps, token: string, method: string, path: string, payload?: unknown): Promise<Answer> {
  let res: Response;
  try {
    res = await deps.fetch(`${API}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(payload !== undefined ? { "Content-Type": "application/json" } : {}) },
      ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}),
      cache: "no-store",
    });
  } catch {
    return { status: 0, kind: "rate", json: null };
  }
  const json: unknown = res.status === 204 ? null : await res.json().catch(() => null);
  const retry = Number(res.headers.get("retry-after"));
  return { status: res.status, kind: classify(res.status, json), json, ...(Number.isFinite(retry) && retry > 0 ? { retryAfterMs: retry * 1000 } : {}) };
}

const enc = encodeURIComponent;

async function createCalendar(deps: SyncDeps, token: string): Promise<Answer & { id?: string }> {
  const a = await call(deps, token, "POST", "/calendars", { ...SYNC_CALENDAR, timeZone: deps.zone });
  const id = (a.json as { id?: unknown } | null)?.id;
  return typeof id === "string" && a.kind === "ok" ? { ...a, id } : { ...a, kind: a.kind === "ok" ? "error" : a.kind };
}

async function listOurs(deps: SyncDeps, token: string, calendarId: string, from: number, to: number): Promise<{ ok: true; items: GoogleExisting[] } | { ok: false; answer: Answer }> {
  const items: GoogleExisting[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const q = new URLSearchParams({
      privateExtendedProperty: "rr=1",
      showDeleted: "true",
      singleEvents: "true",
      maxResults: "2500",
      timeMin: new Date(from).toISOString(),
      timeMax: new Date(to).toISOString(),
      fields: "items(id,status,summary,description,transparency,start,end,extendedProperties),nextPageToken",
      ...(pageToken ? { pageToken } : {}),
    });
    const a = await call(deps, token, "GET", `/calendars/${enc(calendarId)}/events?${q}`);
    if (a.kind !== "ok") return { ok: false, answer: a };
    const json = a.json as { items?: unknown; nextPageToken?: unknown } | null;
    for (const it of Array.isArray(json?.items) ? json.items : []) if (it && typeof (it as GoogleExisting).id === "string") items.push(it as GoogleExisting);
    pageToken = typeof json?.nextPageToken === "string" ? json.nextPageToken : undefined;
    if (!pageToken) break;
  }
  return { ok: true, items };
}

function failed(a: Answer, what: string): SyncOutcome {
  switch (a.kind) {
    case "expired":
      return { ok: false, reason: "expired", message: "Your Google sign-in expired. Reconnect to keep syncing." };
    case "consent":
      return { ok: false, reason: "consent", message: "Google didn't let RepoRealm manage its calendar. Turn sync off and on again to allow it." };
    case "rate":
      return { ok: false, reason: "backoff", message: a.status ? `Google asked RepoRealm to slow down (${a.status}). Sync will try again shortly.` : "Google Calendar isn't reachable right now. Sync will try again shortly.", ...(a.retryAfterMs ? { retryAfterMs: a.retryAfterMs } : {}) };
    default:
      return { ok: false, reason: "error", message: `Google Calendar answered ${a.status || "nothing"} while ${what}.` };
  }
}

/**
 * One sync: read the window from RepoRealm, make the "RepoRealm" calendar if there is none (and
 * tell the Server its id), then insert, update, and delete until Google's copy matches.
 */
export async function runSync(deps: SyncDeps, memory: SyncMemory): Promise<SyncOutcome> {
  const token = deps.token();
  if (!token) return { ok: false, reason: "expired", message: "Connect Google Calendar to sync." };
  const { from, to } = syncWindow(deps.now());
  const feed = await deps.feed(from, to);
  if (!feed.ok) return { ok: false, reason: "server", message: feed.message };

  let calendarId = feed.data.googleCalendarId ?? memory.calendarId;
  if (feed.data.googleCalendarId && feed.data.googleCalendarId !== memory.calendarId) {
    // Another device (or an earlier visit) made it: use that one.
    memory.calendarId = feed.data.googleCalendarId;
    memory.unsaved = false;
  }
  const remake = async (): Promise<SyncOutcome | null> => {
    const made = await createCalendar(deps, token);
    if (!made.id) return failed(made, "making the RepoRealm calendar");
    calendarId = made.id;
    memory.calendarId = made.id;
    memory.unsaved = true;
    return null;
  };
  if (!calendarId) {
    const bad = await remake();
    if (bad) return bad;
  }
  let listed = await listOurs(deps, token, calendarId!, from, to);
  if (!listed.ok && listed.answer.kind === "gone") {
    if (memory.replaced) return { ok: false, reason: "error", message: "The RepoRealm calendar is missing from this Google account. Reload RepoRealm to make a new one." };
    // The Player deleted the calendar in Google: make a new one (once per visit).
    memory.replaced = true;
    const bad = await remake();
    if (bad) return bad;
    listed = { ok: true, items: [] };
  }
  if (memory.unsaved && memory.calendarId) {
    const saved = await deps.saveCalendarId(memory.calendarId);
    if (saved.ok) memory.unsaved = false;
  }
  if (!listed.ok) return failed(listed.answer, "reading the RepoRealm calendar");

  const want = desiredBodies(feed.data, deps.zone, deps.guildNames());
  const plan = planSync(want, listed.items);
  const cal = `/calendars/${enc(calendarId!)}/events`;
  let writes = 0;
  const counts = { inserted: 0, updated: 0, deleted: 0 };
  const put = (b: GoogleBody) => call(deps, token, "PUT", `${cal}/${enc(b.id)}`, b);
  const post = (b: GoogleBody) => call(deps, token, "POST", cal, b);
  for (const b of plan.insert) {
    if (writes++ >= MAX_WRITES) break;
    let a = await post(b);
    // The id exists already (a copy outside the window, or one deleted in Google): replace it.
    if (a.kind === "conflict") a = await put(b);
    if (a.kind !== "ok") return failed(a, "adding an event");
    counts.inserted++;
  }
  for (const b of plan.update) {
    if (writes++ >= MAX_WRITES) break;
    let a = await put(b);
    if (a.kind === "gone") a = await post(b);
    if (a.kind !== "ok") return failed(a, "updating an event");
    counts.updated++;
  }
  for (const id of plan.remove) {
    if (writes++ >= MAX_WRITES) break;
    const a = await call(deps, token, "DELETE", `${cal}/${enc(id)}`);
    if (a.kind !== "ok" && a.kind !== "gone") return failed(a, "removing an event");
    counts.deleted++;
  }
  return { ok: true, calendarId: calendarId!, ...counts, total: want.length, more: writes > MAX_WRITES };
}

/** The wait before the next try after `failures` failures in a row: 1, 2, 4 … minutes, at most 30. */
export function backoffMs(failures: number, retryAfterMs = 0): number {
  return Math.max(retryAfterMs, Math.min(30 * 60_000, 60_000 * 2 ** Math.max(0, failures - 1)));
}
