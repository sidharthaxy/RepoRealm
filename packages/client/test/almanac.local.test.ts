import { CalendarEventInputSchema, CONFIG, type CalendarEventInput } from "@reporealm/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addLocalDays, startOfLocalDay } from "../src/calendar/dates.ts";
import { addLocal, demoGuildEvents, demoItems, KIROWEEN_DUE, loadLocal, LOCAL_KEY, LOCAL_MAX, localCalendar, parseLocal, removeLocal, serializeLocal, touches, updateLocal, viewLocal, type StoredEvent } from "../src/calendar/local.ts";

/**
 * Task 53.5: the Almanac for Guests and the offline demo (Requirement 36.10). Events stay in
 * this browser under `rr.almanac.v1`, checked with the Server's schema; demo items come from
 * the demo's state.
 */

const T = new Date(2026, 11, 1, 10, 0).getTime();
const input = (p: Partial<CalendarEventInput> = {}): CalendarEventInput => ({ scope: "me", kind: "event", title: "Pumpkin carving", start: T, end: T + 3600_000, allDay: false, remindMinutes: 5, ...p });

describe("local events (pure)", () => {
  it("adds, changes, and deletes, validating each with the Server's schema", () => {
    const a = addLocal([], input(), "local-a", 1);
    expect(a).toMatchObject({ ok: true, event: { id: "local-a", title: "Pumpkin carving", updatedAt: 1 } });
    if (!a.ok) return;
    const b = addLocal(a.list, input({ title: "Lich watch", kind: "deadline", end: undefined }), "local-b", 2);
    expect(b.ok && b.list.map((e) => e.id)).toEqual(["local-a", "local-b"]);
    if (!b.ok) return;
    const c = updateLocal(b.list, "local-a", input({ title: "Pumpkin carving party", link: "https://example.com/party" }), 3);
    expect(c.ok && c.list[0]).toMatchObject({ id: "local-a", title: "Pumpkin carving party", link: "https://example.com/party", updatedAt: 3 });
    if (!c.ok) return;
    const d = removeLocal(c.list, "local-b");
    expect(d.ok && d.list.map((e) => e.id)).toEqual(["local-a"]);
    expect(removeLocal(c.list, "nope")).toMatchObject({ ok: false });
    expect(updateLocal(c.list, "nope", input(), 4)).toMatchObject({ ok: false });
  });

  it("refuses invalid events, Guild events, and more than 500", () => {
    expect(addLocal([], input({ title: "  " }), "local-x", 1)).toMatchObject({ ok: false });
    expect(addLocal([], input({ link: "http://plain.example" }), "local-x", 1)).toMatchObject({ ok: false });
    expect(addLocal([], { ...input(), sneaky: true }, "local-x", 1)).toMatchObject({ ok: false });
    expect(addLocal([], input({ scope: "guild", guildId: "frontend" }), "local-x", 1)).toMatchObject({ ok: false, message: expect.stringMatching(/Guild events need a GitHub sign-in/) });
    const full = Array.from({ length: LOCAL_MAX }, (_, k) => ({ ...input(), id: `local-${k}`, updatedAt: 0 }) as StoredEvent);
    expect(addLocal(full, input(), "local-new", 1)).toMatchObject({ ok: false, message: expect.stringMatching(/at most 500/) });
  });

  it("round-trips through storage and drops anything that doesn't read back", () => {
    const a = addLocal([], input({ notes: "Bring candles" }), "local-a", 1);
    if (!a.ok) throw new Error("add failed");
    expect(parseLocal(serializeLocal(a.list))).toEqual(a.list);
    for (const junk of [null, "", "{oops", "[]", JSON.stringify({ v: 2, events: a.list }), JSON.stringify({ v: 1, events: "nope" })]) expect(parseLocal(junk)).toEqual([]);
    const mixed = JSON.stringify({ v: 1, events: [a.list[0], { ...a.list[0] }, { ...a.list[0], id: "local-b", title: "" }, { ...a.list[0], id: "../../etc", title: "x" }, { ...a.list[0], id: "local-c", scope: "guild", guildId: "g" }, { ...a.list[0], id: "local-d", extra: 1 }, 7, null] });
    expect(parseLocal(mixed).map((e) => e.id)).toEqual(["local-a"]);
  });

  it("shows a stored event to its Guest as theirs, editable, never a Guild's", () => {
    const a = addLocal([], input(), "local-a", 9);
    if (!a.ok) throw new Error("add failed");
    expect(viewLocal(a.event, "Wandering Soul #7")).toMatchObject({ id: "local-a", scope: "me", createdByName: "Wandering Soul #7", canEdit: true, updatedAt: 9 });
  });

  it("finds events and moments in a range, with a day of slack for all-day dates", () => {
    const day = Date.UTC(2026, 11, 5);
    expect(touches({ start: day, allDay: true }, day - 12 * 3600_000, day)).toBe(true);
    expect(touches({ start: T, allDay: false }, T, T + 1)).toBe(true);
    expect(touches({ start: T, allDay: false }, T + 1, T + 2)).toBe(false);
    expect(touches({ start: T, end: T + 3600_000, allDay: false }, T + 1800_000, T + 7200_000)).toBe(true);
  });
});

describe("localCalendar in this browser", () => {
  let data: Map<string, string>;
  let failWrites: boolean;
  beforeEach(() => {
    data = new Map();
    failWrites = false;
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (failWrites) throw new Error("QuotaExceededError");
        data.set(k, v);
      },
      removeItem: (k: string) => data.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("keeps a Guest's events under rr.almanac.v1 across reloads", () => {
    const made = localCalendar.create(input(), T);
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    expect(made.event.id).toMatch(/^local-/);
    expect(JSON.parse(data.get(LOCAL_KEY)!)).toMatchObject({ v: 1, events: [{ id: made.event.id, title: "Pumpkin carving" }] });
    expect(loadLocal().map((e) => e.title)).toEqual(["Pumpkin carving"]);
    expect(localCalendar.update(made.event.id, input({ title: "Carving, part two" })).ok).toBe(true);
    expect(loadLocal()[0]!.title).toBe("Carving, part two");
    expect(localCalendar.remove(made.event.id)).toEqual({ ok: true });
    expect(loadLocal()).toEqual([]);
    // Two events made in the same millisecond get different ids.
    const x = localCalendar.create(input(), T);
    const y = localCalendar.create(input(), T);
    expect(x.ok && y.ok && x.event.id !== y.event.id).toBe(true);
  });

  it("says so when the browser's storage is full", () => {
    failWrites = true;
    expect(localCalendar.create(input(), T)).toMatchObject({ ok: false, message: expect.stringMatching(/storage is full/) });
  });
});

describe("the Hollowmere demo items", () => {
  it("puts the Kiroween milestone at 5 December, 03:30 IST (4 December, 2:00 PM PT)", () => {
    const items = demoItems({ claims: [], hunt: null });
    expect(items).toEqual([expect.objectContaining({ id: "demo-milestone-kiroween", source: "milestone", title: "Kiroween submission due", at: KIROWEEN_DUE })]);
    const parts = (zone: string) => Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(KIROWEEN_DUE).filter((p) => p.type !== "literal").map((p) => [p.type, Number(p.value)]));
    expect(parts("Asia/Kolkata")).toEqual({ day: 5, month: 12, hour: 3, minute: 30 });
    expect(parts("America/Los_Angeles")).toEqual({ day: 4, month: 12, hour: 14, minute: 0 });
    expect(items[0]!.url).toMatch(/^https:\/\//);
  });

  it("shows when the Guest's Claims lapse and when a running hunt ends", () => {
    const since = Date.UTC(2026, 11, 1, 9, 0, 20);
    const items = demoItems({ claims: [{ id: "ghost:web:x", title: "Ghost · brew › steeps", repo: "hollowmere-web", since }], hunt: { guildId: "frontend", guildName: "Frontend", endsAt: Date.UTC(2026, 11, 1, 10, 0, 29) } });
    expect(items.find((i) => i.source === "claim")).toMatchObject({ id: "claim:ghost:web:x", at: Date.UTC(2026, 11, 1, 9, 31), repo: "hollowmere-web" });
    expect(items.find((i) => i.source === "claim")!.at - since).toBeGreaterThanOrEqual(CONFIG.claimTimeoutMs);
    expect(items.find((i) => i.source === "hunt")).toMatchObject({ id: "hunt:frontend", title: "Frontend Blood Moon Hunt ends", at: Date.UTC(2026, 11, 1, 10, 0) });
  });

  it("gives the demo Guild a read-only week of its own, the same all day, valid for the Server", () => {
    const morning = new Date(2026, 11, 1, 8).getTime();
    const week = demoGuildEvents(morning);
    expect(week).toEqual(demoGuildEvents(new Date(2026, 11, 1, 23, 30).getTime()));
    expect(new Set(week.map((e) => e.id)).size).toBe(week.length);
    for (const e of week) {
      expect(e.id.startsWith("demo-")).toBe(true);
      expect(e).toMatchObject({ scope: "guild", guildId: "frontend", canEdit: false });
      const { id: _i, createdBy: _c, createdByName: _n, updatedAt: _u, canEdit: _e, ...body } = e;
      expect(CalendarEventInputSchema.safeParse(body).success, e.title).toBe(true);
      expect(e.start).toBeGreaterThanOrEqual(startOfLocalDay(morning) - 86_400_000);
      expect(e.start).toBeLessThan(addLocalDays(startOfLocalDay(morning), 7));
    }
    expect(week.map((e) => e.kind).sort()).toEqual(["deadline", "event", "event", "reminder"]);
  });
});
