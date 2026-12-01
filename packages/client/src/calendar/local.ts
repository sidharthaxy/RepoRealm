import { CALENDAR_LIMITS, CalendarEventInputSchema, CONFIG, type CalendarEventInput, type CalendarItem, type CalendarEvent as RrEvent } from "@reporealm/shared";
import { addLocalDays, allDayStamp, atMinutes, DAY, startOfLocalDay } from "./dates.ts";

/**
 * The Almanac for Guests and the offline demo (Requirement 36.10): events a Guest adds stay in
 * this browser (localStorage `rr.almanac.v1`), checked with the Server's own schema, beside the
 * Hollowmere demo Guild's events and demo items built from demo state. Nothing here reaches a
 * server.
 */

export const LOCAL_KEY = "rr.almanac.v1";
export const LOCAL_MAX = CALENDAR_LIMITS.perPlayer;

/** One stored event: the validated input, its id, and when it last changed. */
export type StoredEvent = CalendarEventInput & { id: string; updatedAt: number };

export type LocalResult = { ok: true; list: StoredEvent[]; event: StoredEvent } | { ok: false; message: string };

function check(id: unknown, updatedAt: unknown, input: unknown): StoredEvent | null {
  if (typeof id !== "string" || !/^local-[A-Za-z0-9-]{1,64}$/.test(id)) return null;
  const r = CalendarEventInputSchema.safeParse(input);
  // A Guest's events are their own: never a Guild's.
  if (!r.success || r.data.scope !== "me") return null;
  return { ...r.data, id, updatedAt: typeof updatedAt === "number" && Number.isFinite(updatedAt) ? updatedAt : 0 };
}

/** The stored list; anything unreadable or invalid is dropped. */
export function parseLocal(raw: string | null): StoredEvent[] {
  if (!raw) return [];
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!v || typeof v !== "object" || (v as { v?: unknown }).v !== 1 || !Array.isArray((v as { events?: unknown }).events)) return [];
  const out: StoredEvent[] = [];
  const seen = new Set<string>();
  for (const e of (v as { events: unknown[] }).events) {
    if (!e || typeof e !== "object") continue;
    const { id, updatedAt, ...input } = e as Record<string, unknown>;
    const ok = check(id, updatedAt, input);
    if (!ok || seen.has(ok.id)) continue;
    seen.add(ok.id);
    out.push(ok);
    if (out.length === LOCAL_MAX) break;
  }
  return out;
}

export const serializeLocal = (list: readonly StoredEvent[]) => JSON.stringify({ v: 1, events: list });

function validate(input: unknown): { ok: true; input: CalendarEventInput } | { ok: false; message: string } {
  const r = CalendarEventInputSchema.safeParse(input);
  if (!r.success) return { ok: false, message: r.error.issues[0]?.message ?? "That event isn't valid." };
  if (r.data.scope !== "me") return { ok: false, message: "Guests keep events for themselves: Guild events need a GitHub sign-in." };
  return { ok: true, input: r.data };
}

export function addLocal(list: readonly StoredEvent[], input: unknown, id: string, now: number): LocalResult {
  const v = validate(input);
  if (!v.ok) return v;
  if (list.length >= LOCAL_MAX) return { ok: false, message: `This browser holds at most ${LOCAL_MAX} events. Delete some first.` };
  const event: StoredEvent = { ...v.input, id, updatedAt: now };
  return { ok: true, list: [...list, event], event };
}

export function updateLocal(list: readonly StoredEvent[], id: string, input: unknown, now: number): LocalResult {
  const at = list.findIndex((e) => e.id === id);
  if (at < 0) return { ok: false, message: "That event is gone." };
  const v = validate(input);
  if (!v.ok) return v;
  const event: StoredEvent = { ...v.input, id, updatedAt: now };
  return { ok: true, list: list.map((e, k) => (k === at ? event : e)), event };
}

export function removeLocal(list: readonly StoredEvent[], id: string): { ok: true; list: StoredEvent[] } | { ok: false; message: string } {
  if (!list.some((e) => e.id === id)) return { ok: false, message: "That event is gone." };
  return { ok: true, list: list.filter((e) => e.id !== id) };
}

/** A stored event as its only viewer sees it. */
export function viewLocal(e: StoredEvent, name: string): RrEvent {
  const { updatedAt, ...input } = e;
  return { ...input, scope: "me", createdBy: "you", createdByName: name, updatedAt, canEdit: true };
}

/** Does an event (or a moment) touch [from, to)? All-day dates get a day of slack for time zones. */
export function touches(e: { start: number; end?: number; allDay: boolean }, from: number, to: number): boolean {
  const slack = e.allDay ? DAY : 0;
  const end = e.end ?? (e.allDay ? e.start + DAY : e.start);
  return e.start - slack < to && end + slack >= from;
}

interface KV {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const storage = (): KV | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

let memory: StoredEvent[] | null = null;
let counter = 0;

function newId(now: number): string {
  const rand = globalThis.crypto?.randomUUID?.().replace(/-/g, "").slice(0, 16) ?? Math.floor(Math.random() * 2 ** 48).toString(36);
  return `local-${now.toString(36)}-${rand}${(counter++).toString(36)}`;
}

/** This browser's events (kept in memory too, when storage is blocked). */
export function loadLocal(): StoredEvent[] {
  const kv = storage();
  if (!kv) return memory ?? [];
  try {
    return parseLocal(kv.getItem(LOCAL_KEY));
  } catch {
    return memory ?? [];
  }
}

function saveLocal(list: StoredEvent[]): boolean {
  memory = list;
  const kv = storage();
  if (!kv) return true;
  try {
    kv.setItem(LOCAL_KEY, serializeLocal(list));
    return true;
  } catch {
    return false;
  }
}

/** Create, change, or delete a Guest's event in this browser. */
export const localCalendar = {
  create(input: unknown, now = Date.now()): LocalResult {
    const r = addLocal(loadLocal(), input, newId(now), now);
    if (r.ok && !saveLocal(r.list)) return { ok: false, message: "This browser's storage is full, so the event wasn't kept." };
    return r;
  },
  update(id: string, input: unknown, now = Date.now()): LocalResult {
    const r = updateLocal(loadLocal(), id, input, now);
    if (r.ok && !saveLocal(r.list)) return { ok: false, message: "This browser's storage is full, so the change wasn't kept." };
    return r;
  },
  remove(id: string): { ok: true } | { ok: false; message: string } {
    const r = removeLocal(loadLocal(), id);
    if (!r.ok) return r;
    return saveLocal(r.list) ? { ok: true } : { ok: false, message: "This browser's storage is full, so the event wasn't deleted." };
  },
};

/* ---------------- The Hollowmere demo ---------------- */

/** The Kiroween 2026 deadline: 4 December, 2:00 PM PT, which is 5 December, 03:30 IST. */
export const KIROWEEN_DUE = Date.UTC(2026, 11, 4, 22, 0);
const DEMO_WEB = "https://github.com/hollowmere-inc/hollowmere-web";

export interface DemoClaim {
  /** The claimed entity (`ghost:…` or `gremlin:…`). */
  id: string;
  title: string;
  repo: string;
  url?: string;
  /** When this browser saw the claim start (epoch ms). */
  since: number;
}

export interface DemoState {
  claims: readonly DemoClaim[];
  /** A Blood_Moon_Hunt running in the Guest's Guild, ending at `endsAt` (epoch ms). */
  hunt: { guildId: string; guildName: string; endsAt: number } | null;
}

/** Read-only items from the demo's state: the Guest's Claims, the Kiroween milestone, and a running hunt. */
export function demoItems(state: DemoState): CalendarItem[] {
  const items: CalendarItem[] = [
    { id: "demo-milestone-kiroween", source: "milestone", title: "Kiroween submission due", at: KIROWEEN_DUE, repo: "hollowmere-web", url: `${DEMO_WEB}/milestone/1`, detail: "Milestone Kiroween 2026 on an issue assigned to you" },
  ];
  for (const c of state.claims) {
    items.push({ id: `claim:${c.id}`, source: "claim", title: c.title, at: Math.ceil((c.since + CONFIG.claimTimeoutMs) / 60_000) * 60_000, repo: c.repo, ...(c.url ? { url: c.url } : {}), detail: "Your Claim lapses then unless you keep working on it" });
  }
  if (state.hunt) {
    items.push({ id: `hunt:${state.hunt.guildId}`, source: "hunt", title: `${state.hunt.guildName} Blood Moon Hunt ends`, at: Math.round(state.hunt.endsAt / 60_000) * 60_000, detail: "Every open bug roams the Haunted Forest until then" });
  }
  return items;
}

interface DemoGuildEvent {
  day: number;
  at?: readonly [number, number];
  until?: readonly [number, number];
  kind: RrEvent["kind"];
  title: string;
  by: string;
  link?: string;
  notes?: string;
}

/** The Frontend Guild's own Almanac entries in the demo, on the viewer's local dates. */
const GUILD_WEEK: readonly DemoGuildEvent[] = [
  { day: 1, at: [11, 0], until: [11, 45], kind: "event", title: "Moonlit theme design review", by: "Mira Vex", link: `${DEMO_WEB}/pull/44`, notes: "Bring screenshots of the lanterns at dusk." },
  { day: 2, at: [9, 0], kind: "reminder", title: "Water the mandrakes", by: "Ada Quill" },
  { day: 3, at: [17, 0], kind: "deadline", title: "Release notes due", by: "Theo Park", link: `${DEMO_WEB}/issues/13` },
  { day: 5, kind: "event", title: "Frontend offsite at the Haunted Tavern", by: "Mira Vex" },
];

/** The demo Guild's events for the week of `now` (read-only for Guests). */
export function demoGuildEvents(now: number): RrEvent[] {
  const today = startOfLocalDay(now);
  return GUILD_WEEK.map((g, k) => {
    const day = addLocalDays(today, g.day);
    const allDay = !g.at;
    const start = allDay ? allDayStamp(day) : atMinutes(day, g.at![0] * 60 + g.at![1]);
    const end = g.until ? atMinutes(day, g.until[0] * 60 + g.until[1]) : undefined;
    return {
      id: `demo-guild-${new Date(day).getDate()}-${k}`,
      scope: "guild" as const,
      guildId: "frontend",
      kind: g.kind,
      title: g.title,
      ...(g.notes ? { notes: g.notes } : {}),
      start,
      ...(end !== undefined ? { end } : {}),
      allDay,
      ...(g.link ? { link: g.link } : {}),
      remindMinutes: null,
      createdBy: g.by.toLowerCase().split(" ")[0]!,
      createdByName: g.by,
      updatedAt: today,
      canEdit: false,
    };
  });
}
