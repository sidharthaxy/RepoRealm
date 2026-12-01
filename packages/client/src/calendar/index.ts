import type { CalendarEvent as RrEvent } from "@reporealm/shared";
import { game } from "../game/Game.ts";
import { useUi, type CalendarState } from "../store/ui.ts";
import { calendarApi } from "./api.ts";
import { BUSY_NONE, busyToSend, busyUntil, formatBusyUntil, type BusyShared } from "./busy.ts";
import { demoAgenda } from "./demo.ts";
import { fetchAgenda, mergeEvents, refreshDue, startOfLocalDay, type CalendarEvent } from "./events.ts";
import { FOCUS_IDLE, focusStep, type FocusMemory } from "./focus.ts";
import { canSync, getToken, googleClientId, hasToken, requestToken, revokeToken, type TokenResult } from "./google.ts";
import { allDayLocal } from "./dates.ts";
import { DEFAULT_EVENT_MS, isDemoId } from "./model.ts";
import { dueReminders, dueRrToasts, firedHash, loadFired, reminderKey, reminderText, saveFired } from "./reminders.ts";
import { configureAlmanac, currentWindows, guildInfo, onAlmanacChange, refreshFeed, resetAlmanac, SYNC_OFF, trackClaims, trackHunt, useAlmanac, type SyncStatus } from "./store.ts";
import { backoffMs, freshMemory, runSync, SYNC_EVERY_MS, type SyncDeps, type SyncMemory } from "./sync.ts";

/**
 * The Client's calendar (Requirement 36): the Almanac's RepoRealm feed (REST for GitHub
 * Players, this browser for Guests), Google Calendar read in the browser, and, when the Player
 * turns it on, one-way sync into a "RepoRealm" Google calendar. On a timer it runs reminders,
 * deadline warnings, Focus-time sealing, and busy sharing from Google and RepoRealm events
 * alike. Only the Sealed_Chamber switch and, when the Player opts in, "busy until <time>" reach
 * the game host; the REST API hears about Google only the id of the RepoRealm calendar.
 */

const TICK_MS = 15_000;
/** How long a seal the Client asked for may take to come back from the host. */
const ECHO_MS = 5000;
const EXPIRED = "Your Google sign-in expired. Reconnect to see changes.";
const RANGE_DEBOUNCE_MS = 200;
const SYNC_DEBOUNCE_MS = 1500;
const NO_KEYS: ReadonlySet<string> = new Set();

const ui = () => useUi.getState();
const patch = (p: Partial<CalendarState>) => ui().set({ calendar: { ...ui().calendar, ...p } });
const visible = () => typeof document === "undefined" || document.visibilityState === "visible";
const clock = (t: number) => new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(t);

/** A signed-in GitHub Player. Guests (and so the offline demo) only ever see the demo calendar. */
export const isPlayerEntry = () => ui().entry?.kind === "player";

let timer: ReturnType<typeof setInterval> | null = null;
let soonTimer: ReturnType<typeof setTimeout> | null = null;
let rangeTimer: ReturnType<typeof setTimeout> | null = null;
let unsubscribe: (() => void) | null = null;
/** Bumped on every connect and disconnect, so a late answer from an older one is ignored. */
let generation = 0;
let fetching = false;
let fetchAgain = false;
let lastAttempt: number | null = null;
/** The last timed read of the RepoRealm feed. */
let lastFeed: number | null = null;
let demoDay = -1;
/** Toasts already shown (hashed keys), kept in sessionStorage so a reload doesn't repeat them. */
let fired: Set<string> | null = null;
let focus: FocusMemory = FOCUS_IDLE;
let expected: { sealed: boolean; until: number } | null = null;
/** The busy time the host was last told (Requirement 36.5), and on which connection. */
let busyShared: BusyShared = BUSY_NONE;
/** Bumped on every fresh connection: a host that saw the Player leave has forgotten their busy time. */
let link = 0;

const firedSet = () => (fired ??= loadFired());
const wasFired = (key: string) => firedSet().has(firedHash(key));
function markFired(key: string): boolean {
  if (wasFired(key)) return false;
  firedSet().add(firedHash(key));
  saveFired(firedSet());
  return true;
}

/** Run while the world is open; returns the stop function (for a React effect). */
export function startCalendar(): () => void {
  if (timer === null) {
    // The Google token belongs to the signed-in Player: a Guest entry never inherits it.
    if (!isPlayerEntry() && hasToken()) void disconnectCalendar();
    // The world may be another one now: tell it again if the Player is busy.
    busyShared = BUSY_NONE;
    configureAlmanac({ entity: (id) => game.entity?.(id), time: () => game.state?.time });
    timer = setInterval(tick, TICK_MS);
    document.addEventListener("visibilitychange", onVisibility);
    const stops = [
      useUi.subscribe((s, prev) => {
        if (s.entry !== prev.entry) {
          entryChanged();
          if (s.entry?.kind !== "player" && hasToken()) void disconnectCalendar();
        }
        if (s.connection !== prev.connection && (s.connection === "online" || s.connection === "offline")) link++;
        // The demo's Claims and hunts become Almanac items (a Player's come from the Server).
        if (s.entry?.kind !== "player" && (s.claimed !== prev.claimed || s.hunt !== prev.hunt)) {
          trackClaims(s.claimed);
          trackHunt(s.hunt);
          void refreshFeed(true);
        }
        if (
          s.calendar.events !== prev.calendar.events ||
          s.settings.focusSeal !== prev.settings.focusSeal ||
          s.settings.calendarReminders !== prev.settings.calendarReminders ||
          s.settings.shareBusy !== prev.settings.shareBusy ||
          s.connection !== prev.connection ||
          s.areaId !== prev.areaId
        )
          soon();
      }),
      useAlmanac.subscribe((s, prev) => {
        if (s.view !== prev.view || s.cursor !== prev.cursor) rangeChanged();
        if (s.events !== prev.events || s.items !== prev.items) soon();
      }),
      onAlmanacChange(requestSync),
    ];
    unsubscribe = () => {
      for (const stop of stops) stop();
    };
    tick();
  }
  return stopCalendar;
}

function stopCalendar(): void {
  if (timer !== null) clearInterval(timer);
  if (soonTimer !== null) clearTimeout(soonTimer);
  if (rangeTimer !== null) clearTimeout(rangeTimer);
  if (syncTimer !== null) clearTimeout(syncTimer);
  timer = soonTimer = rangeTimer = syncTimer = null;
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

/** A different entry or Realm: nothing of the last one's calendar carries over. */
function entryChanged(): void {
  resetAlmanac();
  syncMemory = freshMemory();
  syncFailures = 0;
  syncBackoffUntil = 0;
  nextSync = 0;
  lastFeed = null;
  soon();
}

/** The Almanac moved to another period: read it (debounced, for fast clicking). */
function rangeChanged(): void {
  if (rangeTimer !== null) clearTimeout(rangeTimer);
  rangeTimer = setTimeout(() => {
    rangeTimer = null;
    void refreshFeed();
    if (getToken() && ui().calendar.source === "google") void refresh();
  }, RANGE_DEBOUNCE_MS);
}

function showDemo(now: number): void {
  demoDay = startOfLocalDay(now);
  patch({ source: "demo", events: demoAgenda(now), lastUpdated: now });
}

/**
 * A RepoRealm event as busy sharing and Focus-time sealing see it: a timed event (not all day,
 * not a deadline or reminder). One titled "Focus time" seals like Google's Focus time.
 */
export function rrAsAutomation(e: RrEvent): CalendarEvent[] {
  if (e.kind !== "event" || e.allDay || isDemoId(e.id) || e.id.startsWith("tmp-")) return [];
  const end = e.end !== undefined && e.end > e.start ? e.end : e.start + DEFAULT_EVENT_MS;
  return [{ id: `rr:${e.id}`, title: e.title, start: e.start, end, allDay: false, htmlLink: null, joinUrl: null, kind: /^focus time\b/i.test(e.title.trim()) ? "focusTime" : "default", free: false }];
}

/**
 * Reminders, Focus time, and busy status follow the Player's own Google Calendar (or the demo
 * calendar for Guests) and their RepoRealm events (a Guest's: the ones they added).
 */
function automationEvents(): { google: readonly CalendarEvent[]; all: CalendarEvent[] } {
  const { source, events } = ui().calendar;
  const player = isPlayerEntry();
  // A Player looking at the demo week (not connected yet) gets no demo reminders or seals.
  const google = source === "google" ? (player ? events : []) : player ? [] : events;
  return { google, all: [...google, ...useAlmanac.getState().events.flatMap(rrAsAutomation)] };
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
  // RepoRealm events: read again every 5 minutes while the tab is visible.
  if (visible() && refreshDue(lastFeed, now)) {
    lastFeed = now;
    void refreshFeed(true);
  }
  syncTick(now);
  const s = ui();
  const events = automationEvents();
  // A toast nobody sees is wasted: reminders wait for the tab to be visible (still before the start).
  if (s.settings.calendarReminders && visible()) {
    for (const e of dueReminders(events.google, now, NO_KEYS)) if (markFired(`g:${reminderKey(e)}`)) s.toast(reminderText(e, now, s.calendar.source === "demo"), "calendar");
    const al = useAlmanac.getState();
    for (const t of dueRrToasts(al.events, al.items, now, { has: wasFired })) if (markFired(t.key)) s.toast(t.text, t.icon, t.open);
  }
  if (!game.ready) return;
  shareBusy(events.all, now);
  // Until the host echoes a seal the Client asked for, count it as done.
  const sealed = expected && now < expected.until ? expected.sealed : s.sealed;
  const step = focusStep({ enabled: s.settings.focusSeal, events: events.all, now, sealed, memory: focus });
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

/** Read Google Calendar for the Almanac's period and the coming week. */
async function refresh(): Promise<void> {
  const token = getToken();
  if (!token) return;
  if (fetching) {
    fetchAgain = true;
    return;
  }
  fetching = true;
  lastAttempt = Date.now();
  const gen = generation;
  try {
    const now = Date.now();
    const answers = await Promise.all(currentWindows(now).map((w) => fetchAgenda(token, now, undefined, w)));
    if (gen !== generation || !isPlayerEntry()) return;
    const bad = answers.find((a) => !a.ok);
    if (!bad) patch({ status: "connected", source: "google", events: mergeEvents(answers.map((a) => (a.ok ? a.events : []))), lastUpdated: Date.now(), message: null });
    else if (!bad.ok && bad.expired) patch({ status: "expired", message: EXPIRED });
    else if (!bad.ok) patch({ status: "error", message: bad.message });
  } finally {
    fetching = false;
    if (fetchAgain) {
      fetchAgain = false;
      void refresh();
    }
  }
}

/**
 * Connect Google Calendar, or renew an expired sign-in. Call it straight from a click or key
 * press: Google opens a window, which browsers allow only during a user gesture. With sync on,
 * the same window asks for the RepoRealm calendar too.
 */
export function connectCalendar(): void {
  if (!isPlayerEntry() || !googleClientId()) return;
  const gen = ++generation;
  // Holding a token (even an expired one) means this is a renewal: Google asks again only if it must.
  const renew = hasToken();
  patch({ status: "connecting", message: null });
  void requestToken({ renew, sync: ui().settings.googleSync }).then((r) => onToken(r, gen));
}

function onToken(r: TokenResult, gen: number): void {
  if (gen !== generation) return;
  if (!r.ok) {
    if (r.reason !== "superseded") {
      patch({ status: hasToken() ? (getToken() ? "connected" : "expired") : "disconnected", message: r.message });
      if (ui().settings.googleSync) setSync({ state: "consent", message: "Sync is waiting for Google: connect again to allow it." });
    }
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
  if (ui().settings.googleSync) {
    if (r.sync) {
      syncBackoffUntil = 0;
      void syncNow();
    } else setSync({ state: "consent", message: "Google didn't allow RepoRealm to make its calendar, so nothing is synced. Turn sync off and on again to allow it." });
  }
}

/**
 * Disconnect: forget the token, revoke Google's grant, stop syncing, and go back to the demo
 * calendar. The RepoRealm calendar stays in the Player's Google account.
 */
export async function disconnectCalendar(): Promise<void> {
  const gen = ++generation;
  const had = hasToken();
  const synced = ui().settings.googleSync || useAlmanac.getState().googleCalendarId !== null;
  const revoked = revokeToken();
  lastAttempt = null;
  if (ui().settings.googleSync) ui().setSettings({ googleSync: false });
  setSync(SYNC_OFF);
  const kept = synced ? " The RepoRealm calendar stays in your Google Calendar: delete it there if you don't want it." : "";
  patch({ status: googleClientId() ? "disconnected" : "unconfigured", message: had ? `Disconnected from Google.${kept}` : null });
  showDemo(Date.now());
  if (had && !(await revoked) && gen === generation) patch({ message: `Disconnected here, but Google didn't confirm the revoke. Remove RepoRealm under Third-party connections in your Google Account if it's still listed.${kept}` });
}

/** "Try again" after an error: read again with a fresh token, or reconnect without one. */
export function retryCalendar(): void {
  if (getToken()) {
    lastAttempt = null;
    void refresh();
  } else connectCalendar();
}

/** Show an entry's card in the Almanac, on the period that holds it. */
function focusEntry(key: string): void {
  const al = useAlmanac.getState();
  const id = key.slice(key.indexOf(":") + 1);
  let at: number | undefined;
  if (key.startsWith("rr:")) {
    const e = al.events.find((x) => x.id === id);
    at = e ? (e.allDay ? allDayLocal(e.start) : e.start) : undefined;
  } else if (key.startsWith("item:")) at = al.items.find((x) => x.id === id)?.at;
  else if (key.startsWith("g:")) at = ui().calendar.events.find((x) => x.id === id)?.start;
  al.set({ detail: key, ...(at !== undefined ? { cursor: startOfLocalDay(at) } : {}) });
}

/**
 * Open the Almanac (K, the HUD button, the Hall's wall calendar, or a reminder toast with the
 * entry to show). An expired Google sign-in renews in the same gesture.
 */
export function openAlmanac(focusKey?: unknown): void {
  ui().set({ panel: { kind: "almanac" } });
  if (typeof focusKey === "string") focusEntry(focusKey);
  if (isPlayerEntry() && ui().calendar.status === "expired") connectCalendar();
}

/* ---------------- Sync to the RepoRealm Google calendar (Requirement 36.7) ---------------- */

let syncMemory: SyncMemory = freshMemory();
let syncing = false;
let syncAgain = false;
let syncTimer: ReturnType<typeof setTimeout> | null = null;
let nextSync = 0;
let syncFailures = 0;
let syncBackoffUntil = 0;

const syncWanted = () => isPlayerEntry() && ui().settings.googleSync && !!googleClientId();
const setSync = (p: Partial<SyncStatus>) => useAlmanac.getState().set({ sync: { ...useAlmanac.getState().sync, ...p } });

function syncTick(now: number): void {
  if (!syncWanted()) {
    if (useAlmanac.getState().sync.state !== "off") setSync(SYNC_OFF);
    return;
  }
  // A token that can sync needs a click; until then the switch waits.
  if (!getToken(now) || !canSync()) return;
  if (visible() && now >= nextSync && now >= syncBackoffUntil) void syncNow();
}

/** Sync soon after a change the Player (or their Guild) made. */
export function requestSync(): void {
  if (!syncWanted() || timer === null) return;
  if (syncTimer !== null) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    if (Date.now() >= syncBackoffUntil) void syncNow();
  }, SYNC_DEBOUNCE_MS);
}

function syncDeps(): SyncDeps {
  return {
    token: () => getToken(),
    feed: (from, to) => calendarApi.feed(from, to),
    saveCalendarId: (id) => calendarApi.setGoogleCalendar(id),
    fetch: (url, init) => fetch(url, init),
    now: () => Date.now(),
    zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    guildNames: () => Object.fromEntries(Object.entries(guildInfo()).map(([id, g]) => [id, g.name])),
  };
}

async function syncNow(): Promise<void> {
  if (syncing) {
    syncAgain = true;
    return;
  }
  if (!syncWanted() || !getToken() || !canSync()) return;
  syncing = true;
  const gen = generation;
  setSync({ state: "syncing", message: null });
  try {
    const out = await runSync(syncDeps(), syncMemory);
    if (gen !== generation || !syncWanted()) return;
    if (out.ok) {
      syncFailures = 0;
      syncBackoffUntil = 0;
      nextSync = Date.now() + (out.more ? 2000 : SYNC_EVERY_MS);
      setSync({ state: "ok", message: null, lastAt: Date.now(), total: out.total });
      if (out.calendarId !== useAlmanac.getState().googleCalendarId) useAlmanac.getState().set({ googleCalendarId: out.calendarId });
    } else if (out.reason === "expired") {
      // Renewing needs a click: the next Almanac open (or Reconnect) asks Google again.
      patch({ status: "expired", message: EXPIRED });
      setSync({ state: "error", message: out.message });
    } else if (out.reason === "consent") {
      setSync({ state: "consent", message: out.message });
    } else {
      syncFailures++;
      syncBackoffUntil = Date.now() + backoffMs(syncFailures, out.retryAfterMs);
      nextSync = syncBackoffUntil;
      setSync({ state: out.reason === "backoff" ? "backoff" : "error", message: out.message });
    }
  } finally {
    syncing = false;
    if (syncAgain) {
      syncAgain = false;
      if (Date.now() >= syncBackoffUntil) void syncNow();
    }
  }
}

/**
 * The "Sync my RepoRealm events to Google" switch. Call it from the click: turning it on asks
 * Google for `calendar.app.created` (incrementally) when the token can't sync yet.
 */
export function setGoogleSync(on: boolean): void {
  if (!isPlayerEntry() || !googleClientId()) return;
  ui().setSettings({ googleSync: on });
  if (!on) {
    setSync(SYNC_OFF);
    return;
  }
  setSync({ state: "idle", message: null });
  syncBackoffUntil = 0;
  if (getToken() && canSync()) void syncNow();
  else connectCalendar();
}
