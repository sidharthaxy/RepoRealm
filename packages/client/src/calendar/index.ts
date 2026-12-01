import { game } from "../game/Game.ts";
import { useUi, type CalendarState } from "../store/ui.ts";
import { BUSY_NONE, busyToSend, busyUntil, formatBusyUntil, type BusyShared } from "./busy.ts";
import { demoAgenda } from "./demo.ts";
import { fetchAgenda, refreshDue, startOfLocalDay, type CalendarEvent } from "./events.ts";
import { FOCUS_IDLE, focusStep, type FocusMemory } from "./focus.ts";
import { getToken, googleClientId, hasToken, requestToken, revokeToken, type TokenResult } from "./google.ts";
import { dueReminders, reminderKey, reminderText } from "./reminders.ts";

/**
 * The Client's calendar (Requirement 36): connects Google Calendar in the browser and reads it
 * every 5 minutes, keeps the Hollowmere demo calendar for Guests, and runs reminders,
 * Focus-time sealing, and busy sharing on a timer. Only the Sealed_Chamber switch (a boolean)
 * and, when the Player opts in, "busy until <time>" reach the Server.
 */

const TICK_MS = 15_000;
/** How long a seal the Client asked for may take to come back from the host. */
const ECHO_MS = 5000;
const EXPIRED = "Your Google sign-in expired. Reconnect to see changes.";

const ui = () => useUi.getState();
const patch = (p: Partial<CalendarState>) => ui().set({ calendar: { ...ui().calendar, ...p } });
const visible = () => typeof document === "undefined" || document.visibilityState === "visible";
const clock = (t: number) => new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(t);

/** A signed-in GitHub Player. Guests (and so the offline demo) only ever see the demo calendar. */
export const isPlayerEntry = () => ui().entry?.kind === "player";

let timer: ReturnType<typeof setInterval> | null = null;
let soonTimer: ReturnType<typeof setTimeout> | null = null;
let unsubscribe: (() => void) | null = null;
/** Bumped on every connect and disconnect, so a late answer from an older one is ignored. */
let generation = 0;
let fetching = false;
let lastAttempt: number | null = null;
let demoDay = -1;
const reminded = new Set<string>();
let focus: FocusMemory = FOCUS_IDLE;
let expected: { sealed: boolean; until: number } | null = null;
/** The busy time the host was last told (Requirement 36.5), and on which connection. */
let busyShared: BusyShared = BUSY_NONE;
/** Bumped on every fresh connection: a host that saw the Player leave has forgotten their busy time. */
let link = 0;

/** Run while the world is open; returns the stop function (for a React effect). */
export function startCalendar(): () => void {
  if (timer === null) {
    // The Google token belongs to the signed-in Player: a Guest entry never inherits it.
    if (!isPlayerEntry() && hasToken()) void disconnectCalendar();
    // The world may be another one now: tell it again if the Player is busy.
    busyShared = BUSY_NONE;
    timer = setInterval(tick, TICK_MS);
    document.addEventListener("visibilitychange", onVisibility);
    unsubscribe = useUi.subscribe((s, prev) => {
      if (s.entry !== prev.entry && s.entry?.kind !== "player" && hasToken()) void disconnectCalendar();
      if (s.connection !== prev.connection && (s.connection === "online" || s.connection === "offline")) link++;
      if (
        s.calendar.events !== prev.calendar.events ||
        s.settings.focusSeal !== prev.settings.focusSeal ||
        s.settings.calendarReminders !== prev.settings.calendarReminders ||
        s.settings.shareBusy !== prev.settings.shareBusy ||
        s.connection !== prev.connection ||
        s.areaId !== prev.areaId
      )
        soon();
    });
    tick();
  }
  return stopCalendar;
}

function stopCalendar(): void {
  if (timer !== null) clearInterval(timer);
  if (soonTimer !== null) clearTimeout(soonTimer);
  timer = soonTimer = null;
  document.removeEventListener("visibilitychange", onVisibility);
  unsubscribe?.();
  unsubscribe = null;
}

function onVisibility(): void {
  if (visible()) tick();
}

function soon(): void {
  if (timer === null || soonTimer !== null) return;
  soonTimer = setTimeout(() => {
    soonTimer = null;
    tick();
  }, 0);
}

function showDemo(now: number): void {
  demoDay = startOfLocalDay(now);
  patch({ source: "demo", events: demoAgenda(now), lastUpdated: now });
}

/** Reminders and Focus time follow the Player's own calendar, or the demo calendar for Guests. */
function automationEvents(): readonly CalendarEvent[] {
  const { source, events } = ui().calendar;
  if (source === "google") return isPlayerEntry() ? events : [];
  // A Player looking at the demo week (not connected yet) gets no demo reminders or seals.
  return isPlayerEntry() ? [] : events;
}

function tick(): void {
  const now = Date.now();
  const cal = ui().calendar;
  // The demo week follows the viewer's date across midnight.
  if (cal.source === "demo" && (demoDay !== startOfLocalDay(now) || cal.events.length === 0)) showDemo(now);
  if ((cal.status === "connected" || cal.status === "error") && hasToken()) {
    // Renewing needs a click (Google opens a window), so it waits for the next Almanac open.
    if (!getToken(now)) patch({ status: "expired", message: EXPIRED });
    else if (visible() && refreshDue(lastAttempt, now)) void refresh();
  }
  const s = ui();
  const events = automationEvents();
  // A toast nobody sees is wasted: reminders wait for the tab to be visible (still before the start).
  if (s.settings.calendarReminders && visible()) {
    for (const e of dueReminders(events, now, reminded)) {
      reminded.add(reminderKey(e));
      s.toast(reminderText(e, now, s.calendar.source === "demo"), "calendar");
    }
  }
  if (!game.ready) return;
  shareBusy(events, now);
  // Until the host echoes a seal the Client asked for, count it as done.
  const sealed = expected && now < expected.until ? expected.sealed : s.sealed;
  const step = focusStep({ enabled: s.settings.focusSeal, events, now, sealed, memory: focus });
  focus = step.memory;
  if (!step.action) return;
  const on = step.action === "seal";
  expected = { sealed: on, until: now + ECHO_MS };
  game.act({ type: "settings", sealed: on });
  if (on && step.event) s.toast(`Focus time until ${clock(step.event.end)}: entering the Sealed Chamber`, "door");
}

/**
 * Busy sharing (Requirement 36.5, off by default): while a meeting runs, tell the host only
 * "busy until <time>"; clear it when the meeting ends or the Player stops sharing. Each answer
 * is sent once, and again after a reconnect.
 */
function shareBusy(events: readonly CalendarEvent[], now: number): void {
  const s = ui();
  const want = busyUntil({ enabled: s.settings.shareBusy, events, now });
  const send = busyToSend(want, busyShared, link);
  if (send === undefined) return;
  const started = want !== null && busyShared.until === null;
  busyShared = { until: want, link };
  game.act({ type: "settings", busy: send });
  if (started) s.toast(`In a meeting until ${formatBusyUntil(want)}: teammates see you're busy, never the event`, "calendar");
}

async function refresh(): Promise<void> {
  const token = getToken();
  if (!token || fetching) return;
  fetching = true;
  lastAttempt = Date.now();
  const gen = generation;
  try {
    const r = await fetchAgenda(token, Date.now());
    if (gen !== generation || !isPlayerEntry()) return;
    if (r.ok) patch({ status: "connected", source: "google", events: r.events, lastUpdated: Date.now(), message: null });
    else if (r.expired) patch({ status: "expired", message: EXPIRED });
    else patch({ status: "error", message: r.message });
  } finally {
    fetching = false;
  }
}

/**
 * Connect Google Calendar, or renew an expired sign-in. Call it straight from a click or key
 * press: Google opens a window, which browsers allow only during a user gesture.
 */
export function connectCalendar(): void {
  if (!isPlayerEntry() || !googleClientId()) return;
  const gen = ++generation;
  // Holding a token (even an expired one) means this is a renewal: Google asks again only if it must.
  const renew = hasToken();
  patch({ status: "connecting", message: null });
  void requestToken(renew).then((r) => onToken(r, gen));
}

function onToken(r: TokenResult, gen: number): void {
  if (gen !== generation) return;
  if (!r.ok) {
    if (r.reason !== "superseded") patch({ status: hasToken() ? "expired" : "disconnected", message: r.message });
    return;
  }
  if (!isPlayerEntry()) {
    void revokeToken();
    return;
  }
  // First connect: "Reading your calendar…" until the events arrive. A renewal keeps the last ones.
  const first = ui().calendar.source !== "google";
  patch({ status: "connected", message: null, ...(first ? { source: "google" as const, events: [], lastUpdated: null } : {}) });
  lastAttempt = null;
  void refresh();
}

/** Disconnect: forget the token, revoke Google's grant, and go back to the demo calendar. */
export async function disconnectCalendar(): Promise<void> {
  const gen = ++generation;
  const had = hasToken();
  const revoked = revokeToken();
  lastAttempt = null;
  patch({ status: googleClientId() ? "disconnected" : "unconfigured", message: null });
  showDemo(Date.now());
  if (had && !(await revoked) && gen === generation) patch({ message: "Disconnected here, but Google didn't confirm the revoke. Remove RepoRealm under Third-party connections in your Google Account if it's still listed." });
}

/** "Try again" after an error: read again with a fresh token, or reconnect without one. */
export function retryCalendar(): void {
  if (getToken()) {
    lastAttempt = null;
    void refresh();
  } else connectCalendar();
}

/** Open the Almanac (K or the HUD button). An expired Google sign-in renews in the same gesture. */
export function openAlmanac(): void {
  ui().set({ panel: { kind: "almanac" } });
  if (isPlayerEntry() && ui().calendar.status === "expired") connectCalendar();
}
