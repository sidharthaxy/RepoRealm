import { addLocalDays, startOfLocalDay, type CalendarEvent, type CalendarEventKind } from "./events.ts";

/**
 * The Hollowmere Inc. demo calendar for Guests and the offline demo (Requirement 36.7): the
 * same week whenever you look, placed on the viewer's own local dates. Its links go to
 * Google's own pages (that day in Google Calendar, the Meet home page), never to a meeting.
 */

interface DemoItem {
  /** Days after today. */
  day: number;
  /** Local start and end as [hour, minute]; all day when missing. */
  at?: readonly [number, number];
  until?: readonly [number, number];
  title: string;
  kind?: CalendarEventKind;
  free?: boolean;
  meet?: boolean;
}

const WEEK: readonly DemoItem[] = [
  { day: 0, at: [10, 0], until: [10, 15], title: "Stand-up", meet: true },
  { day: 0, at: [11, 30], until: [12, 30], title: "Pairing on the tokens Ghost", meet: true },
  { day: 0, at: [13, 0], until: [14, 0], title: "Lunch at the Tavern", free: true },
  { day: 0, at: [14, 30], until: [15, 15], title: "Lich post-mortem", meet: true },
  { day: 0, at: [15, 30], until: [17, 0], title: "Focus time", kind: "focusTime" },
  { day: 0, at: [18, 0], until: [18, 45], title: "Kiroween demo rehearsal", meet: true },
  { day: 1, at: [10, 0], until: [10, 15], title: "Stand-up", meet: true },
  { day: 1, at: [14, 0], until: [16, 0], title: "Blood Moon Hunt (bug bash)", meet: true },
  { day: 2, at: [9, 30], until: [12, 0], title: "Focus time", kind: "focusTime" },
  { day: 2, at: [16, 0], until: [16, 45], title: "Guild retro", meet: true },
  { day: 3, title: "Kiroween judging", free: true },
  { day: 4, title: "Out of office", kind: "outOfOffice" },
];

const MEET_HOME = "https://meet.google.com/";
const pad = (n: number) => String(n).padStart(2, "0");

/** The demo week for the local day containing `now` (the time of day doesn't matter). */
export function demoAgenda(now: number): CalendarEvent[] {
  const today = startOfLocalDay(now);
  return WEEK.map((it, k) => {
    const date = new Date(addLocalDays(today, it.day));
    const [y, m, d] = [date.getFullYear(), date.getMonth(), date.getDate()];
    const at = (hm: readonly [number, number]) => new Date(y, m, d, hm[0], hm[1]).getTime();
    const allDay = !it.at || !it.until;
    return {
      id: `demo-${y}${pad(m + 1)}${pad(d)}-${k}`,
      title: it.title,
      start: allDay ? date.getTime() : at(it.at!),
      end: allDay ? addLocalDays(date.getTime(), 1) : at(it.until!),
      allDay,
      htmlLink: `https://calendar.google.com/calendar/r/day/${y}/${m + 1}/${d}`,
      joinUrl: it.meet ? MEET_HOME : null,
      kind: it.kind ?? "default",
      free: !!it.free,
    };
  });
}
