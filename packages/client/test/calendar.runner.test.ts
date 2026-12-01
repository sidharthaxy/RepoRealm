import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CalendarEvent } from "../src/calendar/events.ts";

/**
 * Tasks 53.1–53.3 from the Player's side, with a fake Google Identity Services and a fake
 * Calendar API: connect, read, renew with `prompt: ''`, revoke on disconnect, reminders,
 * Focus-time sealing, and busy sharing. The token must stay in memory, and nothing but
 * `sealed` and (when the Player opts in) "busy until" may reach the host.
 */

const act = vi.hoisted(() => vi.fn());
vi.mock("../src/game/Game.ts", () => ({ game: { ready: true, act } }));

const SCOPE = "https://www.googleapis.com/auth/calendar.events.readonly";
const MIN = 60_000;
const fixture = readFileSync(new URL("./fixtures/calendar-events.json", import.meta.url), "utf8");

interface TokenConfig {
  client_id: string;
  scope: string;
  include_granted_scopes?: boolean;
  callback: (r: Record<string, unknown>) => void;
  error_callback?: (e: { type: string }) => void;
}

let config: TokenConfig | null;
let asked: ({ prompt?: string; scope?: string; include_granted_scopes?: boolean } | undefined)[];
let revoked: string[];
let stored: string[];
let fetched: { url: string; auth: string | null; method?: string }[];
/** Requests to the RepoRealm server (the Almanac's feed), kept apart from Google's. */
let server: { url: string; auth: string | null; body: string }[];
let status: number;
let createElement: ReturnType<typeof vi.fn>;
/** What browser storage holds (local and session alike, as in the page). */
let kept: Map<string, string>;
/** RepoRealm events the REST API returns. */
let feedEvents: unknown[];
const google = () => fetched.filter((f) => f.url.startsWith("https://www.googleapis.com/"));
const SYNC = "https://www.googleapis.com/auth/calendar.app.created";

async function load() {
  const store = await import("../src/store/ui.ts");
  const calendar = await import("../src/calendar/index.ts");
  const google = await import("../src/calendar/google.ts");
  const almanac = await import("../src/calendar/store.ts");
  return { useUi: store.useUi, useAlmanac: almanac.useAlmanac, refreshFeed: almanac.refreshFeed, ...calendar, ...google };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  vi.resetModules();
  act.mockClear();
  config = null;
  asked = [];
  revoked = [];
  stored = [];
  fetched = [];
  server = [];
  status = 200;
  createElement = vi.fn(() => {
    throw new Error("no script tags in this test");
  });
  vi.stubEnv("VITE_GOOGLE_CLIENT_ID", "test-client.apps.googleusercontent.com");
  vi.stubEnv("VITE_SERVER_URL", "http://rr.test");
  vi.stubGlobal("document", { visibilityState: "visible", addEventListener: vi.fn(), removeEventListener: vi.fn(), createElement, head: { appendChild: vi.fn() } });
  kept = new Map();
  feedEvents = [];
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => (stored.push(`${k}=${v}`), kept.set(k, v)), removeItem: vi.fn() };
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("sessionStorage", storage);
  vi.stubGlobal("google", {
    accounts: {
      oauth2: {
        initTokenClient: (c: TokenConfig) => {
          config = c;
          return { requestAccessToken: (o?: { prompt?: string }) => asked.push(o) };
        },
        hasGrantedAllScopes: (r: { scope?: string }, s: string) => (r.scope ?? "").split(" ").includes(s),
        revoke: (t: string, done?: (r: { successful: boolean }) => void) => {
          revoked.push(t);
          done?.({ successful: true });
        },
      },
    },
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const auth = new Headers(init.headers).get("authorization");
      if (!url.startsWith("https://www.googleapis.com/")) {
        // The RepoRealm REST API: the Almanac's feed (`feedEvents`), and the RepoRealm calendar's id.
        server.push({ url, auth, body: typeof init.body === "string" ? init.body : "" });
        if (init.method === "PUT") return new Response(JSON.stringify({ ok: true }), { status: 200 });
        return new Response(JSON.stringify({ from: 0, to: 0, events: feedEvents, items: [], googleCalendarId: null }), { status: 200 });
      }
      fetched.push({ url, auth, method: init.method ?? "GET" });
      // The RepoRealm calendar's own endpoints (sync), then the primary calendar's events.
      if (init.method === "POST" && url === "https://www.googleapis.com/calendar/v3/calendars") return new Response(JSON.stringify({ id: "c_sync@group.calendar.google.com" }), { status: 200 });
      if (url.includes("/calendars/c_sync%40group.calendar.google.com/events")) return new Response(JSON.stringify(init.method === "GET" ? { items: [] } : {}), { status: 200 });
      return new Response(status === 200 ? fixture : null, { status });
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("a GitHub Player's Google Calendar", () => {
  it("connects with one read-only scope, reads the week, renews with prompt '', and revokes on disconnect", async () => {
    const c = await load();
    c.useUi.getState().set({ entry: { kind: "player", realmId: "gh-1", token: "rr-session" } });
    expect(c.useUi.getState().calendar.status).toBe("disconnected");

    c.connectCalendar();
    expect(c.useUi.getState().calendar.status).toBe("connecting");
    // Incremental authorization: the read scope alone, keeping whatever the Player allowed before.
    expect(config).toMatchObject({ client_id: "test-client.apps.googleusercontent.com", scope: SCOPE, include_granted_scopes: true });
    expect(asked).toEqual([{ scope: SCOPE, include_granted_scopes: true }]);
    config!.callback({ access_token: "ya29.first", expires_in: 3599, scope: SCOPE, token_type: "Bearer" });
    await vi.waitFor(() => expect(c.useUi.getState().calendar.lastUpdated).not.toBeNull());
    const cal = c.useUi.getState().calendar;
    expect(cal).toMatchObject({ status: "connected", source: "google", message: null });
    expect(cal.events.map((e) => e.id)).toContain("standup_20261201T100000Z");
    expect(cal.events.map((e) => e.id)).not.toContain("budget_review");
    expect(fetched).toHaveLength(1);
    expect(fetched[0]!.url.startsWith("https://www.googleapis.com/calendar/v3/calendars/primary/events?")).toBe(true);
    expect(fetched[0]!.auth).toBe("Bearer ya29.first");

    // The token lasts about an hour (a minute's margin), in memory only.
    expect(c.getToken()).toBe("ya29.first");
    expect(c.getToken(Date.now() + 59 * MIN)).toBeNull();

    // Google says 401: expired. The next Almanac open renews inside the same gesture, quietly.
    status = 401;
    c.retryCalendar();
    await vi.waitFor(() => expect(c.useUi.getState().calendar.status).toBe("expired"));
    expect(c.useUi.getState().calendar.events.length).toBeGreaterThan(0);
    c.openAlmanac();
    expect(c.useUi.getState().panel).toEqual({ kind: "almanac" });
    expect(asked).toEqual([
      { scope: SCOPE, include_granted_scopes: true },
      { scope: SCOPE, include_granted_scopes: true, prompt: "" },
    ]);
    status = 200;
    config!.callback({ access_token: "ya29.second", expires_in: 3599, scope: SCOPE });
    await vi.waitFor(() => expect(fetched.at(-1)?.auth).toBe("Bearer ya29.second"));
    await vi.waitFor(() => expect(c.useUi.getState().calendar.status).toBe("connected"));

    await c.disconnectCalendar();
    expect(revoked).toEqual(["ya29.second"]);
    expect(c.getToken()).toBeNull();
    expect(c.useUi.getState().calendar).toMatchObject({ status: "disconnected", source: "demo" });
    expect(c.useUi.getState().calendar.events.every((e) => e.id.startsWith("demo-"))).toBe(true);

    // Nothing about Google was stored, and nothing about it reached the RepoRealm server or host.
    expect(stored.join("\n")).not.toMatch(/ya29|Stand-up|googleapis/);
    expect(google()).toHaveLength(fetched.length);
    expect(server.map((s) => `${s.url} ${s.auth} ${s.body}`).join("\n")).not.toMatch(/ya29|Stand-up|standup|googleapis/);
    expect(act).not.toHaveBeenCalled();
  });

  it("explains a blocked window, a refused scope, and a closed window, and keeps no token", async () => {
    const c = await load();
    c.useUi.getState().set({ entry: { kind: "player", realmId: "gh-1", token: "rr-session" } });
    c.connectCalendar();
    config!.error_callback!({ type: "popup_failed_to_open" });
    await flush();
    expect(c.useUi.getState().calendar).toMatchObject({ status: "disconnected" });
    expect(c.useUi.getState().calendar.message).toMatch(/blocked/);

    c.connectCalendar();
    config!.callback({ access_token: "ya29.partial", expires_in: 3599, scope: "openid" });
    await flush();
    expect(c.useUi.getState().calendar.status).toBe("disconnected");
    expect(revoked).toEqual(["ya29.partial"]);

    c.connectCalendar();
    config!.error_callback!({ type: "popup_closed" });
    await flush();
    expect(c.useUi.getState().calendar.status).toBe("disconnected");
    expect(c.getToken()).toBeNull();
    expect(fetched).toEqual([]);
  });

  it("never loads Google's script for a Guest", async () => {
    vi.stubGlobal("google", undefined);
    const c = await load();
    c.useUi.getState().set({ entry: { kind: "guest" } });
    c.connectCalendar();
    c.openAlmanac();
    await flush();
    expect(createElement).not.toHaveBeenCalled();
    expect(c.useUi.getState().calendar.status).toBe("disconnected");
  });

  it("revokes the token when the entry becomes a Guest", async () => {
    const c = await load();
    c.useUi.getState().set({ entry: { kind: "player", realmId: "gh-1", token: "rr-session" } });
    c.connectCalendar();
    config!.callback({ access_token: "ya29.player", expires_in: 3599, scope: SCOPE });
    await vi.waitFor(() => expect(c.useUi.getState().calendar.lastUpdated).not.toBeNull());
    const stop = c.startCalendar();
    c.useUi.getState().set({ entry: { kind: "guest" } });
    await vi.waitFor(() => expect(revoked).toEqual(["ya29.player"]));
    expect(c.getToken()).toBeNull();
    expect(c.useUi.getState().calendar).toMatchObject({ status: "disconnected", source: "demo" });
    stop();
  });
});

describe("syncing to the RepoRealm Google calendar (task 53.6)", () => {
  it("asks for calendar.app.created only when sync is switched on, makes the calendar once, tells the Server its id, copies events, and stops on disconnect", async () => {
    const c = await load();
    const start = Date.now() + 2 * 3600_000;
    feedEvents = [{ id: "ev-1", scope: "me", kind: "event", title: "Pumpkin carving", start, end: start + 3600_000, allDay: false, remindMinutes: 15, createdBy: "p1", createdByName: "Mira Vex", updatedAt: 1, canEdit: true }];
    c.useUi.getState().set({ entry: { kind: "player", realmId: "gh-1", token: "rr-session" } });
    const stop = c.startCalendar();

    // Connecting asks for reading only.
    c.connectCalendar();
    expect(asked.at(-1)).toEqual({ scope: SCOPE, include_granted_scopes: true });
    config!.callback({ access_token: "ya29.read", expires_in: 3599, scope: SCOPE });
    await vi.waitFor(() => expect(c.useUi.getState().calendar.status).toBe("connected"));
    expect(c.canSync()).toBe(false);
    expect(google().some((f) => f.method !== "GET")).toBe(false);

    // The switch, in its own click, adds the sync scope (incremental, a renewal of the same grant).
    c.setGoogleSync(true);
    expect(asked.at(-1)).toEqual({ scope: `${SCOPE} ${SYNC}`, include_granted_scopes: true, prompt: "" });
    config!.callback({ access_token: "ya29.sync", expires_in: 3599, scope: `${SCOPE} ${SYNC}` });
    await vi.waitFor(() => expect(c.useAlmanac.getState().sync.state).toBe("ok"));
    expect(c.useAlmanac.getState().googleCalendarId).toBe("c_sync@group.calendar.google.com");
    expect(c.useAlmanac.getState().sync.total).toBe(1);

    const writes = google().filter((f) => f.method !== "GET");
    expect(writes.filter((f) => f.url === "https://www.googleapis.com/calendar/v3/calendars")).toHaveLength(1);
    const inserts = writes.filter((f) => f.method === "POST" && f.url.endsWith("/calendars/c_sync%40group.calendar.google.com/events"));
    expect(inserts).toHaveLength(1);
    expect(inserts[0]!.auth).toBe("Bearer ya29.sync");
    const list = google().find((f) => f.method === "GET" && f.url.includes("c_sync%40group.calendar.google.com/events?"));
    expect(new URL(list!.url).searchParams.get("privateExtendedProperty")).toBe("rr=1");
    // Only the calendar's id reaches the RepoRealm server.
    const put = server.find((s) => s.url.includes("/api/calendar/google"));
    expect(JSON.parse(put!.body)).toEqual({ calendarId: "c_sync@group.calendar.google.com" });
    expect(server.map((s) => `${s.url} ${s.auth} ${s.body}`).join("\n")).not.toMatch(/ya29|googleapis/);

    // Disconnect revokes, switches sync off, and nothing more goes to Google.
    await c.disconnectCalendar();
    expect(revoked).toEqual(["ya29.sync"]);
    expect(c.useUi.getState().settings.googleSync).toBe(false);
    expect(c.useAlmanac.getState().sync.state).toBe("off");
    const before = google().length;
    c.requestSync();
    await new Promise((r) => setTimeout(r, 1700));
    expect(google()).toHaveLength(before);
    stop();
  });
});

describe("reminders and Focus time on the timer", () => {
  const T = new Date(2026, 11, 1, 10, 0).getTime();
  const ev = (p: Partial<CalendarEvent>): CalendarEvent => ({ id: "standup", title: "Stand-up", start: T, end: T + 15 * MIN, allDay: false, htmlLink: null, joinUrl: "https://meet.google.com/abc-defg-hij", kind: "default", free: false, ...p });
  const focus = ev({ id: "focus", title: "Focus time", kind: "focusTime", start: T + 30 * MIN, end: T + 120 * MIN, joinUrl: null });

  it("reminds once 5 minutes before, and seals for Focus time when opted in", async () => {
    const c = await load();
    vi.useFakeTimers({ now: T - 4 * MIN });
    c.useUi.getState().set({ entry: { kind: "player", realmId: "gh-1", token: "rr-session" }, calendar: { status: "connected", source: "google", events: [ev({}), focus], lastUpdated: T - 10 * MIN, message: null } });
    c.useUi.getState().setSettings({ focusSeal: true });
    const stop = c.startCalendar();
    const texts = () => c.useUi.getState().toasts.map((t) => t.text);
    expect(texts()).toEqual(["Stand-up starts in 4 minutes. Join from the Almanac (K)"]);
    vi.advanceTimersByTime(60_000);
    expect(texts()).toHaveLength(1);

    vi.setSystemTime(T + 30 * MIN);
    vi.advanceTimersByTime(15_000);
    expect(act).toHaveBeenLastCalledWith({ type: "settings", sealed: true });
    c.useUi.getState().set({ sealed: true });
    vi.setSystemTime(T + 60 * MIN);
    vi.advanceTimersByTime(15_000);
    expect(act).toHaveBeenCalledTimes(1);

    vi.setSystemTime(T + 121 * MIN);
    vi.advanceTimersByTime(15_000);
    expect(act).toHaveBeenLastCalledWith({ type: "settings", sealed: false });
    expect(act).toHaveBeenCalledTimes(2);
    stop();
  });

  it("gives a Player who hasn't connected no demo reminders or seals, but a Guest gets demo reminders", async () => {
    const c = await load();
    vi.useFakeTimers({ now: new Date(2026, 11, 1, 9, 56).getTime() });
    c.useUi.getState().set({ entry: { kind: "player", realmId: "gh-1", token: "rr-session" } });
    c.useUi.getState().setSettings({ focusSeal: true });
    let stop = c.startCalendar();
    expect(c.useUi.getState().calendar.source).toBe("demo");
    expect(c.useUi.getState().toasts).toEqual([]);
    vi.setSystemTime(new Date(2026, 11, 1, 15, 31).getTime());
    vi.advanceTimersByTime(15_000);
    expect(act).not.toHaveBeenCalled();
    stop();

    vi.setSystemTime(new Date(2026, 11, 1, 9, 56).getTime());
    c.useUi.getState().set({ entry: { kind: "guest" } });
    stop = c.startCalendar();
    expect(c.useUi.getState().toasts.map((t) => t.text)).toEqual(["Demo calendar: Stand-up starts in 4 minutes. Join from the Almanac (K)"]);
    stop();
  });
});

describe("busy sharing on the timer", () => {
  const T = new Date(2026, 11, 1, 10, 0).getTime();
  const meeting: CalendarEvent = { id: "rowan-1on1", title: "1:1 with Rowan", start: T, end: T + 30 * MIN, allDay: false, htmlLink: null, joinUrl: "https://meet.google.com/abc-defg-hij", kind: "default", free: false };

  it("sends only 'busy until' when opted in: once per change, null when it ends or sharing stops, again after a reconnect", async () => {
    const c = await load();
    vi.useFakeTimers({ now: T + 5 * MIN });
    c.useUi.getState().set({ entry: { kind: "player", realmId: "gh-1", token: "rr-session" }, calendar: { status: "connected", source: "google", events: [meeting], lastUpdated: T, message: null } });
    const stop = c.startCalendar();
    vi.advanceTimersByTime(15_000);
    // Off by default.
    expect(act).not.toHaveBeenCalled();

    c.useUi.getState().setSettings({ shareBusy: true });
    vi.advanceTimersByTime(0);
    expect(act).toHaveBeenCalledTimes(1);
    expect(act).toHaveBeenLastCalledWith({ type: "settings", busy: { until: T + 30 * MIN } });
    vi.advanceTimersByTime(60_000);
    expect(act).toHaveBeenCalledTimes(1);

    // A reconnect: the host may have dropped the Player, so the same time goes once more.
    c.useUi.getState().set({ connection: "reconnecting" });
    c.useUi.getState().set({ connection: "online" });
    vi.advanceTimersByTime(0);
    expect(act).toHaveBeenCalledTimes(2);
    expect(act).toHaveBeenLastCalledWith({ type: "settings", busy: { until: T + 30 * MIN } });

    vi.setSystemTime(T + 30 * MIN);
    vi.advanceTimersByTime(15_000);
    expect(act).toHaveBeenCalledTimes(3);
    expect(act).toHaveBeenLastCalledWith({ type: "settings", busy: null });

    // The next meeting starts; then the Player stops sharing, which clears it at once.
    c.useUi.getState().set({ calendar: { ...c.useUi.getState().calendar, events: [{ ...meeting, id: "retro", start: T + 30 * MIN, end: T + 60 * MIN }] } });
    vi.advanceTimersByTime(0);
    expect(act).toHaveBeenLastCalledWith({ type: "settings", busy: { until: T + 60 * MIN } });
    c.useUi.getState().setSettings({ shareBusy: false });
    vi.advanceTimersByTime(0);
    expect(act).toHaveBeenCalledTimes(5);
    expect(act).toHaveBeenLastCalledWith({ type: "settings", busy: null });
    vi.advanceTimersByTime(60_000);
    expect(act).toHaveBeenCalledTimes(5);

    // Nothing about the events themselves went to the host, and the switch stays on this device.
    expect(JSON.stringify(act.mock.calls)).not.toMatch(/Rowan|retro|meet\.google|title/);
    expect(stored.filter((s) => s.startsWith("rr.calendar=")).at(-1)).toBe('rr.calendar={"calendarReminders":true,"focusSeal":false,"shareBusy":false,"googleSync":false}');
    stop();
  });

  it("lets a Guest share from the demo calendar, but not a Player who hasn't connected", async () => {
    const c = await load();
    vi.useFakeTimers({ now: new Date(2026, 11, 1, 10, 5).getTime() });
    c.useUi.getState().setSettings({ shareBusy: true });
    c.useUi.getState().set({ entry: { kind: "player", realmId: "gh-1", token: "rr-session" } });
    let stop = c.startCalendar();
    vi.advanceTimersByTime(15_000);
    expect(c.useUi.getState().calendar.source).toBe("demo");
    expect(act).not.toHaveBeenCalled();
    stop();

    c.useUi.getState().set({ entry: { kind: "guest" } });
    stop = c.startCalendar();
    expect(act).toHaveBeenCalledWith({ type: "settings", busy: { until: new Date(2026, 11, 1, 10, 15).getTime() } });
    expect(c.useUi.getState().toasts.map((t) => t.text).some((t) => t.startsWith("In a meeting until"))).toBe(true);
    stop();
  });
});
