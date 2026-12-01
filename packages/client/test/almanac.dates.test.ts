import { CalendarEventInputSchema, type CalendarEvent as RrEvent } from "@reporealm/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addLocalDays, addMonths, allDayKey, allDayLocal, allDayStamp, atMinutes, HOUR, localDateKey, localIso, minutesOfDay, monthGrid, moonPhase, parseLocalDate, parseTime, sameMonth, startOfLocalDay, startOfMonth, startOfWeek, weekDays } from "../src/calendar/dates.ts";
import { entriesOnDay, placeDay, rrEntry } from "../src/calendar/model.ts";
import { fetchWindows, visibleRange } from "../src/calendar/store.ts";

/**
 * Task 53.5: the Almanac's date math (Requirement 36.1) in several time zones, across
 * daylight-saving changes (New York, London, Lord Howe's half hour) and month and year
 * boundaries. Each block switches the process time zone; the whole file can also run under
 * `TZ=…` for the rest of the suite.
 */

const ZONES = [
  { zone: "America/New_York", januaryOffset: 300 },
  { zone: "Asia/Kolkata", januaryOffset: -330 },
  { zone: "Europe/London", januaryOffset: 0 },
  { zone: "Australia/Lord_Howe", januaryOffset: -660 },
  { zone: "UTC", januaryOffset: 0 },
];
const original = process.env.TZ;
afterAll(() => {
  process.env.TZ = original;
});

const ymd = (t: number) => {
  const d = new Date(t);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
};

describe.each(ZONES)("in $zone", ({ zone, januaryOffset }) => {
  beforeAll(() => {
    process.env.TZ = zone;
  });

  it("runs in that zone", () => {
    expect(new Date(2026, 0, 15, 12).getTimezoneOffset()).toBe(januaryOffset);
  });

  it("builds every month of 2026–2028 as six weeks of consecutive local midnights from the first day of the week", () => {
    for (const firstDay of [0, 1, 6]) {
      for (let m = 0; m < 36; m++) {
        const month = new Date(2026, m, 1).getTime();
        const grid = monthGrid(month + 15 * 86_400_000, firstDay);
        expect(grid).toHaveLength(42);
        expect(new Date(grid[0]!).getDay()).toBe(firstDay);
        for (let k = 0; k < 42; k++) {
          const d = new Date(grid[k]!);
          expect(d.getHours() * 60 + d.getMinutes(), `${localDateKey(grid[k]!)}`).toBe(0);
          if (k > 0) expect(ymd(grid[k]!) - ymd(grid[k - 1]!)).toBe(86_400_000);
        }
        // The 1st sits in the first week; the last day of the month is in the grid.
        expect(grid.slice(0, 7)).toContain(startOfMonth(month));
        expect(grid).toContain(addLocalDays(addMonths(month, 1), -1));
        expect(grid.filter((d) => sameMonth(d, month)).length).toBe(new Date(2026, m + 1, 0).getDate());
      }
    }
  });

  it("moves by calendar days and months, not by 24 hours", () => {
    let day = new Date(2026, 0, 1).getTime();
    let hours = 0;
    const lengths = new Set<number>();
    for (let k = 0; k < 365; k++) {
      const next = addLocalDays(day, 1);
      lengths.add((next - day) / HOUR);
      hours += (next - day) / HOUR;
      expect(localDateKey(next)).not.toBe(localDateKey(day));
      day = next;
    }
    expect(localDateKey(day)).toBe("2027-01-01");
    expect(hours).toBe(365 * 24);
    for (const l of lengths) expect([23, 23.5, 24, 24.5, 25]).toContain(l);
    expect(localDateKey(addMonths(new Date(2026, 0, 31).getTime(), 1))).toBe("2026-02-01");
    expect(localDateKey(addMonths(new Date(2026, 11, 15).getTime(), 1))).toBe("2027-01-01");
    expect(localDateKey(addMonths(new Date(2026, 2, 31).getTime(), -1))).toBe("2026-02-01");
    expect(new Date(addMonths(new Date(2028, 0, 10).getTime(), 1)).getMonth()).toBe(1);
    expect(monthGrid(new Date(2028, 1, 10).getTime(), 1).filter((d) => sameMonth(d, new Date(2028, 1, 1).getTime()))).toHaveLength(29);
  });

  it("finds the week of a day even on clock-change days", () => {
    for (const [y, m, d] of [
      [2026, 2, 8],
      [2026, 2, 29],
      [2026, 9, 4],
      [2026, 10, 1],
      [2026, 11, 31],
    ] as const) {
      const afternoon = new Date(y, m, d, 15, 30).getTime();
      const days = weekDays(afternoon, 1);
      expect(days).toHaveLength(7);
      expect(new Date(days[0]!).getDay()).toBe(1);
      expect(days).toContain(startOfLocalDay(afternoon));
      expect(startOfWeek(afternoon, 0)).toBe(addLocalDays(startOfLocalDay(afternoon), -new Date(afternoon).getDay()));
      for (let k = 1; k < 7; k++) expect(ymd(days[k]!) - ymd(days[k - 1]!)).toBe(86_400_000);
    }
  });

  it("places times by the wall clock, also on clock-change days", () => {
    for (const [y, m, d] of [
      [2026, 2, 8],
      [2026, 2, 29],
      [2026, 3, 5],
      [2026, 9, 4],
      [2026, 10, 1],
    ] as const) {
      const day = new Date(y, m, d).getTime();
      const t = atMinutes(day, 9 * 60 + 30);
      expect(minutesOfDay(t)).toBe(570);
      expect(startOfLocalDay(t)).toBe(day);
    }
    expect(parseTime("09:05")).toBe(545);
    expect(parseTime("24:00")).toBeNull();
    expect(parseTime("9:60")).toBeNull();
    expect(parseLocalDate("2026-02-30")).toBeNull();
    expect(parseLocalDate("2026-12-05")).toBe(new Date(2026, 11, 5).getTime());
  });

  it("keeps an all-day date on the same date for everyone", () => {
    let day = new Date(2026, 0, 1).getTime();
    for (let k = 0; k < 400; k++) {
      const stamp = allDayStamp(day);
      expect(stamp % 86_400_000).toBe(0);
      expect(allDayLocal(stamp)).toBe(day);
      expect(allDayKey(stamp)).toBe(localDateKey(day));
      // A local midnight written by another client still reads as its date.
      expect(allDayKey(day)).toBe(localDateKey(day));
      day = addLocalDays(day, 1);
    }
    // The same stored Guild event shows on 5 December in every zone.
    const input = CalendarEventInputSchema.parse({ scope: "guild", guildId: "web", kind: "event", title: "Release party", start: Date.UTC(2026, 11, 5), allDay: true, remindMinutes: null });
    const event: RrEvent = { ...input, id: "e", createdBy: "p", createdByName: "Mira", updatedAt: 0, canEdit: false };
    const entry = rrEntry(event);
    const dec5 = new Date(2026, 11, 5).getTime();
    expect(entriesOnDay([entry], dec5)).toHaveLength(1);
    expect(entriesOnDay([entry], addLocalDays(dec5, -1))).toHaveLength(0);
    expect(entriesOnDay([entry], addLocalDays(dec5, 1))).toHaveLength(0);
  });

  it("writes RFC 3339 with the zone's offset", () => {
    for (const t of [Date.UTC(2026, 0, 15, 4, 30), Date.UTC(2026, 6, 1, 23, 59, 59), Date.UTC(2026, 2, 8, 7, 15)]) expect(Date.parse(localIso(t))).toBe(t);
    expect(localIso(Date.UTC(2026, 0, 15, 12))).toMatch(/^2026-01-1[56]T\d\d:[03]0:00[+-]\d\d:[03]0$/);
    expect(localIso(Date.UTC(2026, 0, 15, 12)).endsWith({ "America/New_York": "-05:00", "Asia/Kolkata": "+05:30", "Europe/London": "+00:00", "Australia/Lord_Howe": "+11:00", UTC: "+00:00" }[zone]!)).toBe(true);
  });

  it("cuts week-view chips at midnight and lays overlapping ones side by side", () => {
    const day = new Date(2026, 2, 8).getTime();
    const mk = (id: string, from: number, to: number): RrEvent => ({ id, scope: "me", kind: "event", title: id, start: from, end: to, allDay: false, remindMinutes: null, createdBy: "p", createdByName: "P", updatedAt: 0, canEdit: true });
    const late = rrEntry(mk("late", atMinutes(addLocalDays(day, -1), 23 * 60), atMinutes(day, 60)));
    const a = rrEntry(mk("a", atMinutes(day, 9 * 60), atMinutes(day, 10 * 60)));
    const b = rrEntry(mk("b", atMinutes(day, 9 * 60 + 30), atMinutes(day, 11 * 60)));
    const c = rrEntry(mk("c", atMinutes(day, 12 * 60), atMinutes(day, 12 * 60 + 5)));
    const placed = placeDay([late, a, b, c], day, 20);
    const by = Object.fromEntries(placed.map((p) => [p.entry.key, p]));
    expect(by["rr:late"]).toMatchObject({ top: 0, height: 60, lanes: 1 });
    expect(by["rr:a"]).toMatchObject({ top: 540, height: 60, lane: 0, lanes: 2 });
    expect(by["rr:b"]).toMatchObject({ top: 570, height: 90, lane: 1, lanes: 2 });
    // Short events still get a clickable height.
    expect(by["rr:c"]).toMatchObject({ top: 720, height: 20, lanes: 1 });
    expect(placeDay([late], addLocalDays(day, -1), 20)[0]).toMatchObject({ top: 23 * 60, height: 60 });
  });

  it("reads the period on screen with a week either side, in at most 62 days per request", () => {
    const now = new Date(2026, 11, 1, 10).getTime();
    for (const view of ["month", "week", "agenda"] as const) {
      const r = visibleRange(view, now, 1);
      const w = fetchWindows(r, now);
      expect(w).toHaveLength(1);
      expect(w[0]!.from).toBeLessThanOrEqual(addLocalDays(r.from, -7));
      expect(w[0]!.to).toBeGreaterThanOrEqual(addLocalDays(r.to, 7));
      expect(w[0]!.to - w[0]!.from).toBeLessThanOrEqual(62 * 86_400_000);
    }
    // Far from today: the period and the coming week, separately.
    const far = fetchWindows(visibleRange("month", new Date(2027, 5, 10).getTime(), 1), now);
    expect(far).toHaveLength(2);
    for (const w of far) expect(w.to - w.from).toBeLessThanOrEqual(62 * 86_400_000);
    expect(far[1]!.from).toBeLessThanOrEqual(startOfLocalDay(now));
  });
});

describe("the moon", () => {
  it("knows the phases of December 2026", () => {
    expect(moonPhase(Date.UTC(2026, 11, 9, 0, 52))).toBe(0);
    expect(moonPhase(Date.UTC(2026, 11, 24, 1, 28))).toBe(4);
    expect(moonPhase(Date.UTC(2026, 11, 17))).toBe(2);
    expect(moonPhase(Date.UTC(2026, 11, 1))).toBe(6);
  });
});
