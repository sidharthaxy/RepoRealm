import type { CalendarItem, CalendarEvent as RrEvent } from "@reporealm/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { allDayStamp } from "../src/calendar/dates.ts";
import { AT_TIME_GRACE_MS, dueRrToasts, FIRED_KEY, firedHash, loadFired, saveFired, type RrToast } from "../src/calendar/reminders.ts";

/**
 * Task 53.5: deadline and reminder toasts (Requirement 36.5): at an event's reminder time and
 * 5 minutes before a deadline, at most once per item, each opening the Almanac at its entry.
 */

const MIN = 60_000;
const T = new Date(2026, 12 - 1, 1, 10, 0).getTime();
const ev = (p: Partial<RrEvent> = {}): RrEvent => ({ id: "e1", scope: "me", kind: "event", title: "Stand-up", start: T, end: T + 15 * MIN, allDay: false, remindMinutes: 15, createdBy: "p", createdByName: "P", updatedAt: 0, canEdit: true, ...p });
const none = { has: () => false };

/** Run the scheduler minute by minute from `from` to `to`, remembering what fired. */
function timeline(events: RrEvent[], items: CalendarItem[], from: number, to: number, step = MIN): { at: number; toast: RrToast }[] {
  const fired = new Set<string>();
  const out: { at: number; toast: RrToast }[] = [];
  for (let t = from; t <= to; t += step) {
    for (const toast of dueRrToasts(events, items, t, fired)) {
      fired.add(toast.key);
      out.push({ at: t, toast });
    }
  }
  return out;
}

describe("dueRrToasts", () => {
  it("reminds once at an event's reminder time", () => {
    const shown = timeline([ev()], [], T - 60 * MIN, T + 60 * MIN);
    expect(shown).toHaveLength(1);
    expect(shown[0]!.at).toBe(T - 15 * MIN);
    expect(shown[0]!.toast).toMatchObject({ text: "Stand-up starts in 15 minutes · Open in Almanac (K)", icon: "reminder", open: "rr:e1" });
  });

  it("shows a late reminder until the start, an at-the-time one for a few minutes after, and none without a reminder", () => {
    expect(dueRrToasts([ev()], [], T - 2 * MIN, none).map((t) => t.text)).toEqual(["Stand-up starts in 2 minutes · Open in Almanac (K)"]);
    expect(dueRrToasts([ev()], [], T, none)).toEqual([]);
    const atTime = ev({ remindMinutes: 0 });
    expect(dueRrToasts([atTime], [], T, none).map((t) => t.text)).toEqual(["Stand-up starts now · Open in Almanac (K)"]);
    expect(dueRrToasts([atTime], [], T + AT_TIME_GRACE_MS - 1, none)).toHaveLength(1);
    expect(dueRrToasts([atTime], [], T + AT_TIME_GRACE_MS, none)).toEqual([]);
    expect(timeline([ev({ remindMinutes: null })], [], T - 60 * MIN, T + 60 * MIN)).toEqual([]);
    expect(dueRrToasts([ev({ remindMinutes: 1440 })], [], T - 1440 * MIN, none)[0]!.text).toMatch(/^Stand-up starts on \w+/);
  });

  it("reminds again when the event moves", () => {
    const fired = new Set(dueRrToasts([ev()], [], T - 10 * MIN, none).map((t) => t.key));
    expect(dueRrToasts([ev()], [], T - 9 * MIN, fired)).toEqual([]);
    expect(dueRrToasts([ev({ start: T + 30 * MIN, end: T + 45 * MIN })], [], T + 20 * MIN, fired)).toHaveLength(1);
  });

  it("warns 5 minutes before a deadline, once, beside its own reminder (one toast when that's 5 minutes too)", () => {
    const due = ev({ kind: "deadline", title: "Release notes", end: undefined, remindMinutes: 30 });
    const shown = timeline([due], [], T - 60 * MIN, T + 10 * MIN);
    expect(shown.map((s) => [(s.at - T) / MIN, s.toast.text, s.toast.icon])).toEqual([
      [-30, "Release notes is due in 30 minutes · Open in Almanac (K)", "deadline"],
      [-5, "Release notes is due in 5 minutes · Open in Almanac (K)", "deadline"],
    ]);
    expect(timeline([{ ...due, remindMinutes: 5 }], [], T - 60 * MIN, T + 10 * MIN)).toHaveLength(1);
    expect(timeline([{ ...due, remindMinutes: null }], [], T - 60 * MIN, T + 10 * MIN)).toHaveLength(1);
  });

  it("announces an all-day deadline once on its day", () => {
    const day = new Date(2026, 11, 5).getTime();
    const due = ev({ kind: "deadline", title: "Kiroween judging", allDay: true, start: allDayStamp(day), end: undefined, remindMinutes: null });
    const shown = timeline([due], [], day - 60 * MIN, day + 30 * 60 * MIN, 30 * MIN);
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ at: day, toast: { text: "Due today: Kiroween judging · Open in Almanac (K)" } });
  });

  it("warns 5 minutes before a Claim lapses, a milestone is due, and a hunt ends, opening each item", () => {
    const items: CalendarItem[] = [
      { id: "claim:ghost:web:t", source: "claim", title: "Ghost · tokens › rejects revoked", at: T },
      { id: "milestone:web#1", source: "milestone", title: "Kiroween submission due", at: T + 60 * MIN },
      { id: "hunt:web", source: "hunt", title: "Web Blood Moon Hunt ends", at: T + 120 * MIN },
    ];
    const shown = timeline([], items, T - 30 * MIN, T + 3 * 60 * MIN);
    expect(shown.map((s) => [(s.at - T) / MIN, s.toast.text, s.toast.open])).toEqual([
      [-5, "Your Claim on Ghost · tokens › rejects revoked lapses in 5 minutes · Open in Almanac (K)", "item:claim:ghost:web:t"],
      [55, "Kiroween submission due: due in 5 minutes · Open in Almanac (K)", "item:milestone:web#1"],
      [115, "Web Blood Moon Hunt ends in 5 minutes · Open in Almanac (K)", "item:hunt:web"],
    ]);
  });

  it("never reminds a Guest of the demo Guild's events", () => {
    expect(timeline([ev({ id: "demo-guild-2-0", remindMinutes: 5 }), ev({ id: "demo-guild-3-1", kind: "deadline", end: undefined })], [], T - 60 * MIN, T + 10 * MIN)).toEqual([]);
  });
});

describe("toasts remembered for the visit", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps hashed keys in sessionStorage, so a reload doesn't repeat a toast and stores no event data", () => {
    const data = new Map<string, string>();
    vi.stubGlobal("sessionStorage", { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v) });
    const [toast] = dueRrToasts([ev({ title: "Secret 1:1 with Rowan" })], [], T - 15 * MIN, none);
    const fired = loadFired();
    fired.add(firedHash(toast!.key));
    saveFired(fired);
    expect(data.get(FIRED_KEY)).not.toMatch(/Rowan|e1|Stand-up/);
    const reloaded = loadFired();
    expect(dueRrToasts([ev({ title: "Secret 1:1 with Rowan" })], [], T - 14 * MIN, { has: (k) => reloaded.has(firedHash(k)) })).toEqual([]);
    expect(firedHash("a")).toBe(firedHash("a"));
    expect(firedHash("a")).not.toBe(firedHash("b"));
  });

  it("survives blocked or junk storage", () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => "{not json",
      setItem: () => {
        throw new Error("blocked");
      },
    });
    expect(loadFired()).toEqual(new Set());
    expect(() => saveFired(new Set(["x"]))).not.toThrow();
  });
});
