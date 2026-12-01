import { z } from "zod";

/**
 * The RepoRealm calendar (the Almanac, Requirement 36): events Players add (personal or for a
 * Guild) and read-only items derived from Realm state (claims, milestone deadlines, Blood Moon
 * Hunts). The Server stores RepoRealm events only; Google events never reach it.
 */

export type CalendarScope = "me" | "guild";
export type CalendarKind = "event" | "deadline" | "reminder";

/** An event a Player added, as one viewer sees it. Times are epoch milliseconds. */
export interface CalendarEvent {
  id: string;
  scope: CalendarScope;
  /** The Guild of a Guild event. */
  guildId?: string;
  kind: CalendarKind;
  title: string;
  notes?: string;
  start: number;
  /** Only events have an end; deadlines and reminders are a moment. */
  end?: number;
  allDay: boolean;
  /** An https link (an issue, a pull request, a doc). */
  link?: string;
  /** Minutes before `start` to remind; null for no reminder. */
  remindMinutes: number | null;
  createdBy: string;
  createdByName: string;
  updatedAt: number;
  /** The viewer may edit or delete it: its creator, or a Guildmaster of its Guild. */
  canEdit: boolean;
}

/** A read-only item from RepoRealm state, shown beside events. */
export interface CalendarItem {
  id: string;
  source: "claim" | "milestone" | "hunt";
  title: string;
  /** When it is due (a claim's expiry, a milestone's due date, a hunt's end). */
  at: number;
  repo?: string;
  url?: string;
  detail?: string;
}

export interface CalendarFeed {
  from: number;
  to: number;
  events: CalendarEvent[];
  items: CalendarItem[];
  /** The Google calendar RepoRealm created for this Player, so every device syncs to the same one. */
  googleCalendarId: string | null;
}

/** Times RepoRealm accepts: 2020 to 2100. */
export const CALENDAR_MIN_TIME = Date.UTC(2020, 0, 1);
export const CALENDAR_MAX_TIME = Date.UTC(2100, 0, 1);
export const CALENDAR_MAX_EVENT_MS = 14 * 24 * 60 * 60_000;
export const CALENDAR_MAX_RANGE_MS = 62 * 24 * 60 * 60_000;
export const CALENDAR_LIMITS = { perPlayer: 500, perGuild: 2000 } as const;

const time = z.number().int().min(CALENDAR_MIN_TIME).max(CALENDAR_MAX_TIME);
const httpsUrl = z
  .string()
  .trim()
  .max(500)
  .url()
  .refine((u) => u.startsWith("https://"), "links must start with https://");

/** Body of `POST /api/calendar/events` and `PATCH /api/calendar/events/:id`. */
export const CalendarEventInputSchema = z
  .object({
    scope: z.enum(["me", "guild"]),
    guildId: z.string().min(1).max(100).optional(),
    kind: z.enum(["event", "deadline", "reminder"]),
    title: z.string().trim().min(1).max(120),
    notes: z.string().trim().max(1000).optional(),
    start: time,
    end: time.optional(),
    allDay: z.boolean(),
    link: httpsUrl.optional(),
    remindMinutes: z.number().int().min(0).max(7 * 24 * 60).nullable(),
  })
  .strict()
  .refine((e) => (e.scope === "guild") === !!e.guildId, { message: "a Guild event needs guildId, a personal one must not have it", path: ["guildId"] })
  .refine((e) => e.end === undefined || e.kind === "event", { message: "only events have an end", path: ["end"] })
  .refine((e) => e.end === undefined || (e.end > e.start && e.end - e.start <= CALENDAR_MAX_EVENT_MS), { message: "end must be after start, within 14 days", path: ["end"] });
export type CalendarEventInput = z.infer<typeof CalendarEventInputSchema>;

/** Query of `GET /api/calendar`. */
export const CalendarRangeSchema = z
  .object({ from: z.coerce.number().pipe(time), to: z.coerce.number().pipe(time) })
  .refine((r) => r.to > r.from && r.to - r.from <= CALENDAR_MAX_RANGE_MS, { message: "the range must be positive and at most 62 days", path: ["to"] });

/** Body of `PUT /api/calendar/google`: the ID of the calendar RepoRealm created in the Player's Google account. */
export const GoogleCalendarIdSchema = z
  .object({ calendarId: z.string().regex(/^[a-z0-9._-]{1,200}@group\.calendar\.google\.com$/).nullable() })
  .strict();
