import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { addLocalDays, addMonths, minutesOfDay, startOfLocalDay } from "../calendar/dates.ts";
import { demoAgenda } from "../calendar/demo.ts";
import { draftFromEvent, newDraft, type Draft } from "../calendar/form.ts";
import { googleClientId } from "../calendar/google.ts";
import { connectCalendar, disconnectCalendar, retryCalendar, setGoogleSync } from "../calendar/index.ts";
import { buildEntries, type Entry } from "../calendar/model.ts";
import { AGENDA_DAYS, guildInfo, myGuilds, refreshFeed, useAlmanac, visibleRange, weekStartDay, type AlmanacView } from "../calendar/store.ts";
import { game } from "../game/Game.ts";
import { useUi, type CalendarState } from "../store/ui.ts";
import { AgendaView } from "./almanac/Agenda.tsx";
import { EventForm } from "./almanac/Form.tsx";
import { LEGEND, LOOK, monthFmt, shortDateFmt, timeFmt, ZONE } from "./almanac/look.ts";
import { MonthView } from "./almanac/Month.tsx";
import { DaySheet, DetailSheet } from "./almanac/Sheet.tsx";
import { WeekView } from "./almanac/Week.tsx";
import { close, Modal } from "./Panels.tsx";
import { Btn, Icon, Label, Panel } from "./Pixel.tsx";

/**
 * The Almanac (Requirement 36): a month grid, a week of hour rows, and an agenda of the next
 * two weeks, drawn on parchment in the world's pixel style. RepoRealm events (yours and your
 * Guilds'), read-only items from the Realm (Claims, milestones, Blood Moon Hunts), and Google
 * events (read-only, with a Google badge) sit side by side. N adds an event, Esc closes.
 */

const VIEWS: { id: AlmanacView; label: string }[] = [
  { id: "month", label: "Month" },
  { id: "week", label: "Week" },
  { id: "agenda", label: "Agenda" },
];

const isField = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
};

function periodTitle(view: AlmanacView, cursor: number): string {
  if (view === "month") return monthFmt.format(cursor);
  const { from, to } = visibleRange(view, cursor);
  return `${shortDateFmt.format(from)} – ${shortDateFmt.format(addLocalDays(to, -1))} ${new Date(addLocalDays(to, -1)).getFullYear()}`;
}

function step(view: AlmanacView, cursor: number, dir: -1 | 1): number {
  if (view === "month") return addMonths(cursor, dir);
  return addLocalDays(startOfLocalDay(cursor), dir * (view === "week" ? 7 : AGENDA_DAYS));
}

function GoogleRow({ cal }: { cal: CalendarState }) {
  const row = (text: string, action?: ReactNode) => (
    <div className="mb-2 flex flex-wrap items-center gap-2 border-2 border-parch-500 bg-parch-100 px-2 py-1 text-[14px]">
      <Icon name="google" size={14} />
      <span className="min-w-[200px] flex-1" role="status">
        {text}
      </span>
      {action}
    </div>
  );
  switch (cal.status) {
    case "unconfigured":
      return row("Google sync isn't set up on this server.");
    case "disconnected":
      return row(
        cal.message ?? "Connect Google Calendar to see your own events here.",
        <Btn tone="moss" onClick={connectCalendar}>
          Connect Google Calendar
        </Btn>,
      );
    case "connecting":
      return row("Waiting for Google's window…", <Btn onClick={connectCalendar}>Open it again</Btn>);
    case "expired":
      return row(
        cal.message ?? "Your Google sign-in expired.",
        <Btn tone="moss" onClick={connectCalendar}>
          Reconnect
        </Btn>,
      );
    case "error":
      return row(cal.message ?? "Couldn't read your calendar.", <Btn onClick={retryCalendar}>Try again</Btn>);
    default:
      return null;
  }
}

function SyncBadge() {
  const sync = useAlmanac((s) => s.sync);
  if (sync.state === "off") return null;
  const text =
    sync.state === "syncing"
      ? "Syncing to Google…"
      : sync.state === "ok"
        ? `Synced to Google${sync.lastAt ? ` ${timeFmt.format(sync.lastAt)}` : ""}`
        : sync.state === "idle"
          ? "Sync waiting for Google"
          : (sync.message ?? "Sync paused");
  return (
    <span className={`inline-flex items-center gap-1 border-2 border-ink px-1.5 py-0.5 font-pixel text-[9px] uppercase ${sync.state === "ok" || sync.state === "syncing" ? "bg-[#e2edcd]" : "bg-[#f6d7cb] text-crimson-700"}`} title={sync.message ?? "One way, RepoRealm to Google. Changes made in Google to the RepoRealm calendar are replaced on the next sync."}>
      <Icon name="google" size={9} />
      {text}
    </span>
  );
}

export function AlmanacPanel() {
  const view = useAlmanac((s) => s.view);
  const cursor = useAlmanac((s) => s.cursor);
  const detail = useAlmanac((s) => s.detail);
  const events = useAlmanac((s) => s.events);
  const items = useAlmanac((s) => s.items);
  const colors = useAlmanac((s) => s.colors);
  const status = useAlmanac((s) => s.status);
  const feedError = useAlmanac((s) => s.error);
  const cal = useUi((s) => s.calendar);
  const player = useUi((s) => s.entry?.kind === "player");
  const me = useUi((s) => s.me);
  const [now, setNow] = useState(() => Date.now());
  const [form, setForm] = useState<Draft | null>(null);
  const [day, setDay] = useState<number | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const firstDay = weekStartDay();
  const set = useAlmanac.getState().set;

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  // Fresh data on open, and Guild colours from the Waystone Directory.
  useEffect(() => {
    const s = useAlmanac.getState();
    if (s.loadedAt === null || Date.now() - s.loadedAt > 60_000) void refreshFeed();
    let live = true;
    void game.request({ kind: "directory" }).then((d) => {
      if (live && d) set({ colors: Object.fromEntries(d.guilds.map((g) => [g.id, g.color])) });
    });
    body.current?.focus({ preventScroll: true });
    return () => {
      live = false;
    };
  }, [set]);

  // Both read the stores; these are the inputs they depend on.
  const guilds = useMemo(guildInfo, [colors, me, player]);
  const mine = useMemo(myGuilds, [me, player]);
  // Players see their own Google events once connected; Guests see the Hollowmere demo calendar.
  const google = player ? (cal.source === "google" ? cal.events : []) : cal.source === "demo" && cal.events.length > 0 ? cal.events : demoAgenda(now);
  const entries = useMemo(() => buildEntries({ events, items, google, googleDemo: !player, guilds }), [events, items, google, player, guilds]);
  const open = entries.find((e) => e.key === detail) ?? null;

  const openNew = (d?: number, minutes?: number | null, allDay = false) => {
    const today = startOfLocalDay(Date.now());
    const { from, to } = visibleRange(view, cursor);
    const target = d ?? (today >= from && today < to ? today : startOfLocalDay(cursor));
    const at = minutes !== undefined ? minutes : target === today ? Math.min(23 * 60, Math.ceil((minutesOfDay(Date.now()) + 1) / 30) * 30) : null;
    const draft = newDraft(target, at);
    setForm(allDay ? { ...draft, allDay: true, remind: "none" } : draft);
    setDay(null);
    set({ detail: null });
  };
  const openEntry = (key: string) => {
    setForm(null);
    set({ detail: key });
  };
  const edit = (e: Entry) => {
    if (!e.rr) return;
    setForm(draftFromEvent(e.rr));
    set({ detail: null });
  };
  const go = (dir: -1 | 1) => set({ cursor: step(view, cursor, dir) });
  const today = () => set({ cursor: startOfLocalDay(Date.now()) });

  // Keys while the Almanac is open: Esc closes the form or a card first, N adds, ← → move.
  const state = useRef({ form, day, view, cursor, openNew, go });
  state.current = { form, day, view, cursor, openNew, go };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = state.current;
      if (e.key === "Escape") {
        if (s.form || s.day !== null || useAlmanac.getState().detail) {
          e.preventDefault();
          e.stopPropagation();
          (document.activeElement as HTMLElement | null)?.blur();
          if (s.form) setForm(null);
          else if (useAlmanac.getState().detail) useAlmanac.getState().set({ detail: null });
          else setDay(null);
        }
        return;
      }
      if (s.form || isField(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        e.stopPropagation();
        s.openNew();
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        s.go(e.key === "ArrowLeft" ? -1 : 1);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const unit = view === "month" ? "month" : view === "week" ? "week" : "two weeks";
  const configured = !!googleClientId();
  return (
    <Modal width="min(1060px, 96vw)">
      <Panel title="Almanac" onClose={close} icon="calendar">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Almanac view" className="flex gap-1">
            {VIEWS.map((v) => (
              <Btn key={v.id} role="tab" aria-selected={view === v.id} tone={view === v.id ? "crimson" : "wood"} className="!h-9 text-[14px]" onClick={() => set({ view: v.id })}>
                {v.label}
              </Btn>
            ))}
          </div>
          <div className="flex gap-1">
            <Btn className="!h-9 w-9 !px-0 text-[18px]" onClick={() => go(-1)} aria-label={`Previous ${unit}`} title={`Previous ${unit} (←)`}>
              ‹
            </Btn>
            <Btn className="!h-9 w-9 !px-0 text-[18px]" onClick={() => go(1)} aria-label={`Next ${unit}`} title={`Next ${unit} (→)`}>
              ›
            </Btn>
            <Btn className="!h-9 text-[14px]" onClick={today}>
              Today
            </Btn>
          </div>
          <h3 className="m-0 min-w-[160px] flex-1 text-[20px] font-bold leading-none" aria-live="polite">
            {periodTitle(view, cursor)}
          </h3>
          <Btn tone="moss" className="!h-9 text-[14px]" onClick={() => openNew()} hint="N">
            + New
          </Btn>
        </div>
        <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          {!player && <span className="border-2 border-ink bg-gold-300 px-1.5 py-0.5 font-pixel text-[10px] uppercase text-ink">Demo calendar · Hollowmere Inc.</span>}
          <span className="text-[12px] text-parch-700">
            Times in {ZONE}
            {player && cal.source === "google" && cal.lastUpdated !== null ? ` · Google read ${timeFmt.format(cal.lastUpdated)}` : ""}
          </span>
          {status === "loading" && <span className="font-pixel text-[9px] uppercase text-parch-700">Reading the Almanac…</span>}
          <SyncBadge />
        </div>
        {player && <GoogleRow cal={cal} />}
        {player && status === "error" && feedError && (
          <div className="mb-2 flex flex-wrap items-center gap-2 border-2 border-crimson-500 bg-parch-100 px-2 py-1 text-[14px]" role="status">
            <Icon name="calendar" size={14} />
            <span className="min-w-[200px] flex-1">Couldn't read RepoRealm events: {feedError}</span>
            <Btn onClick={() => void refreshFeed()}>Try again</Btn>
          </div>
        )}
        <div ref={body} tabIndex={-1} className="relative min-h-[420px] outline-none">
          {view === "month" && <MonthView entries={entries} cursor={cursor} now={now} firstDay={firstDay} onOpen={openEntry} onDay={(d) => (setForm(null), set({ detail: null }), setDay(d))} onAdd={(d) => openNew(d, null)} />}
          {view === "week" && <WeekView entries={entries} cursor={cursor} now={now} firstDay={firstDay} onOpen={openEntry} onDay={(d) => (setForm(null), set({ detail: null }), setDay(d))} onAdd={(d, m) => openNew(d, m, m === null)} />}
          {view === "agenda" && <AgendaView entries={entries} cursor={cursor} now={now} onOpen={openEntry} />}
          {day !== null && !form && !open && <DaySheet day={day} entries={entries} onOpen={openEntry} onAdd={(d) => openNew(d, null)} onClose={() => setDay(null)} />}
          {open && !form && <DetailSheet entry={open} onClose={() => set({ detail: null })} onEdit={edit} />}
          {form && <EventForm key={form.id ?? `new-${form.date}-${form.start}-${form.allDay}`} initial={form} guilds={mine} guest={!player} canDelete={!!form.id} onClose={() => setForm(null)} onSaved={(id) => (setForm(null), id && !id.startsWith("tmp-") ? set({ detail: `rr:${id}` }) : undefined)} />}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1" aria-label="Legend">
          {LEGEND.map((k) => (
            <span key={k} className="inline-flex items-center gap-1 font-pixel text-[9px] uppercase text-parch-700">
              <Icon name={LOOK[k].icon} size={10} />
              {k === "google" ? (player ? "Google (read-only)" : "Demo calendar") : LOOK[k].label}
            </span>
          ))}
          <span className="flex-1" />
          <span className="text-[11px] text-parch-700">{player ? (configured ? "Google events are read-only here." : "Google sync isn't set up on this server.") : configured ? "Events you add stay in this browser. Sign in with GitHub for Guild events and Google." : "Events you add stay in this browser. Google sync isn't set up on this server."}</span>
        </div>
      </Panel>
    </Modal>
  );
}

/* ---------------- Settings → Calendar ---------------- */

function Connection({ cal }: { cal: CalendarState }) {
  const disconnect = <Btn onClick={() => void disconnectCalendar()}>Disconnect</Btn>;
  let text: string;
  let actions: ReactNode;
  switch (cal.status) {
    case "connecting":
      text = "Waiting for Google's window…";
      actions = <Btn onClick={connectCalendar}>Open it again</Btn>;
      break;
    case "connected":
      text = `Google Calendar connected${cal.lastUpdated !== null ? `, read ${timeFmt.format(cal.lastUpdated)}` : ""}.`;
      actions = disconnect;
      break;
    case "expired":
      text = cal.message ?? "Your Google sign-in expired.";
      actions = (
        <>
          <Btn tone="moss" onClick={connectCalendar}>
            Reconnect
          </Btn>
          {disconnect}
        </>
      );
      break;
    case "error":
      text = cal.message ?? "Couldn't read your calendar.";
      actions = (
        <>
          <Btn onClick={retryCalendar}>Try again</Btn>
          {disconnect}
        </>
      );
      break;
    default:
      text = cal.message ?? "Show your own Google Calendar in the Almanac.";
      actions = (
        <Btn tone="moss" onClick={connectCalendar}>
          Connect Google Calendar
        </Btn>
      );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="min-w-[200px] flex-1 text-[15px]" role="status">
        {text}
      </div>
      <div className="flex gap-2">{actions}</div>
    </div>
  );
}

function SyncLine() {
  const sync = useAlmanac((s) => s.sync);
  if (sync.state === "off") return null;
  const text =
    sync.state === "ok"
      ? `Synced ${sync.total} event${sync.total === 1 ? "" : "s"}${sync.lastAt ? ` at ${timeFmt.format(sync.lastAt)}` : ""}.`
      : sync.state === "syncing"
        ? "Syncing…"
        : sync.state === "idle"
          ? "Waiting for Google's permission."
          : (sync.message ?? "Sync paused.");
  return (
    <div className={`text-[13px] font-semibold ${sync.state === "ok" || sync.state === "syncing" ? "text-ok" : "text-crimson-700"}`} role="status">
      {text}
    </div>
  );
}

/** Settings → Calendar: Google (GitHub Players only), sync, reminders, Focus-time sealing, busy sharing. */
export function CalendarSettings() {
  const s = useUi((st) => st.settings);
  const set = useUi((st) => st.setSettings);
  const cal = useUi((st) => st.calendar);
  const player = useUi((st) => st.entry?.kind === "player");
  const configured = !!googleClientId();
  const toggle = (key: "calendarReminders" | "focusSeal" | "shareBusy", label: string, desc: string) => (
    <label className="mb-2 flex cursor-pointer items-center gap-3 bg-parch-50 px-2 py-2">
      <input type="checkbox" checked={s[key]} onChange={(e) => set({ [key]: e.target.checked })} className="h-5 w-5 accent-crimson-500" />
      <div className="flex-1">
        <div className="text-[16px] font-semibold">{label}</div>
        <div className="text-[13px] text-parch-700">{desc}</div>
      </div>
    </label>
  );
  return (
    <div className="mb-3" role="group" aria-label="Calendar">
      <Label>Calendar</Label>
      <div className="mb-2 mt-1 flex flex-col gap-2 bg-parch-50 px-2 py-2">
        {!player ? (
          <div className="text-[15px]">Guests see the Hollowmere demo calendar. Events you add stay in this browser.</div>
        ) : !configured ? (
          <div className="text-[15px]">Google sync isn't set up on this server.</div>
        ) : (
          <Connection cal={cal} />
        )}
        {player && <div className="text-[12px] text-parch-700">Google is read in this browser only: your Google sign-in and Google events never reach the RepoRealm server, which keeps only the id of the RepoRealm calendar. Open the Almanac with K.</div>}
      </div>
      {player && configured && (
        <label className="mb-2 flex cursor-pointer items-center gap-3 bg-parch-50 px-2 py-2">
          <input type="checkbox" checked={s.googleSync} onChange={(e) => setGoogleSync(e.target.checked)} className="h-5 w-5 accent-crimson-500" />
          <div className="flex-1">
            <div className="text-[16px] font-semibold">Sync my RepoRealm events to Google</div>
            <div className="text-[13px] text-parch-700">Copies your events, your Guilds' events, and your deadlines into a separate "RepoRealm" calendar in your Google account. One way only: changes you make in Google to the RepoRealm calendar are replaced on the next sync. Your other calendars are never touched.</div>
            <SyncLine />
          </div>
        </label>
      )}
      {toggle("calendarReminders", "Reminders and deadlines", "A toast at each event's reminder time, 5 minutes before deadlines, and 5 minutes before Google meetings you haven't declined.")}
      {toggle("focusSeal", "Seal me during Focus time", 'Enter the Sealed Chamber while a Focus time event runs (from Google, or a RepoRealm event titled "Focus time") and leave it when it ends, unless you sealed yourself.')}
      {toggle("shareBusy", "Share when I'm busy", `While a meeting runs (Google or RepoRealm), others see "In a meeting until …" on your card and a calendar badge over you: only that you're busy and until when, never the event. Nothing is stored.${!player ? " Guests share from the demo calendar and their own events." : ""}`)}
    </div>
  );
}
