import { useEffect, useRef, useState, type ReactNode } from "react";
import { demoAgenda } from "../calendar/demo.ts";
import { addLocalDays, AGENDA_DAYS, httpsUrl, startOfLocalDay, type CalendarEvent } from "../calendar/events.ts";
import { connectCalendar, disconnectCalendar, retryCalendar } from "../calendar/index.ts";
import { useUi, type CalendarState } from "../store/ui.ts";
import { close, Modal } from "./Panels.tsx";
import { Btn, Label, Panel } from "./Pixel.tsx";

/**
 * The Almanac (Requirement 36.3): this week's calendar in the viewer's own time zone, read-only,
 * with links to each event in Google Calendar and to its video meeting. Guests see the demo week.
 */

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long" });
const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

const KIND: Record<CalendarEvent["kind"], { chip: string; tag: string | null }> = {
  default: { chip: "border-l-mana bg-parch-50", tag: null },
  focusTime: { chip: "border-l-kiro bg-[#e6dcff]", tag: "Focus time" },
  outOfOffice: { chip: "border-l-parch-500 bg-parch-200", tag: "Out of office" },
};

interface Day {
  start: number;
  allDay: CalendarEvent[];
  timed: CalendarEvent[];
}

/** One section per day. A timed event sits under the day it starts (one running since before today, under today). */
function week(events: readonly CalendarEvent[], now: number): Day[] {
  const first = startOfLocalDay(now);
  const sits = (e: CalendarEvent) => Math.max(e.start, first);
  return Array.from({ length: AGENDA_DAYS }, (_, k) => {
    const start = addLocalDays(first, k);
    const end = addLocalDays(first, k + 1);
    return {
      start,
      allDay: events.filter((e) => e.allDay && e.start < end && e.end > start),
      timed: events.filter((e) => !e.allDay && sits(e) >= start && sits(e) < end),
    };
  });
}

const linkClass = "font-semibold text-crimson-700 underline decoration-2 underline-offset-2 hover:text-crimson-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-500";

function EventChip({ e, now }: { e: CalendarEvent; now: number }) {
  const look = KIND[e.kind];
  const open = httpsUrl(e.htmlLink);
  const join = httpsUrl(e.joinUrl);
  const running = !e.allDay && e.start <= now && now < e.end;
  return (
    <li className="flex items-start gap-2">
      <div className="w-[64px] shrink-0 pt-1 text-right font-pixel text-[11px] leading-tight text-parch-700">
        {e.allDay ? (
          "ALL DAY"
        ) : (
          <>
            <span aria-hidden="true">
              {timeFmt.format(e.start)}
              <br />
              <span className="text-[10px]">{timeFmt.format(e.end)}</span>
            </span>
            <span className="sr-only">
              {timeFmt.format(e.start)} to {timeFmt.format(e.end)}
            </span>
          </>
        )}
      </div>
      <div className={`min-w-0 flex-1 border-2 border-l-[6px] border-ink px-2 py-1 ${look.chip} ${e.free ? "border-dashed" : ""}`}>
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="break-words text-[15px] font-semibold">{e.title}</span>
          {look.tag && <span className="font-pixel text-[9px] uppercase text-parch-700">{look.tag}</span>}
          {e.free && <span className="font-pixel text-[9px] uppercase text-parch-700">Free</span>}
          {running && <span className="font-pixel text-[9px] uppercase text-crimson-500">Now</span>}
        </div>
        {(join || open) && (
          <div className="mt-0.5 flex flex-wrap gap-x-3 text-[13px]">
            {join && (
              <a className={linkClass} href={join} target="_blank" rel="noreferrer" aria-label={`Join: ${e.title} (new tab)`}>
                Join ↗
              </a>
            )}
            {open && (
              <a className={linkClass} href={open} target="_blank" rel="noreferrer" aria-label={`Open in Google Calendar: ${e.title} (new tab)`}>
                Open in Google Calendar ↗
              </a>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

function NowLine({ now }: { now: number }) {
  return (
    <li className="flex items-center gap-2">
      <span className="w-[64px] shrink-0 text-right font-pixel text-[10px] uppercase leading-tight text-crimson-500">
        Now
        <br />
        {timeFmt.format(now)}
      </span>
      <span aria-hidden="true" className="h-[3px] flex-1 bg-crimson-500 shadow-[0_1px_0_#1a1220]" />
    </li>
  );
}

function DaySection({ day, today, now }: { day: Day; today: boolean; now: number }) {
  const id = `almanac-${day.start}`;
  const chips = (list: CalendarEvent[]) => list.map((e) => <EventChip key={e.id} e={e} now={now} />);
  // Today's current-time line goes after everything that has started.
  const started = today ? day.timed.filter((e) => e.start <= now).length : 0;
  const empty = day.allDay.length === 0 && day.timed.length === 0;
  return (
    <section aria-labelledby={id} className="mb-3">
      <h3 id={id} className="mb-1.5 border-b-2 border-parch-500 pb-0.5 font-pixel text-[11px] uppercase tracking-wider text-parch-700">
        {today ? `Today · ${dayFmt.format(day.start)}` : dayFmt.format(day.start)}
      </h3>
      {(!empty || today) && (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {chips(day.allDay)}
          {chips(day.timed.slice(0, started))}
          {today && <NowLine now={now} />}
          {chips(day.timed.slice(started))}
        </ul>
      )}
      {empty && <p className="m-0 mt-1 text-[13px] text-parch-700">Nothing planned.</p>}
    </section>
  );
}

function StatusRow({ cal, player }: { cal: CalendarState; player: boolean }) {
  if (!player) return null;
  const row = (text: string, action?: ReactNode) => (
    <div className="mb-2 flex flex-wrap items-center gap-2 border-2 border-parch-500 bg-parch-100 px-2 py-1.5 text-[14px]">
      <span className="min-w-[200px] flex-1" role="status">
        {text}
      </span>
      {action}
    </div>
  );
  switch (cal.status) {
    case "unconfigured":
      return row("Calendar connection isn't set up on this server, so this is the demo calendar.");
    case "disconnected":
      return row(
        cal.message ?? "Connect your Google Calendar to see your own week here.",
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

export function AlmanacPanel() {
  const cal = useUi((s) => s.calendar);
  const player = useUi((s) => s.entry?.kind === "player");
  const [now, setNow] = useState(() => Date.now());
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  // Keyboard users land in the agenda: Tab reaches the links, arrow keys scroll, Esc closes.
  useEffect(() => list.current?.focus({ preventScroll: true }), []);
  // Guests only ever see the demo week.
  const demo = !player || cal.source === "demo";
  const events = demo ? (cal.source === "demo" && cal.events.length > 0 ? cal.events : demoAgenda(now)) : cal.events;
  const days = week(events, now);
  const waiting = !demo && cal.lastUpdated === null;
  const nothing = days.every((d) => d.allDay.length === 0 && d.timed.length === 0);
  let body: ReactNode;
  if (waiting) body = <p className="m-0 py-2 text-[15px]">{cal.status === "error" ? "Nothing to show until Google answers." : cal.status === "expired" ? "Reconnect to read your calendar." : "Reading your calendar…"}</p>;
  else if (nothing) body = <p className="m-0 py-2 text-[15px]">Nothing on your calendar this week. Enjoy the quiet.</p>;
  else body = days.map((d, k) => <DaySection key={d.start} day={d} today={k === 0} now={now} />);
  return (
    <Modal wide>
      <Panel title="Almanac" onClose={close} icon="calendar">
        <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          {demo && <span className="border-2 border-ink bg-gold-300 px-1.5 py-0.5 font-pixel text-[10px] uppercase text-ink">Demo calendar · Hollowmere Inc.</span>}
          <span className="text-[13px] text-parch-700">
            Times in {ZONE}
            {!demo && cal.lastUpdated !== null ? ` · updated ${timeFmt.format(cal.lastUpdated)}` : ""}
          </span>
        </div>
        <StatusRow cal={cal} player={player} />
        <div ref={list} tabIndex={0} aria-label="This week's calendar" className="max-h-[56vh] overflow-auto pr-1 outline-none scrollbar-pixel focus-visible:outline-2 focus-visible:outline-gold-500">
          {body}
        </div>
        <p className="mb-0 mt-2 text-[12px] text-parch-700">Read-only: add or change events in Google Calendar.{demo ? "" : " Your events stay in this browser."}</p>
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
      text = `Google Calendar connected (read-only)${cal.lastUpdated !== null ? `, updated ${timeFmt.format(cal.lastUpdated)}` : ""}.`;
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

/** Settings → Calendar: connect or disconnect (GitHub Players only), reminders, Focus-time sealing. */
export function CalendarSettings() {
  const s = useUi((st) => st.settings);
  const set = useUi((st) => st.setSettings);
  const cal = useUi((st) => st.calendar);
  const player = useUi((st) => st.entry?.kind === "player");
  const toggle = (key: "calendarReminders" | "focusSeal", label: string, desc: string) => (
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
          <div className="text-[15px]">Guests see the Hollowmere demo calendar.</div>
        ) : cal.status === "unconfigured" ? (
          <div className="text-[15px]">Calendar connection isn't set up on this server.</div>
        ) : (
          <Connection cal={cal} />
        )}
        <div className="text-[12px] text-parch-700">Read-only and only in this browser: your events and your Google sign-in never reach the RepoRealm server. Open the Almanac with K.</div>
      </div>
      {toggle("calendarReminders", "Meeting reminders", "A toast 5 minutes before each event you haven't declined.")}
      {toggle("focusSeal", "Seal me during Focus time", "Enter the Sealed Chamber while a Focus time event runs and leave it when the event ends, unless you sealed yourself.")}
      <label className="mb-2 flex cursor-not-allowed items-center gap-3 bg-parch-50 px-2 py-2 opacity-60">
        <input type="checkbox" checked={s.shareBusy} disabled className="h-5 w-5 accent-crimson-500" />
        <div className="flex-1">
          <div className="text-[16px] font-semibold">
            Share when I'm busy <span className="font-pixel text-[10px] text-parch-700">COMING SOON</span>
          </div>
          <div className="text-[13px] text-parch-700">Teammates will see "In a meeting until …" on your card: only that you're busy and until when, never the event.</div>
        </div>
      </label>
    </div>
  );
}
