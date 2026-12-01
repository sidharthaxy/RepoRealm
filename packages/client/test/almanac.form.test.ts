import type { CalendarEvent as RrEvent } from "@reporealm/shared";
import { describe, expect, it } from "vitest";
import { addLocalDays, allDayStamp, atMinutes } from "../src/calendar/dates.ts";
import { buildInput, defaultRemind, draftFromEvent, newDraft, type Draft } from "../src/calendar/form.ts";

/**
 * Task 53.5: the add and edit form (Requirement 36.2). A draft becomes the exact body the REST
 * API takes, checked with `CalendarEventInputSchema`; what's wrong maps to the field to fix.
 */

const DAY = new Date(2026, 11, 4).getTime();
const draft = (p: Partial<Draft> = {}): Draft => ({ ...newDraft(DAY, 10 * 60), title: "Lich post-mortem", ...p });

describe("a new draft", () => {
  it("starts at the half hour clicked (or 09:00), lasts an hour, and picks a reminder by kind", () => {
    expect(newDraft(DAY, 10 * 60 + 47)).toMatchObject({ id: null, kind: "event", date: "2026-12-04", start: "10:30", end: "11:30", scope: "me", remind: "5", allDay: false, days: 1 });
    expect(newDraft(DAY, null)).toMatchObject({ start: "09:00", end: "10:00" });
    expect(newDraft(DAY, 23 * 60 + 40)).toMatchObject({ start: "23:00", end: "23:59" });
    expect([defaultRemind("event", false), defaultRemind("deadline", false), defaultRemind("reminder", false), defaultRemind("event", true)]).toEqual(["5", "none", "0", "none"]);
  });
});

describe("buildInput", () => {
  it("makes a timed event in the viewer's time zone", () => {
    const r = buildInput(draft({ notes: "  Bring the scrolls  ", link: " https://github.com/crypt-keepers/web/pull/7 " }));
    expect(r).toEqual({
      ok: true,
      input: { scope: "me", kind: "event", title: "Lich post-mortem", notes: "Bring the scrolls", start: atMinutes(DAY, 600), end: atMinutes(DAY, 660), allDay: false, link: "https://github.com/crypt-keepers/web/pull/7", remindMinutes: 5 },
    });
  });

  it("runs an event past midnight when it ends before it starts", () => {
    const r = buildInput(draft({ start: "23:00", end: "01:00" }));
    expect(r.ok && r.input.end! - r.input.start).toBe(2 * 3600_000);
    expect(r.ok && r.input.end).toBe(atMinutes(addLocalDays(DAY, 1), 60));
  });

  it("stores all-day dates as UTC midnights, and keeps a multi-day span", () => {
    const one = buildInput(draft({ allDay: true }));
    expect(one).toMatchObject({ ok: true, input: { allDay: true, start: allDayStamp(DAY) } });
    expect(one.ok && one.input.end).toBeUndefined();
    expect(buildInput(draft({ allDay: true, days: 3 }))).toMatchObject({ ok: true, input: { start: allDayStamp(DAY), end: allDayStamp(addLocalDays(DAY, 3)) } });
  });

  it("gives deadlines and reminders a moment, never an end", () => {
    const d = buildInput(draft({ kind: "deadline", start: "17:00", end: "18:00", remind: "none" }));
    expect(d).toMatchObject({ ok: true, input: { kind: "deadline", start: atMinutes(DAY, 17 * 60), remindMinutes: null } });
    expect(d.ok && d.input.end).toBeUndefined();
    expect(buildInput(draft({ kind: "reminder", remind: "0" }))).toMatchObject({ ok: true, input: { kind: "reminder", remindMinutes: 0 } });
  });

  it("makes a Guild event for one of the viewer's Guilds", () => {
    expect(buildInput(draft({ scope: "web" }))).toMatchObject({ ok: true, input: { scope: "guild", guildId: "web" } });
  });

  it("points at the field to fix", () => {
    const fails = (p: Partial<Draft>) => {
      const r = buildInput(draft(p));
      return r.ok ? null : r.errors;
    };
    expect(fails({ title: "   " })).toEqual({ title: expect.stringMatching(/title/) });
    expect(fails({ title: "x".repeat(121) })).toEqual({ title: expect.any(String) });
    expect(fails({ link: "http://example.com" })).toEqual({ link: expect.stringMatching(/https/) });
    expect(fails({ link: "javascript:alert(1)" })).toEqual({ link: expect.any(String) });
    expect(fails({ date: "2026-02-30" })).toEqual({ date: expect.any(String) });
    expect(fails({ date: "2019-12-31" })).toEqual({ date: expect.any(String) });
    expect(fails({ start: "25:00" })).toEqual({ start: expect.any(String) });
    expect(fails({ end: "" })).toEqual({ end: expect.any(String) });
    expect(fails({ notes: "n".repeat(1001) })).toEqual({ notes: expect.any(String) });
    expect(fails({ allDay: true, days: 15 })).toEqual({ end: expect.stringMatching(/14 days/) });
    expect(fails({ remind: "soon" })).toEqual({ remind: expect.any(String) });
    expect(fails({ remind: String(8 * 24 * 60) })).toEqual({ remind: expect.any(String) });
  });
});

describe("editing", () => {
  const base: Omit<RrEvent, "kind" | "start" | "allDay"> = { id: "e1", scope: "guild", guildId: "web", title: "Retro", remindMinutes: 15, createdBy: "p", createdByName: "Mira", updatedAt: 0, canEdit: true, link: "https://example.com/r", notes: "Snacks" };

  it("opens an event in the form and saves it back unchanged", () => {
    const timed: RrEvent = { ...base, kind: "event", start: atMinutes(DAY, 16 * 60), end: atMinutes(DAY, 16 * 60 + 45), allDay: false };
    const d = draftFromEvent(timed);
    expect(d).toMatchObject({ id: "e1", date: "2026-12-04", start: "16:00", end: "16:45", scope: "web", remind: "15", link: "https://example.com/r", notes: "Snacks" });
    const { id: _i, createdBy: _c, createdByName: _n, updatedAt: _u, canEdit: _e, ...body } = timed;
    expect(buildInput(d)).toEqual({ ok: true, input: body });
    const multi: RrEvent = { ...base, kind: "event", start: allDayStamp(DAY), end: allDayStamp(addLocalDays(DAY, 2)), allDay: true, remindMinutes: null };
    const m = draftFromEvent(multi);
    expect(m).toMatchObject({ allDay: true, days: 2, remind: "none" });
    expect(buildInput(m)).toMatchObject({ ok: true, input: { start: multi.start, end: multi.end } });
    const deadline: RrEvent = { ...base, kind: "deadline", start: atMinutes(DAY, 9 * 60 + 15), allDay: false };
    expect(buildInput(draftFromEvent(deadline))).toMatchObject({ ok: true, input: { kind: "deadline", start: deadline.start } });
  });
});
