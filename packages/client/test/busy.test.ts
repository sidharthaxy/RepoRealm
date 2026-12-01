import { CONFIG } from "@reporealm/shared";
import { describe, expect, it } from "vitest";
import { BUSY_NONE, busyToSend, busyUntil, countsAsBusy } from "../src/calendar/busy.ts";
import { demoAgenda } from "../src/calendar/demo.ts";
import type { CalendarEvent } from "../src/calendar/events.ts";

/**
 * Task 53.3: when a Player who shares their calendar is busy, and until when (Requirement
 * 36.5). Pure: given the events, the time, and the switch, the answer is a time or null.
 */

const MIN = 60_000;
const T = new Date(2026, 11, 1, 10, 0).getTime();
const ev = (p: Partial<CalendarEvent> = {}): CalendarEvent => ({ id: "standup", title: "Stand-up", start: T, end: T + 15 * MIN, allDay: false, htmlLink: null, joinUrl: null, kind: "default", free: false, ...p });
const at = (events: CalendarEvent[], now: number, enabled = true) => busyUntil({ enabled, events, now });

describe("busyUntil", () => {
  it("is the end of the meeting running now, only while it runs", () => {
    const e = ev();
    expect(at([e], T - 1)).toBeNull();
    expect(at([e], T)).toBe(T + 15 * MIN);
    expect(at([e], T + 14 * MIN)).toBe(T + 15 * MIN);
    expect(at([e], T + 15 * MIN)).toBeNull();
  });

  it("is null while sharing is off", () => {
    expect(at([ev()], T + MIN, false)).toBeNull();
  });

  it("skips free, all-day, Focus time, and out-of-office events", () => {
    const skipped = [ev({ id: "lunch", free: true }), ev({ id: "offsite", allDay: true, end: T + 24 * 60 * MIN }), ev({ id: "focus", kind: "focusTime" }), ev({ id: "ooo", kind: "outOfOffice" })];
    for (const e of skipped) {
      expect(countsAsBusy(e), e.id).toBe(false);
      expect(at([e], T + MIN), e.id).toBeNull();
    }
  });

  it("joins back-to-back and overlapping meetings into one stretch, but not across a gap", () => {
    const a = ev({ id: "a", end: T + 30 * MIN });
    const b = ev({ id: "b", start: T + 30 * MIN, end: T + 60 * MIN });
    const c = ev({ id: "c", start: T + 50 * MIN, end: T + 75 * MIN });
    const later = ev({ id: "later", start: T + 80 * MIN, end: T + 90 * MIN });
    expect(at([later, c, b, a], T + 5 * MIN)).toBe(T + 75 * MIN);
    expect(at([a, b, c, later], T + 76 * MIN)).toBeNull();
    expect(at([a, b, c, later], T + 85 * MIN)).toBe(T + 90 * MIN);
    // The one ending last wins when two run at once.
    expect(at([ev({ id: "long", end: T + 40 * MIN }), ev({ id: "short", end: T + 20 * MIN })], T + MIN)).toBe(T + 40 * MIN);
    // A free event in between doesn't bridge a gap.
    expect(at([a, ev({ id: "free", start: T + 30 * MIN, end: T + 90 * MIN, free: true }), later], T + MIN)).toBe(T + 30 * MIN);
  });

  it("never looks more than a day ahead", () => {
    expect(at([ev({ id: "conference", end: T + CONFIG.busyMaxMs + MIN })], T + MIN)).toBeNull();
    const day = Array.from({ length: 30 }, (_, k) => ev({ id: `m${k}`, start: T + k * 60 * MIN, end: T + (k + 1) * 60 * MIN }));
    const until = at(day, T + MIN)!;
    expect(until).toBeLessThanOrEqual(T + MIN + CONFIG.busyMaxMs);
    expect(until).toBe(T + 24 * 60 * MIN);
  });

  it("follows the Hollowmere demo calendar for Guests: busy in the stand-up, free at lunch and in Focus time", () => {
    const demo = demoAgenda(T);
    const local = (h: number, m: number) => new Date(2026, 11, 1, h, m).getTime();
    expect(at(demo, local(10, 5))).toBe(local(10, 15));
    expect(at(demo, local(13, 30))).toBeNull();
    expect(at(demo, local(16, 0))).toBeNull();
    expect(at(demo, local(14, 45))).toBe(local(15, 15));
  });
});

describe("busyToSend", () => {
  it("sends each answer once, and null once to clear it", () => {
    let shared = BUSY_NONE;
    const step = (want: number | null, link = 1) => {
      const send = busyToSend(want, shared, link);
      if (send !== undefined) shared = { until: want, link };
      return send;
    };
    expect(step(null)).toBeUndefined();
    expect(step(T + 15 * MIN)).toEqual({ until: T + 15 * MIN });
    expect(step(T + 15 * MIN)).toBeUndefined();
    expect(step(T + 30 * MIN)).toEqual({ until: T + 30 * MIN });
    expect(step(null)).toBeNull();
    expect(step(null)).toBeUndefined();
  });

  it("sends a busy time again on a new connection, and nothing when there is none", () => {
    expect(busyToSend(T, { until: T, link: 1 }, 2)).toEqual({ until: T });
    expect(busyToSend(null, { until: null, link: 1 }, 2)).toBeUndefined();
    expect(busyToSend(null, { until: T, link: 1 }, 2)).toBeNull();
  });
});
