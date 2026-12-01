import type { CalendarEventInput, CalendarFeed, CalendarItem, CalendarEvent as RrEvent } from "@reporealm/shared";
import { sessionToken } from "../net/account.ts";
import { serverUrl } from "../net/connect.ts";
import { useUi } from "../store/ui.ts";
import { httpsUrl } from "./events.ts";

/**
 * The Almanac's REST client (Requirement 36.2–36.4, 36.8) for signed-in GitHub Players: the
 * session token, the Realm as `?realm=`, and nothing about Google but the id of the RepoRealm
 * calendar. Guests never call it (they keep events in this browser, see `local.ts`).
 */

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; message: string };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown, max = 2000): string | null => (typeof v === "string" ? v.slice(0, max) : null);

function who(): { realm: string; token: string } | null {
  const entry = useUi.getState().entry;
  if (entry?.kind !== "player") return null;
  const token = entry.token || sessionToken();
  return token ? { realm: entry.realmId, token } : null;
}

function messageFor(status: number, json: unknown): string {
  const m = isObj(json) && isObj(json.error) ? json.error.message : undefined;
  if (typeof m === "string" && m.trim()) return m.trim().slice(0, 200);
  if (status === 401) return "Your sign-in expired. Sign in with GitHub again.";
  if (status === 403) return "You can't change that.";
  if (status === 404) return "The Almanac isn't available on this server (404).";
  if (status === 429) return "Too many calendar requests. Try again in a minute.";
  return `The RepoRealm server answered ${status}.`;
}

async function call(method: "GET" | "POST" | "PATCH" | "DELETE" | "PUT", path: string, query: Record<string, string> = {}, body?: unknown): Promise<ApiResult<unknown>> {
  const url = serverUrl();
  if (!url) return { ok: false, status: 0, message: "No RepoRealm server is configured." };
  const me = who();
  if (!me) return { ok: false, status: 403, message: "Sign in with GitHub to keep events in RepoRealm." };
  const q = new URLSearchParams({ ...query, realm: me.realm });
  try {
    const res = await fetch(`${url}${path}?${q}`, {
      method,
      headers: { authorization: `Bearer ${me.token}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      cache: "no-store",
    });
    const json: unknown = res.status === 204 ? null : await res.json().catch(() => null);
    if (!res.ok) return { ok: false, status: res.status, message: messageFor(res.status, json) };
    return { ok: true, data: json };
  } catch {
    return { ok: false, status: 0, message: "The RepoRealm server isn't reachable." };
  }
}

/** One event from the Server, or null when it isn't readable. Only https links are kept. */
export function readEvent(v: unknown): RrEvent | null {
  if (!isObj(v)) return null;
  const id = str(v.id, 200);
  const start = num(v.start);
  const title = str(v.title, 200);
  if (!id || start === null || title === null) return null;
  if (v.scope !== "me" && v.scope !== "guild") return null;
  if (v.kind !== "event" && v.kind !== "deadline" && v.kind !== "reminder") return null;
  const end = num(v.end);
  const guildId = str(v.guildId, 100);
  const notes = str(v.notes);
  const link = httpsUrl(v.link);
  const remind = num(v.remindMinutes);
  return {
    id,
    scope: v.scope,
    ...(guildId ? { guildId } : {}),
    kind: v.kind,
    title,
    ...(notes ? { notes } : {}),
    start,
    ...(end !== null && end > start ? { end } : {}),
    allDay: v.allDay === true,
    ...(link ? { link } : {}),
    remindMinutes: remind !== null && remind >= 0 ? Math.round(remind) : null,
    createdBy: str(v.createdBy, 100) ?? "",
    createdByName: str(v.createdByName, 100) ?? "Someone",
    updatedAt: num(v.updatedAt) ?? 0,
    canEdit: v.canEdit === true,
  };
}

function readItem(v: unknown): CalendarItem | null {
  if (!isObj(v)) return null;
  const id = str(v.id, 600);
  const title = str(v.title, 200);
  const at = num(v.at);
  if (!id || title === null || at === null) return null;
  if (v.source !== "claim" && v.source !== "milestone" && v.source !== "hunt") return null;
  const repo = str(v.repo, 200);
  const url = httpsUrl(v.url);
  const detail = str(v.detail, 300);
  return { id, source: v.source, title, at, ...(repo ? { repo } : {}), ...(url ? { url } : {}), ...(detail ? { detail } : {}) };
}

/** A `CalendarFeed` from the Server, keeping only the parts that read correctly. */
export function readFeed(json: unknown, from: number, to: number): CalendarFeed | null {
  if (!isObj(json)) return null;
  const events = Array.isArray(json.events) ? json.events.flatMap((e) => readEvent(e) ?? []) : [];
  const items = Array.isArray(json.items) ? json.items.flatMap((i) => readItem(i) ?? []) : [];
  const gid = typeof json.googleCalendarId === "string" && json.googleCalendarId ? json.googleCalendarId : null;
  return { from: num(json.from) ?? from, to: num(json.to) ?? to, events, items, googleCalendarId: gid };
}

const eventOf = (data: unknown) => readEvent(isObj(data) && isObj(data.event) ? data.event : data);

export const calendarApi = {
  /** `GET /api/calendar?from&to&realm`: at most 62 days. */
  async feed(from: number, to: number): Promise<ApiResult<CalendarFeed>> {
    const r = await call("GET", "/api/calendar", { from: String(Math.round(from)), to: String(Math.round(to)) });
    if (!r.ok) return r;
    const feed = readFeed(r.data, from, to);
    return feed ? { ok: true, data: feed } : { ok: false, status: 200, message: "The server sent an unreadable calendar." };
  },
  /** `POST /api/calendar/events`; the new event when the Server returns it. */
  async create(input: CalendarEventInput): Promise<ApiResult<RrEvent | null>> {
    const r = await call("POST", "/api/calendar/events", {}, input);
    return r.ok ? { ok: true, data: eventOf(r.data) } : r;
  },
  /** `PATCH /api/calendar/events/:id` with the full body. */
  async update(id: string, input: CalendarEventInput): Promise<ApiResult<RrEvent | null>> {
    const r = await call("PATCH", `/api/calendar/events/${encodeURIComponent(id)}`, {}, input);
    return r.ok ? { ok: true, data: eventOf(r.data) } : r;
  },
  async remove(id: string): Promise<ApiResult<null>> {
    const r = await call("DELETE", `/api/calendar/events/${encodeURIComponent(id)}`);
    return r.ok || r.status === 404 ? { ok: true, data: null } : r;
  },
  /** `PUT /api/calendar/google`: the only Google fact the Server keeps. */
  async setGoogleCalendar(calendarId: string | null): Promise<ApiResult<null>> {
    const r = await call("PUT", "/api/calendar/google", {}, { calendarId });
    return r.ok ? { ok: true, data: null } : r;
  },
};

/** A failed call as a toast, e.g. "Couldn't save: You can't change that." */
export function toastFailure(what: string, r: { message: string }): void {
  useUi.getState().toast(`${what}: ${r.message}`, "calendar");
}
