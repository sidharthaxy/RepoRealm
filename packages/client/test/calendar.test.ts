import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { demoAgenda } from "../src/calendar/demo.ts";
import { addLocalDays, agendaWindow, eventsUrl, fetchAgenda, httpsUrl, normalizeEvents, startOfLocalDay, type CalendarEvent } from "../src/calendar/events.ts";
import { FOCUS_IDLE, focusStep, type FocusMemory } from "../src/calendar/focus.ts";
import { DEFAULT_CALENDAR, parseCalendarPrefs } from "../src/calendar/prefs.ts";
import { dueReminders, reminderKey, reminderText } from "../src/calendar/reminders.ts";

/** Tasks 53.1–53.2: Google Calendar events, the demo calendar, reminders, and Focus-time sealing (Requirement 36). */

const MIN = 60_000;
const fixture: unknown = JSON.parse(readFileSync(new URL("./fixtures/calendar-events.json", import.meta.url), "utf8"));
const hhmm = (t: number) => {
  const d = new Date(t);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};

describe("Google Calendar events", () => {
  const events = normalizeEvents(fixture);
  const byId = new Map(events.map((e) => [e.id, e]));

  it("drops cancelled events, declined invitations, working locations, and unreadable items", () => {
    expect([...byId.keys()].sort()).toEqual(["dentist", "focus_1530", "kiroween_judging", "lunch_tavern", "standup_20261201T100000Z", "vendor_sync"]);
    for (let k = 1; k < events.length; k++) expect(events[k]!.start).toBeGreaterThanOrEqual(events[k - 1]!.start);
  });

  it("keeps only what the Almanac shows", () => {
    expect(byId.get("standup_20261201T100000Z")).toEqual({
      id: "standup_20261201T100000Z",
      title: "Stand-up",
      start: Date.parse("2026-12-01T10:00:00Z"),
      end: Date.parse("2026-12-01T10:15:00Z"),
      allDay: false,
      htmlLink: "https://www.google.com/calendar/event?eid=c3RhbmR1cF8yMDI2MTIwMVQxMDAwMDBa",
      joinUrl: "https://meet.google.com/abc-defg-hij",
      kind: "default",
      free: false,
    });
  });

  it("reads all-day events as local midnight to midnight", () => {
    expect(byId.get("kiroween_judging")).toMatchObject({ allDay: true, start: new Date(2026, 11, 3).getTime(), end: new Date(2026, 11, 4).getTime(), free: true });
  });

  it("knows Focus time and out of office, with Google's names when untitled", () => {
    expect(byId.get("focus_1530")).toMatchObject({ kind: "focusTime", title: "Focus time", start: Date.parse("2026-12-01T15:30:00Z"), end: Date.parse("2026-12-01T17:00:00Z") });
    expect(byId.get("dentist")).toMatchObject({ kind: "outOfOffice", title: "Dentist" });
  });

  it("takes the join link from the conference's video entry point, https only", () => {
    expect(byId.get("vendor_sync")).toMatchObject({ joinUrl: "https://hollowmere.zoom.us/j/123456789", start: Date.parse("2026-12-01T21:00:00Z") });
    // A javascript: event link and a plain-http meeting link are dropped; "transparent" means free.
    expect(byId.get("lunch_tavern")).toMatchObject({ title: "Lunch at the Tavern", htmlLink: null, joinUrl: null, free: true });
    expect(httpsUrl("https://calendar.google.com/x")).toBe("https://calendar.google.com/x");
    for (const bad of ["http://x.test", "javascript:alert(1)", "data:text/html,hi", "not a url", "", 7, null]) expect(httpsUrl(bad)).toBeNull();
  });

  it("survives junk", () => {
    expect(normalizeEvents(null)).toEqual([]);
    expect(normalizeEvents({ items: "nope" })).toEqual([]);
    expect(normalizeEvents({ items: [null, 4, { id: "" }, { id: "x", start: { dateTime: "never" } }] })).toEqual([]);
    const many = { items: Array.from({ length: 150 }, (_, k) => ({ id: `e${k}`, start: { dateTime: new Date(Date.UTC(2026, 11, 1, 0, k)).toISOString() } })) };
    expect(normalizeEvents(many)).toHaveLength(100);
  });

  it("asks for the primary calendar's week, recurring events expanded, without descriptions or locations", () => {
    const now = new Date(2026, 11, 1, 9, 30).getTime();
    const u = new URL(eventsUrl(now));
    expect(`${u.origin}${u.pathname}`).toBe("https://www.googleapis.com/calendar/v3/calendars/primary/events");
    expect(u.searchParams.get("singleEvents")).toBe("true");
    expect(u.searchParams.get("orderBy")).toBe("startTime");
    expect(u.searchParams.get("maxResults")).toBe("100");
    expect(Date.parse(u.searchParams.get("timeMin")!)).toBe(new Date(2026, 11, 1).getTime());
    expect(Date.parse(u.searchParams.get("timeMax")!)).toBe(new Date(2026, 11, 8).getTime());
    expect(u.searchParams.get("fields")).not.toMatch(/description|location|email|displayName/);
  });

  it("reports a 401 as an expired sign-in", async () => {
    const now = Date.parse("2026-12-01T09:00:00Z");
    const auth: (string | null)[] = [];
    const answer = (status: number, body?: unknown) => async (_url: string, init: RequestInit) => {
      auth.push(new Headers(init.headers).get("authorization"));
      return new Response(body === undefined ? null : JSON.stringify(body), { status });
    };
    expect(await fetchAgenda("tok", now, answer(401))).toMatchObject({ ok: false, expired: true });
    expect(await fetchAgenda("tok", now, answer(403, { error: { code: 403 } }))).toMatchObject({ ok: false, expired: false });
    expect(await fetchAgenda("tok", now, () => Promise.reject(new TypeError("offline")))).toMatchObject({ ok: false, expired: false });
    const ok = await fetchAgenda("tok", now, answer(200, fixture));
    expect(ok.ok && ok.events.map((e) => e.id)).toEqual(events.map((e) => e.id));
    expect(auth).toEqual(["Bearer tok", "Bearer tok", "Bearer tok"]);
  });
});

const T = new Date(2026, 11, 1, 10, 0).getTime();
const ev = (p: Partial<CalendarEvent> = {}): CalendarEvent => ({ id: "standup", title: "Stand-up", start: T, end: T + 15 * MIN, allDay: false, htmlLink: null, joinUrl: null, kind: "default", free: false, ...p });

describe("reminders", () => {
  it("reminds once, from 5 minutes before the start until it starts", () => {
    const e = ev();
    const none = new Set<string>();
    expect(dueReminders([e], T - 5 * MIN - 1000, none)).toEqual([]);
    expect(dueReminders([e], T - 5 * MIN, none)).toEqual([e]);
    expect(dueReminders([e], T - 20_000, none)).toEqual([e]);
    expect(dueReminders([e], T, none)).toEqual([]);
    expect(dueReminders([e], T - MIN, new Set([reminderKey(e)]))).toEqual([]);
    // Moved half an hour later: a new reminder.
    const moved = { ...e, start: T + 30 * MIN, end: T + 45 * MIN };
    expect(dueReminders([moved], T + 26 * MIN, new Set([reminderKey(e)]))).toEqual([moved]);
  });

  it("skips all-day and free events", () => {
    expect(dueReminders([ev({ allDay: true }), ev({ id: "lunch", free: true })], T - 2 * MIN, new Set())).toEqual([]);
    expect(dueReminders([ev({ id: "focus", kind: "focusTime" })], T - 2 * MIN, new Set())).toHaveLength(1);
  });

  it("says when, and points to the Almanac for the join link", () => {
    expect(reminderText(ev(), T - 5 * MIN)).toBe("Stand-up starts in 5 minutes");
    expect(reminderText(ev({ joinUrl: "https://meet.google.com/abc-defg-hij" }), T - 50_000)).toBe("Stand-up starts in 1 minute. Join from the Almanac (K)");
    expect(reminderText(ev(), T - 4 * MIN, true)).toBe("Demo calendar: Stand-up starts in 4 minutes");
  });
});

describe("Focus-time sealing", () => {
  const focusAt = (id: string, from: number, to: number) => ev({ id, title: "Focus time", kind: "focusTime", start: from, end: to });
  const f = focusAt("focus", T, T + 90 * MIN);
  /** Run steps in order; returns each action. */
  const run = (events: CalendarEvent[], steps: { at: number; sealed: boolean; enabled?: boolean }[]) => {
    let memory: FocusMemory = FOCUS_IDLE;
    return steps.map(({ at, sealed, enabled = true }) => {
      const step = focusStep({ enabled, events, now: at, sealed, memory });
      memory = step.memory;
      return step.action;
    });
  };

  it("seals when Focus time starts and unseals when it ends", () => {
    expect(run([f], [{ at: T - MIN, sealed: false }, { at: T, sealed: false }, { at: T + 30 * MIN, sealed: true }, { at: T + 90 * MIN, sealed: true }, { at: T + 91 * MIN, sealed: false }])).toEqual([null, "seal", null, "unseal", null]);
    expect(focusStep({ enabled: true, events: [f], now: T + MIN, sealed: false, memory: FOCUS_IDLE }).event).toBe(f);
  });

  it("leaves a Player who sealed manually alone, during and after", () => {
    expect(run([f], [{ at: T, sealed: true }, { at: T + 30 * MIN, sealed: true }, { at: T + 90 * MIN, sealed: true }])).toEqual([null, null, null]);
  });

  it("doesn't seal again a Player who left early", () => {
    expect(run([f], [{ at: T, sealed: false }, { at: T + 10 * MIN, sealed: false }, { at: T + 20 * MIN, sealed: false }, { at: T + 90 * MIN, sealed: false }])).toEqual(["seal", null, null, null]);
  });

  it("keeps the seal across back-to-back Focus time", () => {
    const next = focusAt("focus-2", T + 90 * MIN, T + 120 * MIN);
    expect(run([f, next], [{ at: T, sealed: false }, { at: T + 90 * MIN, sealed: true }, { at: T + 100 * MIN, sealed: true }, { at: T + 120 * MIN, sealed: true }])).toEqual(["seal", null, null, "unseal"]);
  });

  it("does nothing while switched off, and lifts its own seal when switched off", () => {
    expect(run([f], [{ at: T, sealed: false, enabled: false }, { at: T + MIN, sealed: false, enabled: false }])).toEqual([null, null]);
    expect(run([f], [{ at: T, sealed: false }, { at: T + MIN, sealed: true, enabled: false }])).toEqual(["seal", "unseal"]);
  });

  it("ignores events that aren't Focus time", () => {
    expect(run([ev({ end: T + 90 * MIN })], [{ at: T + MIN, sealed: false }])).toEqual([null]);
  });
});

describe("the Hollowmere demo calendar", () => {
  const morning = new Date(2026, 11, 1, 8, 5).getTime();

  it("is the same week whenever you look on a given day", () => {
    expect(demoAgenda(morning)).toEqual(demoAgenda(new Date(2026, 11, 1, 22, 40).getTime()));
    expect(demoAgenda(morning)).toEqual(demoAgenda(morning));
  });

  it("puts today's agenda at the viewer's local times", () => {
    const today = demoAgenda(morning).filter((e) => startOfLocalDay(e.start) === new Date(2026, 11, 1).getTime());
    expect(today.map((e) => [e.title, hhmm(e.start)])).toEqual([
      ["Stand-up", "10:00"],
      ["Pairing on the tokens Ghost", "11:30"],
      ["Lunch at the Tavern", "13:00"],
      ["Lich post-mortem", "14:30"],
      ["Focus time", "15:30"],
      ["Kiroween demo rehearsal", "18:00"],
    ]);
    const focus = today.find((e) => e.kind === "focusTime")!;
    expect(hhmm(focus.end)).toBe("17:00");
  });

  it("fills the rest of the week with unique ids and https links", () => {
    const all = demoAgenda(morning);
    const { from, to } = agendaWindow(morning);
    expect(new Set(all.map((e) => startOfLocalDay(e.start))).size).toBeGreaterThanOrEqual(4);
    for (const e of all) {
      expect(e.start).toBeGreaterThanOrEqual(from);
      expect(e.start).toBeLessThan(to);
      expect(e.htmlLink).toMatch(/^https:\/\//);
      if (e.joinUrl) expect(e.joinUrl).toMatch(/^https:\/\//);
    }
    expect(new Set(all.map((e) => e.id)).size).toBe(all.length);
    expect(all.some((e) => e.allDay)).toBe(true);
  });

  it("moves with the viewer's date", () => {
    const a = demoAgenda(new Date(2026, 11, 31, 12).getTime());
    const b = demoAgenda(new Date(2027, 0, 1, 12).getTime());
    expect(b.map((e) => e.title)).toEqual(a.map((e) => e.title));
    expect(startOfLocalDay(b[0]!.start)).toBe(addLocalDays(startOfLocalDay(a[0]!.start), 1));
    expect(b[0]!.id).not.toBe(a[0]!.id);
  });

  it("reminds Guests of demo meetings, never the free lunch, and seals for its Focus time", () => {
    const at = (h: number, m: number) => new Date(2026, 11, 1, h, m).getTime();
    expect(dueReminders(demoAgenda(morning), at(9, 56), new Set()).map((e) => e.title)).toEqual(["Stand-up"]);
    expect(dueReminders(demoAgenda(morning), at(12, 57), new Set())).toEqual([]);
    expect(focusStep({ enabled: true, events: demoAgenda(morning), now: at(15, 30), sealed: false, memory: FOCUS_IDLE }).action).toBe("seal");
  });
});

describe("calendar settings", () => {
  it("defaults to reminders on, sealing, sharing, and Google sync off, and reads only its four switches", () => {
    expect(DEFAULT_CALENDAR).toEqual({ calendarReminders: true, focusSeal: false, shareBusy: false, googleSync: false });
    expect(parseCalendarPrefs(null)).toEqual(DEFAULT_CALENDAR);
    expect(parseCalendarPrefs("{oops")).toEqual(DEFAULT_CALENDAR);
    expect(parseCalendarPrefs(JSON.stringify({ calendarReminders: false, focusSeal: true, shareBusy: "yes", googleSync: true, token: "secret" }))).toEqual({ calendarReminders: false, focusSeal: true, shareBusy: false, googleSync: true });
  });
});
