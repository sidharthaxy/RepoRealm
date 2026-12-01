import { CALENDAR_MAX_RANGE_MS, colorFor, GUILDS, shortTest, type CalendarEventInput, type CalendarItem, type Entity, type Notify, type CalendarEvent as RrEvent } from "@reporealm/shared";
import { create } from "zustand";
import { useUi } from "../store/ui.ts";
import { calendarApi, toastFailure } from "./api.ts";
import { addLocalDays, firstDayOfWeek, monthGrid, startOfLocalDay, startOfWeek } from "./dates.ts";
import { demoGuildEvents, demoItems, loadLocal, localCalendar, touches, viewLocal, type DemoClaim } from "./local.ts";
import type { GuildInfo } from "./model.ts";

/**
 * The Almanac's data (Requirement 36.1–36.4, 36.10): RepoRealm events and read-only items for
 * the period on screen (± a week) and the coming week, from the REST API for GitHub Players and
 * from this browser for Guests and the offline demo. Edits show at once and roll back if the
 * Server refuses them. Google events stay in `useUi.calendar` (see `index.ts`).
 */

export type AlmanacView = "month" | "week" | "agenda";
export const AGENDA_DAYS = 14;

export interface SyncStatus {
  state: "off" | "idle" | "syncing" | "ok" | "error" | "backoff" | "consent";
  message: string | null;
  lastAt: number | null;
  /** How many events the RepoRealm calendar held after the last sync. */
  total: number;
}

export interface AlmanacState {
  events: RrEvent[];
  items: CalendarItem[];
  googleCalendarId: string | null;
  source: "server" | "local";
  status: "idle" | "loading" | "ready" | "error";
  error: string | null;
  loadedAt: number | null;
  view: AlmanacView;
  /** A local midnight inside the period on screen. */
  cursor: number;
  /** The entry whose card is open in the Almanac. */
  detail: string | null;
  /** Guild colours from the Waystone Directory, by Guild id. */
  colors: Record<string, string>;
  sync: SyncStatus;
  set: (p: Partial<AlmanacState>) => void;
}

export const SYNC_OFF: SyncStatus = { state: "off", message: null, lastAt: null, total: 0 };

export const useAlmanac = create<AlmanacState>((set) => ({
  events: [],
  items: [],
  googleCalendarId: null,
  source: "local",
  status: "idle",
  error: null,
  loadedAt: null,
  view: "week",
  cursor: startOfLocalDay(Date.now()),
  detail: null,
  colors: {},
  sync: SYNC_OFF,
  set: (p) => set(p),
}));

const al = () => useAlmanac.getState();
const ui = () => useUi.getState();
export const isPlayer = () => ui().entry?.kind === "player";

let weekStart: number | null = null;
/** The viewer's first day of the week (from their locale). */
export const weekStartDay = () => (weekStart ??= firstDayOfWeek());

/** The days on screen for a view. */
export function visibleRange(view: AlmanacView, cursor: number, firstDay = weekStartDay()): { from: number; to: number } {
  if (view === "month") {
    const g = monthGrid(cursor, firstDay);
    return { from: g[0]!, to: addLocalDays(g[41]!, 1) };
  }
  if (view === "week") {
    const s = startOfWeek(cursor, firstDay);
    return { from: s, to: addLocalDays(s, 7) };
  }
  const s = startOfLocalDay(cursor);
  return { from: s, to: addLocalDays(s, AGENDA_DAYS) };
}

/**
 * What to read: the period on screen with a week either side, and yesterday to a week ahead
 * (for reminders, busy status, and Focus time). One request when both fit in the Server's 62
 * days, two otherwise.
 */
export function fetchWindows(visible: { from: number; to: number }, now: number): { from: number; to: number }[] {
  const padded = { from: addLocalDays(visible.from, -7), to: addLocalDays(visible.to, 7) };
  const today = startOfLocalDay(now);
  const soon = { from: addLocalDays(today, -1), to: addLocalDays(today, 8) };
  const union = { from: Math.min(padded.from, soon.from), to: Math.max(padded.to, soon.to) };
  const clip = (w: { from: number; to: number }) => ({ from: w.from, to: Math.min(w.to, w.from + CALENDAR_MAX_RANGE_MS) });
  return union.to - union.from <= CALENDAR_MAX_RANGE_MS ? [union] : [clip(padded), clip(soon)];
}

export const currentWindows = (now = Date.now()) => fetchWindows(visibleRange(al().view, al().cursor), now);

/* ---------------- Guilds ---------------- */

export interface MyGuild {
  id: string;
  name: string;
  guildmaster: boolean;
}

/** The Guilds a Player may add events for: theirs in this Realm. Guests have none. */
export function myGuilds(): MyGuild[] {
  const s = ui();
  if (s.entry?.kind !== "player") return [];
  const realmId = s.entry.realmId;
  return s.me?.realms.find((r) => r.id === realmId)?.guilds ?? [];
}

/** Names and colours for Guild events: the Directory's colours, else the Server's default colour. */
export function guildInfo(): Record<string, GuildInfo> {
  const s = ui();
  const out: Record<string, GuildInfo> = {};
  const colors = al().colors;
  if (s.entry?.kind !== "player") {
    for (const g of GUILDS) out[g.id] = { name: g.name, color: colors[g.id] ?? g.color };
    return out;
  }
  const realmId = s.entry.realmId;
  for (const g of myGuilds()) out[g.id] = { name: g.name, color: colors[g.id] ?? colorFor(`${realmId}/${g.id}`) };
  for (const [id, color] of Object.entries(colors)) if (!out[id]) out[id] = { name: id, color };
  return out;
}

/* ---------------- The demo's own state ---------------- */

const claims = new Map<string, DemoClaim>();
let huntEnds: { guildId: string; guildName: string; endsAt: number } | null = null;
let world: { entity?: (id: string) => Entity | undefined; time?: () => number | undefined } = {};

/** How the store reads the world (set by the calendar runner, so this module never imports the game). */
export function configureAlmanac(w: typeof world): void {
  world = w;
}

function describeClaim(id: string): Omit<DemoClaim, "id" | "since"> {
  const e = world.entity?.(id);
  if (e?.kind === "ghost") return { title: `Ghost · ${shortTest(e.testId) || e.testFile}`, repo: e.repo };
  if (e?.kind === "gremlin") return { title: `Gremlin #${e.number} · ${e.title}`, repo: e.repo, url: e.url ?? `https://github.com/hollowmere-inc/${e.repo}/issues/${e.number}` };
  return { title: id.replace(/^[a-z]+:/, ""), repo: "" };
}

/** The Guest's Claims as this browser saw them start, so the demo shows when each lapses. */
export function trackClaims(ids: readonly string[], now = Date.now()): void {
  for (const id of [...claims.keys()]) if (!ids.includes(id)) claims.delete(id);
  for (const id of ids) if (!claims.has(id)) claims.set(id, { id, since: now, ...describeClaim(id) });
}

/** A Blood_Moon_Hunt in the Guest's Guild, in wall-clock time (the HUD keeps game seconds). */
export function trackHunt(hunt: { guildId: string; guildName: string; endsAtLocal: number } | null, now = Date.now()): void {
  const t = world.time?.();
  huntEnds = hunt && t !== undefined ? { guildId: hunt.guildId, guildName: hunt.guildName, endsAt: now + (hunt.endsAtLocal - t) * 1000 } : null;
}

/* ---------------- Reading ---------------- */

let generation = 0;
let inflight: Promise<void> | null = null;
let again = false;
let failures = 0;
const pending = { adds: new Map<string, RrEvent>(), edits: new Map<string, RrEvent>(), removes: new Set<string>() };

/** Fetched events with the edits still on their way to the Server laid over them. */
function overlay(events: readonly RrEvent[]): RrEvent[] {
  const out = events.filter((e) => !pending.removes.has(e.id)).map((e) => pending.edits.get(e.id) ?? e);
  for (const t of pending.adds.values()) if (!out.some((e) => e.id === t.id)) out.push(t);
  return out;
}

function localFeed(now: number, windows: { from: number; to: number }[]): Partial<AlmanacState> {
  const name = ui().selfName || "You";
  const inAny = (e: { start: number; end?: number; allDay: boolean }) => windows.some((w) => touches(e, w.from, w.to));
  const events = [...loadLocal().map((e) => viewLocal(e, name)), ...demoGuildEvents(now)].filter(inAny);
  const items = demoItems({ claims: [...claims.values()], hunt: huntEnds }).filter((i) => windows.some((w) => i.at >= w.from && i.at < w.to));
  return { source: "local", events, items, googleCalendarId: null, status: "ready", error: null, loadedAt: now };
}

async function load(quiet: boolean): Promise<void> {
  const gen = generation;
  const now = Date.now();
  const windows = currentWindows(now);
  if (!isPlayer()) {
    al().set(localFeed(now, windows));
    return;
  }
  if (al().loadedAt === null) al().set({ status: "loading" });
  const answers = await Promise.all(windows.map((w) => calendarApi.feed(w.from, w.to)));
  if (gen !== generation) return;
  const bad = answers.find((a) => !a.ok);
  if (bad && !bad.ok) {
    failures++;
    al().set({ status: "error", error: bad.message });
    // One toast per run of failures, and none for the quiet timer.
    if (failures === 1 && !quiet) toastFailure("Couldn't read the Almanac", bad);
    return;
  }
  failures = 0;
  const events = new Map<string, RrEvent>();
  const items = new Map<string, CalendarItem>();
  let googleCalendarId: string | null = null;
  for (const a of answers) {
    if (!a.ok) continue;
    for (const e of a.data.events) events.set(e.id, e);
    for (const i of a.data.items) items.set(i.id, i);
    googleCalendarId ??= a.data.googleCalendarId;
  }
  al().set({ source: "server", events: overlay([...events.values()]), items: [...items.values()], googleCalendarId, status: "ready", error: null, loadedAt: now });
}

/** Read the feed for the period on screen. `quiet` (the timer) doesn't toast a failure. */
export function refreshFeed(quiet = false): Promise<void> {
  if (inflight) {
    again = true;
    return inflight;
  }
  inflight = (async () => {
    do {
      again = false;
      await load(quiet);
    } while (again);
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

/** Forget everything (a different entry or Realm). */
export function resetAlmanac(): void {
  generation++;
  failures = 0;
  pending.adds.clear();
  pending.edits.clear();
  pending.removes.clear();
  claims.clear();
  huntEnds = null;
  al().set({ events: [], items: [], googleCalendarId: null, status: "idle", error: null, loadedAt: null, detail: null, colors: {}, sync: SYNC_OFF });
}

/* ---------------- Changes ---------------- */

const listeners = new Set<() => void>();
/** Called after every change the Player makes (the Google sync listens). */
export function onAlmanacChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const changed = () => {
  for (const fn of listeners) fn();
};

let temp = 0;

function asEvent(input: CalendarEventInput, id: string, base?: RrEvent): RrEvent {
  const s = ui();
  return {
    id,
    scope: input.scope,
    ...(input.guildId ? { guildId: input.guildId } : {}),
    kind: input.kind,
    title: input.title,
    ...(input.notes ? { notes: input.notes } : {}),
    start: input.start,
    ...(input.end !== undefined ? { end: input.end } : {}),
    allDay: input.allDay,
    ...(input.link ? { link: input.link } : {}),
    remindMinutes: input.remindMinutes,
    createdBy: base?.createdBy ?? s.selfId,
    createdByName: base?.createdByName ?? (s.selfName || "You"),
    updatedAt: Date.now(),
    canEdit: true,
  };
}

export type SaveResult = { ok: true; id: string | null } | { ok: false; message: string };

/** Add (no `id`) or change an event. Shown at once; rolled back with a toast if refused. */
export async function saveEvent(input: CalendarEventInput, id: string | null = null): Promise<SaveResult> {
  if (!isPlayer()) {
    const r = id ? localCalendar.update(id, input) : localCalendar.create(input);
    if (!r.ok) {
      toastFailure(id ? "Couldn't save the change" : "Couldn't add the event", r);
      return r;
    }
    await refreshFeed();
    changed();
    return { ok: true, id: r.event.id };
  }
  const gen = generation;
  if (!id) {
    const t = asEvent(input, `tmp-${++temp}`);
    pending.adds.set(t.id, t);
    al().set({ events: overlay(al().events) });
    const r = await calendarApi.create(input);
    pending.adds.delete(t.id);
    if (gen !== generation) return { ok: false, message: "The Realm changed." };
    if (!r.ok) {
      al().set({ events: al().events.filter((e) => e.id !== t.id) });
      toastFailure("Couldn't add the event", r);
      return r;
    }
    const made = r.data;
    al().set({ events: overlay([...al().events.filter((e) => e.id !== t.id && e.id !== made?.id), ...(made ? [made] : [])]) });
    void refreshFeed();
    changed();
    return { ok: true, id: made?.id ?? null };
  }
  const before = al().events.find((e) => e.id === id);
  if (!before) return { ok: false, message: "That event is gone." };
  pending.edits.set(id, asEvent(input, id, before));
  al().set({ events: overlay(al().events) });
  const r = await calendarApi.update(id, input);
  const mine = pending.edits.get(id);
  pending.edits.delete(id);
  if (gen !== generation) return { ok: false, message: "The Realm changed." };
  if (!r.ok) {
    al().set({ events: al().events.map((e) => (e.id === id ? before : e)) });
    toastFailure("Couldn't save the change", r);
    return r;
  }
  al().set({ events: overlay(al().events.map((e) => (e.id === id ? (r.data ?? mine ?? e) : e))) });
  void refreshFeed();
  changed();
  return { ok: true, id };
}

/** Delete an event. Gone at once; back with a toast if refused. */
export async function deleteEvent(id: string): Promise<boolean> {
  if (!isPlayer()) {
    const r = localCalendar.remove(id);
    if (!r.ok) {
      toastFailure("Couldn't delete the event", r);
      return false;
    }
    await refreshFeed();
    changed();
    return true;
  }
  const gen = generation;
  const before = al().events.find((e) => e.id === id);
  if (!before) return false;
  pending.removes.add(id);
  al().set({ events: overlay(al().events), ...(al().detail === `rr:${id}` ? { detail: null } : {}) });
  const r = await calendarApi.remove(id);
  pending.removes.delete(id);
  if (gen !== generation) return false;
  if (!r.ok) {
    if (!al().events.some((e) => e.id === id)) al().set({ events: [...al().events, before] });
    toastFailure("Couldn't delete the event", r);
    return false;
  }
  void refreshFeed();
  changed();
  return true;
}

/** `notify { kind: "calendar" }`: a Guild event changed somewhere. */
export function calendarNotified(n: Extract<Notify, { kind: "calendar" }>): void {
  if (n.text) ui().toast(n.text, "calendar");
  void refreshFeed(true);
  changed();
}
