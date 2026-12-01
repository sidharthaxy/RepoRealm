/** Calendar settings kept on this device: only these four switches, never calendar data. */

export interface CalendarPrefs {
  calendarReminders: boolean;
  focusSeal: boolean;
  shareBusy: boolean;
  /** Copy RepoRealm events and deadlines into the "RepoRealm" Google calendar (needs a click to connect each visit). */
  googleSync: boolean;
}

export const CALENDAR_PREFS_KEY = "rr.calendar";
export const DEFAULT_CALENDAR: CalendarPrefs = { calendarReminders: true, focusSeal: false, shareBusy: false, googleSync: false };

const flag = (v: unknown, fallback: boolean): boolean => (typeof v === "boolean" ? v : fallback);

/** Read stored prefs; anything missing or invalid falls back to the default. */
export function parseCalendarPrefs(raw: string | null): CalendarPrefs {
  if (!raw) return { ...DEFAULT_CALENDAR };
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_CALENDAR };
  }
  if (!v || typeof v !== "object") return { ...DEFAULT_CALENDAR };
  const o = v as Record<string, unknown>;
  return {
    calendarReminders: flag(o.calendarReminders, DEFAULT_CALENDAR.calendarReminders),
    focusSeal: flag(o.focusSeal, DEFAULT_CALENDAR.focusSeal),
    shareBusy: flag(o.shareBusy, DEFAULT_CALENDAR.shareBusy),
    googleSync: flag(o.googleSync, DEFAULT_CALENDAR.googleSync),
  };
}

export function pickCalendarPrefs(p: CalendarPrefs): CalendarPrefs {
  return { calendarReminders: p.calendarReminders, focusSeal: p.focusSeal, shareBusy: p.shareBusy, googleSync: p.googleSync };
}

export function loadCalendarPrefs(): CalendarPrefs {
  try {
    return parseCalendarPrefs(globalThis.localStorage?.getItem(CALENDAR_PREFS_KEY) ?? null);
  } catch {
    return { ...DEFAULT_CALENDAR };
  }
}

export function saveCalendarPrefs(p: CalendarPrefs): void {
  try {
    globalThis.localStorage?.setItem(CALENDAR_PREFS_KEY, JSON.stringify(pickCalendarPrefs(p)));
  } catch {
    // Storage can be full or blocked (private mode); the setting still applies for this visit.
  }
}
