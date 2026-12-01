import { CALENDAR_MAX_TIME, CALENDAR_MIN_TIME, CalendarEventInputSchema, type CalendarEventInput, type CalendarKind, type CalendarEvent as RrEvent } from "@reporealm/shared";
import { addLocalDays, allDayLocal, allDayStamp, atMinutes, localDateKey, minutesOfDay, parseLocalDate, parseTime, timeValue } from "./dates.ts";

/**
 * The Almanac's add and edit form (Requirement 36.2) as plain data: what the inputs hold, and
 * the `CalendarEventInput` it becomes, checked with the same schema the Server uses.
 */

export interface Draft {
  /** The event being edited, or null for a new one. */
  id: string | null;
  kind: CalendarKind;
  title: string;
  /** YYYY-MM-DD, local. */
  date: string;
  allDay: boolean;
  /** HH:MM. Deadlines and reminders use `start` only. */
  start: string;
  end: string;
  /** "me", or the id of one of the viewer's Guilds. */
  scope: string;
  link: string;
  notes: string;
  /** "none", or minutes before the start. */
  remind: string;
  /** How many days an all-day event lasts (kept from the event being edited; new ones last one day). */
  days: number;
}

export type DraftField = "kind" | "title" | "date" | "start" | "end" | "scope" | "link" | "notes" | "remind";
export type DraftErrors = Partial<Record<DraftField | "form", string>>;

export const REMIND_CHOICES: readonly (readonly [string, string])[] = [
  ["none", "No reminder"],
  ["0", "At the time"],
  ["5", "5 minutes before"],
  ["15", "15 minutes before"],
  ["30", "30 minutes before"],
  ["60", "1 hour before"],
  ["1440", "1 day before"],
];

/** A new entry's reminder: events 5 minutes before, reminders at their time, deadlines none (they get their own 5-minute toast). */
export function defaultRemind(kind: CalendarKind, allDay: boolean): string {
  if (allDay) return "none";
  return kind === "event" ? "5" : kind === "reminder" ? "0" : "none";
}

/** A blank draft on `day`, at `minutes` (rounded to the half hour) or 09:00, lasting an hour. */
export function newDraft(day: number, minutes: number | null = null, kind: CalendarKind = "event"): Draft {
  const at = minutes === null ? 9 * 60 : Math.min(23 * 60, Math.floor(minutes / 30) * 30);
  return {
    id: null,
    kind,
    title: "",
    date: localDateKey(day),
    allDay: false,
    start: timeValue(at),
    end: timeValue(Math.min(at + 60, 23 * 60 + 59)),
    scope: "me",
    link: "",
    notes: "",
    remind: defaultRemind(kind, false),
    days: 1,
  };
}

/** The form for an existing event, in the viewer's time zone. */
export function draftFromEvent(e: RrEvent): Draft {
  const day = e.allDay ? allDayLocal(e.start) : e.start;
  const end = e.end ?? e.start;
  const days = e.allDay && e.end !== undefined && e.end > e.start ? Math.max(1, Math.round((allDayLocal(e.end) - allDayLocal(e.start)) / 86_400_000)) : 1;
  return {
    id: e.id,
    kind: e.kind,
    title: e.title,
    date: localDateKey(day),
    allDay: e.allDay,
    start: e.allDay ? "09:00" : timeValue(minutesOfDay(e.start)),
    end: e.allDay || e.end === undefined ? timeValue(Math.min(minutesOfDay(e.start) + 60, 23 * 60 + 59)) : timeValue(minutesOfDay(end)),
    scope: e.scope === "guild" && e.guildId ? e.guildId : "me",
    link: e.link ?? "",
    notes: e.notes ?? "",
    remind: e.remindMinutes === null ? "none" : String(e.remindMinutes),
    days,
  };
}

const FRIENDLY: Record<DraftField, string> = {
  kind: "Pick event, deadline, or reminder.",
  title: "Give it a title (up to 120 characters).",
  date: "Pick a date between 2020 and 2100.",
  start: "Pick a time.",
  end: "The end must be after the start, at most 14 days later.",
  scope: "Pick one of your Guilds.",
  link: "Links must be full https:// addresses.",
  notes: "Notes can be up to 1,000 characters.",
  remind: "Pick a reminder.",
};

const FIELD_OF: Record<string, DraftField> = { kind: "kind", title: "title", start: "date", end: "end", allDay: "date", scope: "scope", guildId: "scope", link: "link", notes: "notes", remindMinutes: "remind" };

/** The draft as the body of `POST`/`PATCH /api/calendar/events`, or what to fix. */
export function buildInput(d: Draft): { ok: true; input: CalendarEventInput } | { ok: false; errors: DraftErrors } {
  const errors: DraftErrors = {};
  const day = parseLocalDate(d.date);
  if (day === null) errors.date = FRIENDLY.date;
  const startMin = d.allDay ? 0 : parseTime(d.start);
  if (!d.allDay && startMin === null) errors.start = FRIENDLY.start;
  const endMin = d.allDay || d.kind !== "event" ? 0 : parseTime(d.end);
  if (!d.allDay && d.kind === "event" && endMin === null) errors.end = FRIENDLY.end;
  const remind = d.remind === "none" ? null : Number(d.remind);
  if (remind !== null && !Number.isInteger(remind)) errors.remind = FRIENDLY.remind;
  if (Object.keys(errors).length > 0 || day === null || startMin === null || endMin === null) return { ok: false, errors };

  let start: number;
  let end: number | undefined;
  if (d.allDay) {
    start = allDayStamp(day);
    if (d.kind === "event" && d.days > 1) end = allDayStamp(addLocalDays(day, d.days));
  } else {
    start = atMinutes(day, startMin);
    if (d.kind === "event") {
      end = atMinutes(day, endMin);
      // An end at or before the start means the next day (an evening event running past midnight).
      if (end <= start) end = atMinutes(addLocalDays(day, 1), endMin);
    }
  }
  // A date out of range is the date's fault, not the end's.
  if (start < CALENDAR_MIN_TIME || start > CALENDAR_MAX_TIME || (end !== undefined && end > CALENDAR_MAX_TIME)) return { ok: false, errors: { date: FRIENDLY.date } };
  const link = d.link.trim();
  const notes = d.notes.trim();
  const raw = {
    scope: d.scope === "me" ? "me" : "guild",
    ...(d.scope === "me" ? {} : { guildId: d.scope }),
    kind: d.kind,
    title: d.title,
    ...(notes ? { notes } : {}),
    start,
    ...(end !== undefined ? { end } : {}),
    allDay: d.allDay,
    ...(link ? { link } : {}),
    remindMinutes: remind,
  };
  const r = CalendarEventInputSchema.safeParse(raw);
  if (r.success) return { ok: true, input: r.data };
  for (const issue of r.error.issues) {
    const field: DraftField | undefined = FIELD_OF[String(issue.path[0] ?? "")];
    if (!field) errors.form ??= issue.message;
    else errors[field] ??= FRIENDLY[field];
  }
  return { ok: false, errors };
}
