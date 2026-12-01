import { CALENDAR_MAX_RANGE_MS, seeded, type CalendarFeed, type CalendarItem, type CalendarEvent as RrEvent } from "@reporealm/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addLocalDays, startOfLocalDay } from "../src/calendar/dates.ts";
import { backoffMs, base32hex, desiredBodies, eventBody, freshMemory, googleEventId, itemBody, MAX_WRITES, MOMENT_MS, planSync, runSync, syncWindow, type GoogleBody, type GoogleExisting, type SyncDeps } from "../src/calendar/sync.ts";

/**
 * Task 53.6: one-way sync into the "RepoRealm" Google calendar (Requirement 36.7–36.8). Event
 * ids, the mapping from RepoRealm to Google, the plan (inserts, updates, deletes), and whole
 * runs against a fake Google Calendar API.
 */

const MIN = 60_000;
const ZONE = "Asia/Kolkata";
const original = process.env.TZ;
beforeAll(() => {
  process.env.TZ = ZONE;
});
afterAll(() => {
  process.env.TZ = original;
});

const B32 = "0123456789abcdefghijklmnopqrstuv";
function decode(s: string): Uint8Array {
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const ch of s) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
    value &= (1 << bits) - 1;
  }
  return Uint8Array.from(out);
}

describe("Google event ids", () => {
  it("are RFC 4648 base32hex, lowercase and unpadded", () => {
    const enc = (s: string) => base32hex(new TextEncoder().encode(s));
    expect(["", "f", "fo", "foo", "foob", "fooba", "foobar"].map(enc)).toEqual(["", "co", "cpng", "cpnmu", "cpnmuog", "cpnmuoj1", "cpnmuoj1e8"]);
    const rand = seeded(7);
    for (let k = 0; k < 300; k++) {
      const bytes = Uint8Array.from({ length: Math.floor(rand() * 40) }, () => Math.floor(rand() * 256));
      expect(decode(base32hex(bytes))).toEqual(bytes);
    }
  });

  it("use only [a-v0-9], 5 to 1024 characters, the same every time, and differ for different ids", () => {
    const rand = seeded(53);
    const alphabet = "abcXYZ019-_:~ é🎃>";
    const ids = new Set<string>(["a", "b", "claim:ghost:web:src/a.test.ts > a > b", "x".repeat(599), "x".repeat(600), "x".repeat(5000), "y".repeat(5000)]);
    while (ids.size < 2000) {
      const len = rand() < 0.05 ? 600 + Math.floor(rand() * 900) : 1 + Math.floor(rand() * 60);
      ids.add(Array.from({ length: len }, () => [...alphabet][Math.floor(rand() * [...alphabet].length)]).join(""));
    }
    const seen = new Map<string, string>();
    for (const id of ids) {
      const g = googleEventId(id);
      expect(g).toMatch(/^[a-v0-9]{5,1024}$/);
      expect(googleEventId(id)).toBe(g);
      expect(seen.get(g), `${id} collides`).toBeUndefined();
      seen.set(g, id);
    }
    // Short ids are exactly base32hex of "rr" + the id.
    expect(new TextDecoder().decode(decode(googleEventId("cm4x2event")))).toBe("rrcm4x2event");
  });
});

const at = (iso: string) => Date.parse(iso);
const ev = (p: Partial<RrEvent> = {}): RrEvent => ({
  id: "evt1",
  scope: "me",
  kind: "event",
  title: "Lich post-mortem",
  start: at("2026-12-05T10:00:00+05:30"),
  end: at("2026-12-05T11:00:00+05:30"),
  allDay: false,
  remindMinutes: 15,
  createdBy: "p1",
  createdByName: "Ada Quill",
  updatedAt: 1,
  canEdit: true,
  ...p,
});

describe("RepoRealm → Google mapping", () => {
  it("maps a timed event to dateTime with the viewer's offset and time zone", () => {
    const b = eventBody(ev({ notes: "Bring the scrolls", link: "https://github.com/crypt-keepers/web/pull/7" }), ZONE);
    expect(b).toMatchObject({
      id: googleEventId("evt1"),
      summary: "Lich post-mortem",
      start: { dateTime: "2026-12-05T10:00:00+05:30", timeZone: ZONE },
      end: { dateTime: "2026-12-05T11:00:00+05:30", timeZone: ZONE },
      transparency: "opaque",
      status: "confirmed",
      reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 15 }] },
      extendedProperties: { private: { rr: "1" } },
    });
    expect(b.description).toContain("Bring the scrolls");
    expect(b.description).toContain("https://github.com/crypt-keepers/web/pull/7");
    expect(b.description).toMatch(/replaced on the next sync/);
  });

  it("maps all-day events to dates, with Google's exclusive end date", () => {
    const one = eventBody(ev({ allDay: true, start: Date.UTC(2026, 11, 5), end: undefined, remindMinutes: null }), ZONE);
    expect(one.start).toEqual({ date: "2026-12-05" });
    expect(one.end).toEqual({ date: "2026-12-06" });
    expect(one.reminders.overrides).toEqual([]);
    const three = eventBody(ev({ allDay: true, start: Date.UTC(2026, 11, 30), end: Date.UTC(2027, 0, 2) }), ZONE);
    expect([three.start.date, three.end.date]).toEqual(["2026-12-30", "2027-01-02"]);
  });

  it("maps a deadline or reminder to a free 15-minute block starting at its moment (all-day ones to their date)", () => {
    const due = at("2026-12-05T03:30:00+05:30");
    const d = eventBody(ev({ kind: "deadline", title: "Kiroween submission", start: due, end: undefined, remindMinutes: null }), ZONE);
    expect(d).toMatchObject({ summary: "Due: Kiroween submission", transparency: "transparent", start: { dateTime: "2026-12-05T03:30:00+05:30" }, end: { dateTime: "2026-12-05T03:45:00+05:30" } });
    expect(Date.parse(d.end.dateTime!) - Date.parse(d.start.dateTime!)).toBe(MOMENT_MS);
    // A deadline warns 5 minutes before in Google too, like the Almanac's toast.
    expect(d.reminders.overrides).toEqual([{ method: "popup", minutes: 5 }]);
    const r = eventBody(ev({ kind: "reminder", title: "Water the mandrakes", start: due, end: undefined, remindMinutes: 0 }), ZONE);
    expect(r).toMatchObject({ summary: "Reminder: Water the mandrakes", transparency: "transparent", reminders: { overrides: [{ minutes: 0 }] } });
    const allDay = eventBody(ev({ kind: "deadline", title: "Release", allDay: true, start: Date.UTC(2026, 11, 7), end: undefined }), ZONE);
    expect(allDay).toMatchObject({ summary: "Due: Release", start: { date: "2026-12-07" }, end: { date: "2026-12-08" }, transparency: "transparent" });
  });

  it("names a Guild event's Guild and maker, and keeps only https links", () => {
    const g = eventBody(ev({ scope: "guild", guildId: "web", createdByName: "Mira Vex", link: "javascript:alert(1)" }), ZONE, "Web");
    expect(g.description).toContain("Web Guild event, added by Mira Vex");
    expect(g.description).not.toContain("javascript");
  });

  it("maps Claims and milestones (not hunts) to 15-minute blocks, and every id once", () => {
    const items: CalendarItem[] = [
      { id: "claim:ghost:web:t1", source: "claim", title: "Ghost · tokens › rejects revoked", at: at("2026-12-01T16:30:00+05:30"), repo: "web", detail: "Lapses unless you keep working" },
      { id: "milestone:web#12", source: "milestone", title: "Kiroween submission due", at: at("2026-12-04T22:00:00Z"), url: "https://github.com/crypt-keepers/web/milestone/1" },
      { id: "hunt:web", source: "hunt", title: "Web Blood Moon Hunt ends", at: at("2026-12-01T18:00:00+05:30") },
    ];
    expect(itemBody(items[0]!, ZONE)).toMatchObject({ summary: "Claim lapses: Ghost · tokens › rejects revoked", transparency: "transparent", start: { dateTime: "2026-12-01T16:30:00+05:30" }, end: { dateTime: "2026-12-01T16:45:00+05:30" } });
    expect(itemBody(items[1]!, ZONE)).toMatchObject({ summary: "Milestone due: Kiroween submission due", start: { dateTime: "2026-12-05T03:30:00+05:30" } });
    expect(itemBody(items[1]!, ZONE).description).toContain("https://github.com/crypt-keepers/web/milestone/1");
    const all = desiredBodies({ events: [ev(), ev()], items }, ZONE);
    expect(all.map((b) => b.id)).toEqual([googleEventId("evt1"), googleEventId("claim:ghost:web:t1"), googleEventId("milestone:web#12")]);
  });
});

/** Google's copy as `events.list` returns it after `want` was written. */
const asListed = (want: GoogleBody, p: Partial<GoogleExisting> = {}): GoogleExisting => ({ id: want.id, status: "confirmed", summary: want.summary, description: want.description, transparency: want.transparency, start: want.start, end: want.end, extendedProperties: want.extendedProperties, ...p });

describe("planSync", () => {
  const a = eventBody(ev({ id: "a", title: "A" }), ZONE);
  const b = eventBody(ev({ id: "b", title: "B" }), ZONE);
  const c = eventBody(ev({ id: "c", title: "C" }), ZONE);
  const d = eventBody(ev({ id: "d", title: "D" }), ZONE);

  it("inserts new ids, updates changed or deleted copies, deletes ours that RepoRealm no longer has, and leaves the rest", () => {
    const existing = [asListed(a), asListed(b, { summary: "B (renamed in Google)" }), asListed(c, { status: "cancelled" }), asListed(d), asListed(eventBody(ev({ id: "gone" }), ZONE), { status: "cancelled" }), { id: "someone-elses", summary: "Mine", extendedProperties: { private: {} } }];
    const plan = planSync([a, b, c, eventBody(ev({ id: "new" }), ZONE)], existing);
    expect(plan.insert.map((x) => x.id)).toEqual([googleEventId("new")]);
    expect(plan.update.map((x) => x.id)).toEqual([b.id, c.id]);
    expect(plan.remove).toEqual([d.id]);
    expect(plan.unchanged).toBe(1);
  });

  it("replaces a copy moved in Google, but not one Google wrote with another offset for the same instant", () => {
    const moved = asListed(a, { start: { dateTime: "2026-12-05T12:00:00+05:30" } });
    expect(planSync([a], [moved]).update).toHaveLength(1);
    const utc = asListed(a, { start: { dateTime: "2026-12-05T04:30:00Z" }, end: { dateTime: "2026-12-05T05:30:00Z", timeZone: ZONE } });
    expect(planSync([a], [utc])).toMatchObject({ insert: [], update: [], remove: [], unchanged: 1 });
  });

  it("is pure and idempotent: planning what a run leaves behind changes nothing", () => {
    const want = [a, b, c];
    expect(planSync(want, want.map((x) => asListed(x)))).toEqual({ insert: [], update: [], remove: [], unchanged: 3 });
    expect(planSync(want, [])).toEqual(planSync(want, []));
  });
});

/* ---------------- Whole runs against a fake Google Calendar ---------------- */

interface Stored {
  body: Record<string, unknown>;
  status: string;
}

function fakeGoogle() {
  const calendars = new Map<string, { summary: string; description: string; timeZone: string; events: Map<string, Stored> }>();
  const log: string[] = [];
  let made = 0;
  const fail: { match: RegExp; status: number; body?: unknown; headers?: Record<string, string>; times: number }[] = [];
  const json = (status: number, body?: unknown, headers?: Record<string, string>) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers });
  const fetch = async (url: string, init: RequestInit): Promise<Response> => {
    const method = init.method ?? "GET";
    const u = new URL(url);
    const path = decodeURIComponent(u.pathname.replace("/calendar/v3", ""));
    log.push(`${method} ${path}`);
    if (new Headers(init.headers).get("authorization") !== "Bearer ya29.sync") return json(401, { error: { code: 401 } });
    const f = fail.find((x) => x.times > 0 && x.match.test(`${method} ${path}`));
    if (f) {
      f.times--;
      return json(f.status, f.body ?? { error: { code: f.status } }, f.headers);
    }
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    if (method === "POST" && path === "/calendars") {
      const id = `c_${++made}abc@group.calendar.google.com`;
      calendars.set(id, { summary: String(body.summary), description: String(body.description), timeZone: String(body.timeZone), events: new Map() });
      return json(200, { id, summary: body.summary });
    }
    const m = /^\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/.exec(path);
    const cal = m ? calendars.get(m[1]!) : undefined;
    if (!m || !cal) return json(404, { error: { code: 404, message: "Not Found" } });
    const eventId = m[2];
    if (method === "GET") {
      expect(u.searchParams.get("privateExtendedProperty")).toBe("rr=1");
      expect(u.searchParams.get("showDeleted")).toBe("true");
      const items = [...cal.events.values()].filter((e) => (e.body.extendedProperties as { private?: { rr?: string } })?.private?.rr === "1").map((e) => ({ ...e.body, status: e.status }));
      return json(200, { items });
    }
    if (method === "POST") {
      const id = String(body.id);
      if (cal.events.has(id)) return json(409, { error: { code: 409, message: "The requested identifier already exists." } });
      cal.events.set(id, { body, status: "confirmed" });
      return json(200, body);
    }
    if (method === "PUT") {
      if (!cal.events.has(eventId!)) return json(404, { error: { code: 404 } });
      cal.events.set(eventId!, { body, status: "confirmed" });
      return json(200, body);
    }
    if (method === "DELETE") {
      const e = cal.events.get(eventId!);
      if (!e || e.status === "cancelled") return json(410, { error: { code: 410, message: "Resource has been deleted" } });
      e.status = "cancelled";
      return new Response(null, { status: 204 });
    }
    return json(400);
  };
  return { calendars, log, fail, fetch };
}

const NOW = at("2026-12-01T09:00:00+05:30");

function setup(events: RrEvent[], items: CalendarItem[] = []) {
  const g = fakeGoogle();
  const server = { googleCalendarId: null as string | null, saved: [] as (string | null)[], saveFails: 0, feeds: [] as { from: number; to: number }[] };
  const feed = { events, items };
  const deps: SyncDeps = {
    token: () => "ya29.sync",
    feed: async (from, to) => {
      server.feeds.push({ from, to });
      const f: CalendarFeed = { from, to, events: feed.events, items: feed.items, googleCalendarId: server.googleCalendarId };
      return { ok: true, data: f };
    },
    saveCalendarId: async (id) => {
      if (server.saveFails > 0) {
        server.saveFails--;
        return { ok: false, status: 0, message: "The RepoRealm server isn't reachable." };
      }
      server.saved.push(id);
      server.googleCalendarId = id;
      return { ok: true, data: null };
    },
    fetch: g.fetch,
    now: () => NOW,
    zone: ZONE,
    guildNames: () => ({ web: "Web" }),
  };
  return { g, server, feed, deps, memory: freshMemory() };
}

describe("runSync", () => {
  const events = [ev({ id: "e1", title: "Stand-up" }), ev({ id: "e2", title: "Retro", scope: "guild", guildId: "web" }), ev({ id: "e3", kind: "deadline", title: "Release notes", end: undefined })];
  const items: CalendarItem[] = [
    { id: "claim:c1", source: "claim", title: "Ghost · brew › steeps", at: NOW + 30 * MIN },
    { id: "milestone:m1", source: "milestone", title: "v1.0", at: NOW + 3 * 24 * 60 * MIN },
    { id: "hunt:web", source: "hunt", title: "Hunt ends", at: NOW + 60 * MIN },
  ];

  it("reads the window, makes the RepoRealm calendar once, tells the Server its id, and copies every event and deadline", async () => {
    const s = setup(events, items);
    const out = await runSync(s.deps, s.memory);
    expect(out).toMatchObject({ ok: true, inserted: 5, updated: 0, deleted: 0, total: 5 });
    expect(s.g.calendars.size).toBe(1);
    const [id, cal] = [...s.g.calendars][0]!;
    expect(cal).toMatchObject({ summary: "RepoRealm", description: "Events and deadlines from RepoRealm", timeZone: ZONE });
    expect(s.server.saved).toEqual([id]);
    expect([...cal.events.keys()].sort()).toEqual(["e1", "e2", "e3", "claim:c1", "milestone:m1"].map(googleEventId).sort());
    expect(s.server.feeds[0]).toEqual(syncWindow(NOW));
    // Only the RepoRealm calendar is touched.
    expect(s.g.log.every((l) => l === "POST /calendars" || l.startsWith(`GET /calendars/${id}/events`) || l.startsWith(`POST /calendars/${id}/events`))).toBe(true);
  });

  it("changes nothing when run again, then updates, replaces Google-side edits, and deletes what RepoRealm removed", async () => {
    const s = setup(events, items);
    await runSync(s.deps, s.memory);
    s.g.log.length = 0;
    expect(await runSync(s.deps, s.memory)).toMatchObject({ ok: true, inserted: 0, updated: 0, deleted: 0 });
    expect(s.g.log.filter((l) => !l.startsWith("GET"))).toEqual([]);
    const cal = [...s.g.calendars.values()][0]!;
    // Someone renames the stand-up in Google; RepoRealm renames the retro and deletes the deadline.
    cal.events.get(googleEventId("e1"))!.body.summary = "Stand-up (moved by hand)";
    s.feed.events = [events[0]!, { ...events[1]!, title: "Retro at the Tavern" }];
    expect(await runSync(s.deps, s.memory)).toMatchObject({ ok: true, inserted: 0, updated: 2, deleted: 1 });
    expect(cal.events.get(googleEventId("e1"))!.body.summary).toBe("Stand-up");
    expect(cal.events.get(googleEventId("e2"))!.body.summary).toBe("Retro at the Tavern");
    expect(cal.events.get(googleEventId("e3"))!.status).toBe("cancelled");
    // A deleted event that comes back is restored with an update (its id is taken).
    s.feed.events = [events[0]!, { ...events[1]!, title: "Retro at the Tavern" }, events[2]!];
    expect(await runSync(s.deps, s.memory)).toMatchObject({ ok: true, updated: 1, inserted: 0 });
    expect(cal.events.get(googleEventId("e3"))!.status).toBe("confirmed");
    expect(s.g.calendars.size).toBe(1);
  });

  it("makes a new calendar (once) when the Player deleted it in Google", async () => {
    const s = setup(events);
    await runSync(s.deps, s.memory);
    const first = [...s.g.calendars.keys()][0]!;
    s.g.calendars.delete(first);
    const out = await runSync(s.deps, s.memory);
    expect(out).toMatchObject({ ok: true, inserted: 3 });
    expect(s.g.calendars.size).toBe(1);
    expect(s.server.saved).toHaveLength(2);
    expect(s.server.saved[1]).not.toBe(first);
    // Gone again in the same visit: no third calendar, an error instead.
    s.g.calendars.clear();
    expect(await runSync(s.deps, s.memory)).toMatchObject({ ok: false, reason: "error" });
    expect(s.g.calendars.size).toBe(0);
  });

  it("keeps using the calendar it made when the Server didn't hear about it, and tells it again", async () => {
    const s = setup(events);
    s.server.saveFails = 1;
    expect(await runSync(s.deps, s.memory)).toMatchObject({ ok: true, inserted: 3 });
    expect(s.server.saved).toEqual([]);
    expect(s.memory.unsaved).toBe(true);
    expect(await runSync(s.deps, s.memory)).toMatchObject({ ok: true, inserted: 0 });
    expect(s.g.calendars.size).toBe(1);
    expect(s.server.saved).toEqual([s.memory.calendarId]);
    expect(s.memory.unsaved).toBe(false);
  });

  it("uses the calendar another device made", async () => {
    const s = setup(events);
    await runSync(s.deps, s.memory);
    const other = freshMemory();
    expect(await runSync(s.deps, other)).toMatchObject({ ok: true, inserted: 0 });
    expect(s.g.calendars.size).toBe(1);
  });

  it("replaces an event whose id exists outside the window (409 on insert)", async () => {
    const s = setup(events);
    await runSync(s.deps, s.memory);
    const cal = [...s.g.calendars.values()][0]!;
    // Listed nothing (as if the copies were outside the window), so the run tries inserts first.
    s.g.fail.push({ match: /^GET /, status: 200, body: { items: [] }, times: 1 });
    expect(await runSync(s.deps, s.memory)).toMatchObject({ ok: true, inserted: 3 });
    expect(s.g.log.filter((l) => l.startsWith("PUT"))).toHaveLength(3);
    expect(cal.events.size).toBe(3);
  });

  it("backs off on 429 and rate-limit 403s, asks for consent on missing scope, and reports an expired token", async () => {
    const s = setup(events);
    s.g.fail.push({ match: /^POST \/calendars$/, status: 429, headers: { "retry-after": "120" }, times: 1 });
    expect(await runSync(s.deps, s.memory)).toMatchObject({ ok: false, reason: "backoff", retryAfterMs: 120_000 });
    s.g.fail.push({ match: /^POST \/calendars$/, status: 403, body: { error: { code: 403, errors: [{ reason: "rateLimitExceeded" }] } }, times: 1 });
    expect(await runSync(s.deps, s.memory)).toMatchObject({ ok: false, reason: "backoff" });
    s.g.fail.push({ match: /^POST \/calendars$/, status: 403, body: { error: { code: 403, status: "PERMISSION_DENIED", errors: [{ reason: "insufficientPermissions" }] } }, times: 1 });
    expect(await runSync(s.deps, s.memory)).toMatchObject({ ok: false, reason: "consent" });
    expect(await runSync({ ...s.deps, token: () => "ya29.expired" }, s.memory)).toMatchObject({ ok: false, reason: "expired" });
    expect(await runSync({ ...s.deps, token: () => null }, s.memory)).toMatchObject({ ok: false, reason: "expired" });
    expect(s.g.calendars.size).toBe(0);
    expect(await runSync(s.deps, s.memory)).toMatchObject({ ok: true, inserted: 3 });
  });

  it("stops at the write limit and says there's more", async () => {
    const many = Array.from({ length: MAX_WRITES + 5 }, (_, k) => ev({ id: `m${k}`, title: `Meeting ${k}` }));
    const s = setup(many);
    expect(await runSync(s.deps, s.memory)).toMatchObject({ ok: true, inserted: MAX_WRITES, more: true });
    expect(await runSync(s.deps, s.memory)).toMatchObject({ ok: true, inserted: 5, more: false });
  });

  it("reports a Server failure without touching Google", async () => {
    const s = setup(events);
    const out = await runSync({ ...s.deps, feed: async () => ({ ok: false, status: 503, message: "down" }) }, s.memory);
    expect(out).toMatchObject({ ok: false, reason: "server", message: "down" });
    expect(s.g.log).toEqual([]);
  });
});

describe("sync timing", () => {
  it("covers a week back and the rest of the Server's 62 days", () => {
    const w = syncWindow(NOW);
    expect(w.from).toBe(addLocalDays(startOfLocalDay(NOW), -7));
    expect(w.to - w.from).toBe(CALENDAR_MAX_RANGE_MS);
  });

  it("backs off 1, 2, 4 … minutes up to 30, or longer when Google asks", () => {
    expect([1, 2, 3, 4, 5, 6, 10].map((n) => backoffMs(n) / MIN)).toEqual([1, 2, 4, 8, 16, 30, 30]);
    expect(backoffMs(1, 5 * MIN)).toBe(5 * MIN);
  });
});
