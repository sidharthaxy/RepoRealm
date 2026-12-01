import type { CalendarEventInput, CalendarItem, CalendarEvent as RrEvent } from "@reporealm/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Task 53.5: the Almanac's store (Requirement 36.2–36.4, 36.10). GitHub Players read and write
 * through the REST API with their session token and Realm; edits show at once and roll back
 * with a toast when the Server refuses; Guests keep events in this browser and never call it.
 */

const T = new Date(2026, 11, 1, 10, 0).getTime();
const HOUR = 3600_000;
const E1: RrEvent = { id: "srv-1", scope: "guild", guildId: "web", kind: "event", title: "Retro", start: T + 2 * HOUR, end: T + 3 * HOUR, allDay: false, remindMinutes: 5, createdBy: "p1", createdByName: "Mira Vex", updatedAt: 1, canEdit: true };
const I1: CalendarItem = { id: "claim:ghost:web:t1", source: "claim", title: "Ghost · tokens", at: T + HOUR, repo: "web" };
const input = (p: Partial<CalendarEventInput> = {}): CalendarEventInput => ({ scope: "me", kind: "event", title: "Pumpkin carving", start: T + 4 * HOUR, end: T + 5 * HOUR, allDay: false, remindMinutes: null, ...p });

interface Req {
  method: string;
  url: URL;
  auth: string | null;
  body: unknown;
}

let requests: Req[];
let feed: { events: unknown[]; items: unknown[]; googleCalendarId: string | null };
let answer: (r: Req) => Promise<Response> | Response | null;
let data: Map<string, string>;

const json = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status });

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ now: T, toFake: ["Date"] });
  vi.stubEnv("VITE_SERVER_URL", "http://rr.test");
  requests = [];
  feed = { events: [E1], items: [I1], googleCalendarId: "c_1abc@group.calendar.google.com" };
  answer = () => null;
  data = new Map();
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v), removeItem: (k: string) => data.delete(k) };
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("sessionStorage", storage);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const r: Req = { method: init.method ?? "GET", url: new URL(url), auth: new Headers(init.headers).get("authorization"), body: init.body ? JSON.parse(String(init.body)) : undefined };
      requests.push(r);
      const custom = await answer(r);
      if (custom) return custom;
      if (r.method === "GET" && r.url.pathname === "/api/calendar") return json(200, { from: Number(r.url.searchParams.get("from")), to: Number(r.url.searchParams.get("to")), ...feed });
      return json(404, { error: { code: "not_found", message: "Not found." } });
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function load(entry: "player" | "guest" = "player") {
  const { useUi } = await import("../src/store/ui.ts");
  const store = await import("../src/calendar/store.ts");
  useUi.getState().set(entry === "player" ? { entry: { kind: "player", realmId: "gh-7", token: "rr-session" }, selfId: "p1", selfName: "Mira Vex" } : { entry: { kind: "guest" }, selfName: "Wandering Soul #7" });
  const toasts = () => useUi.getState().toasts.map((t) => t.text);
  return { ...store, useUi, toasts };
}

const titles = (events: readonly RrEvent[]) => events.map((e) => e.title).sort();

describe("a GitHub Player's Almanac", () => {
  it("reads the feed with the session token and the Realm", async () => {
    const s = await load();
    await s.refreshFeed();
    const get = requests.find((r) => r.method === "GET")!;
    expect(`${get.url.origin}${get.url.pathname}`).toBe("http://rr.test/api/calendar");
    expect(get.url.searchParams.get("realm")).toBe("gh-7");
    expect(get.auth).toBe("Bearer rr-session");
    const from = Number(get.url.searchParams.get("from"));
    const to = Number(get.url.searchParams.get("to"));
    expect(to - from).toBeLessThanOrEqual(62 * 24 * HOUR);
    expect(from).toBeLessThan(T);
    expect(s.useAlmanac.getState()).toMatchObject({ source: "server", status: "ready", events: [E1], items: [I1], googleCalendarId: "c_1abc@group.calendar.google.com" });
  });

  it("drops what doesn't read correctly in the feed", async () => {
    feed.events = [E1, { ...E1, id: "bad", kind: "party" }, { ...E1, id: "js", link: "javascript:alert(1)" }, null];
    const s = await load();
    await s.refreshFeed();
    const events = s.useAlmanac.getState().events;
    expect(events.map((e) => e.id)).toEqual(["srv-1", "js"]);
    expect(events[1]!.link).toBeUndefined();
  });

  it("shows a new event at once, then the Server's copy", async () => {
    const s = await load();
    await s.refreshFeed();
    let release: (r: Response) => void = () => undefined;
    answer = (r) => (r.method === "POST" ? new Promise<Response>((res) => (release = res)) : null);
    const saving = s.saveEvent(input());
    await vi.waitFor(() => expect(requests.some((r) => r.method === "POST")).toBe(true));
    const post = requests.find((r) => r.method === "POST")!;
    expect(post.url.pathname).toBe("/api/calendar/events");
    expect(post.url.searchParams.get("realm")).toBe("gh-7");
    expect(post.body).toEqual(input());
    expect(titles(s.useAlmanac.getState().events)).toEqual(["Pumpkin carving", "Retro"]);
    expect(s.useAlmanac.getState().events.find((e) => e.title === "Pumpkin carving")!.id).toMatch(/^tmp-/);
    const made: RrEvent = { ...input(), id: "srv-2", createdBy: "p1", createdByName: "Mira Vex", updatedAt: 2, canEdit: true };
    feed.events = [E1, made];
    release(json(201, { event: made }));
    expect(await saving).toEqual({ ok: true, id: "srv-2" });
    await vi.waitFor(() => expect(s.useAlmanac.getState().events.map((e) => e.id).sort()).toEqual(["srv-1", "srv-2"]));
    expect(s.toasts()).toEqual([]);
  });

  it("rolls back a refused add, change, or delete, with a toast saying why", async () => {
    const s = await load();
    await s.refreshFeed();
    answer = (r) => (r.method === "POST" ? json(500, { error: { message: "The database is resting." } }) : r.method === "PATCH" ? json(403, { error: { message: "Only the creator or a Guildmaster can change it." } }) : r.method === "DELETE" ? json(500) : null);
    expect(await s.saveEvent(input())).toMatchObject({ ok: false });
    expect(s.useAlmanac.getState().events).toEqual([E1]);
    const before = s.useAlmanac.getState().events[0]!;
    expect(await s.saveEvent(input({ scope: "guild", guildId: "web", title: "Retro, renamed" }), "srv-1")).toMatchObject({ ok: false });
    expect(requests.find((r) => r.method === "PATCH")!.url.pathname).toBe("/api/calendar/events/srv-1");
    expect(s.useAlmanac.getState().events).toEqual([before]);
    expect(await s.deleteEvent("srv-1")).toBe(false);
    expect(requests.find((r) => r.method === "DELETE")!.url.pathname).toBe("/api/calendar/events/srv-1");
    expect(s.useAlmanac.getState().events).toEqual([before]);
    expect(s.toasts()).toEqual(["Couldn't add the event: The database is resting.", "Couldn't save the change: Only the creator or a Guildmaster can change it.", "Couldn't delete the event: The RepoRealm server answered 500."]);
  });

  it("changes and deletes, keeping the change in view while the Server answers", async () => {
    const s = await load();
    await s.refreshFeed();
    answer = (r) => (r.method === "PATCH" ? json(200, { event: { ...E1, title: "Retro at the Tavern", updatedAt: 3 } }) : r.method === "DELETE" ? new Response(null, { status: 204 }) : null);
    feed.events = [{ ...E1, title: "Retro at the Tavern" }];
    expect(await s.saveEvent(input({ scope: "guild", guildId: "web", title: "Retro at the Tavern" }), "srv-1")).toEqual({ ok: true, id: "srv-1" });
    expect(s.useAlmanac.getState().events[0]!.title).toBe("Retro at the Tavern");
    feed.events = [];
    expect(await s.deleteEvent("srv-1")).toBe(true);
    await vi.waitFor(() => expect(s.useAlmanac.getState().events).toEqual([]));
  });

  it("tells about a failed read once, and refetches on a Guild change", async () => {
    const s = await load();
    answer = (r) => (r.method === "GET" ? json(503, { error: { message: "Down for a moment." } }) : null);
    await s.refreshFeed();
    await s.refreshFeed();
    expect(s.useAlmanac.getState()).toMatchObject({ status: "error", error: "Down for a moment." });
    expect(s.toasts()).toEqual(["Couldn't read the Almanac: Down for a moment."]);
    answer = () => null;
    const gets = requests.length;
    s.calendarNotified({ kind: "calendar", guildId: "web", text: "Mira Vex added Retro to the Web calendar" });
    await vi.waitFor(() => expect(s.useAlmanac.getState().status).toBe("ready"));
    expect(requests.length).toBeGreaterThan(gets);
    expect(s.toasts().at(-1)).toBe("Mira Vex added Retro to the Web calendar");
  });
});

describe("a Guest's Almanac", () => {
  it("keeps events in this browser with the demo Guild's week and demo items, and never calls the Server", async () => {
    const s = await load("guest");
    expect(await s.saveEvent(input())).toMatchObject({ ok: true, id: expect.stringMatching(/^local-/) });
    const st = s.useAlmanac.getState();
    expect(st.source).toBe("local");
    expect(st.events.find((e) => e.title === "Pumpkin carving")).toMatchObject({ scope: "me", canEdit: true, createdByName: "Wandering Soul #7" });
    expect(st.events.filter((e) => e.id.startsWith("demo-")).length).toBeGreaterThan(0);
    expect(st.items.map((i) => i.id)).toContain("demo-milestone-kiroween");
    expect(JSON.parse(data.get("rr.almanac.v1")!).events).toHaveLength(1);
    const id = st.events.find((e) => e.title === "Pumpkin carving")!.id;
    expect((await s.saveEvent(input({ title: "Pumpkin carving party" }), id)).ok).toBe(true);
    expect(s.useAlmanac.getState().events.find((e) => e.id === id)!.title).toBe("Pumpkin carving party");
    expect(await s.deleteEvent(id)).toBe(true);
    expect(s.useAlmanac.getState().events.some((e) => e.id === id)).toBe(false);
    // Guild events need a GitHub sign-in.
    expect(await s.saveEvent(input({ scope: "guild", guildId: "frontend" }))).toMatchObject({ ok: false });
    expect(requests).toEqual([]);
  });

  it("shows the Guest's Claims from the demo with when they lapse", async () => {
    const s = await load("guest");
    s.configureAlmanac({ entity: (id) => (id === "gremlin:hollowmere-web#34" ? ({ kind: "gremlin", id, repo: "hollowmere-web", number: 34, title: "Lantern flickers in Safari" } as never) : undefined) });
    s.trackClaims(["gremlin:hollowmere-web#34"], T);
    await s.refreshFeed();
    expect(s.useAlmanac.getState().items.find((i) => i.source === "claim")).toMatchObject({ title: "Gremlin #34 · Lantern flickers in Safari", at: T + 30 * 60_000, url: "https://github.com/hollowmere-inc/hollowmere-web/issues/34" });
    s.trackClaims([], T);
    await s.refreshFeed();
    expect(s.useAlmanac.getState().items.some((i) => i.source === "claim")).toBe(false);
  });
});
