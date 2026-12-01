import { addLocalDays, startOfLocalDay } from "../../calendar/dates.ts";
import { httpsUrl } from "../../calendar/events.ts";
import { entriesOnDay, type Entry } from "../../calendar/model.ts";
import { AGENDA_DAYS } from "../../calendar/store.ts";
import { Icon } from "../Pixel.tsx";
import { ariaOf, chipStyle, dayLongFmt, labelOf, linkClass, LOOK, timeFmt } from "./look.ts";

function When({ e, day }: { e: Entry; day: number }) {
  if (e.allDay) return <>ALL DAY</>;
  const started = e.start < day;
  if (e.moment) return <>{timeFmt.format(e.start)}</>;
  return (
    <>
      <span aria-hidden="true">
        {started ? "…" : timeFmt.format(e.start)}
        <br />
        <span className="text-[9px]">{timeFmt.format(e.end)}</span>
      </span>
      <span className="sr-only">
        {started ? "until" : `${timeFmt.format(e.start)} to`} {timeFmt.format(e.end)}
      </span>
    </>
  );
}

function Row({ e, day, now, onOpen }: { e: Entry; day: number; now: number; onOpen: (key: string) => void }) {
  const look = LOOK[e.style];
  const running = !e.allDay && !e.moment && e.start <= now && now < e.end;
  const join = httpsUrl(e.google?.joinUrl);
  return (
    <li className="flex items-start gap-2">
      <div className="w-[60px] shrink-0 pt-1 text-right font-pixel text-[10px] leading-tight text-parch-700">
        <When e={e} day={day} />
      </div>
      <div className={`flex min-w-0 flex-1 items-start gap-2 border-2 border-l-[6px] border-ink px-2 py-1 ${look.chip} ${look.text} ${e.free ? "border-dashed" : ""}`} style={chipStyle(e)}>
        <Icon name={look.icon} size={14} className="mt-0.5" />
        <button type="button" onClick={() => onOpen(e.key)} className="min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-left text-inherit focus-visible:outline-2 focus-visible:outline-gold-500" aria-label={ariaOf(e)}>
          <span className="block break-words text-[15px] font-semibold leading-tight">{e.title}</span>
          <span className="flex flex-wrap gap-x-2 font-pixel text-[9px] uppercase opacity-80">
            <span>{labelOf(e)}</span>
            {e.free && <span>Free</span>}
            {running && <span className="text-crimson-500">Now</span>}
            {e.rr && !e.editable && <span>read-only</span>}
          </span>
        </button>
        {join && (
          <a className={`${linkClass} shrink-0 text-[13px]`} href={join} target="_blank" rel="noreferrer" aria-label={`Join: ${e.title} (new tab)`}>
            Join ↗
          </a>
        )}
      </div>
    </li>
  );
}

/** The next 14 days from the cursor, as lists: today always (with a line at the current time), other days when they hold something. */
export function AgendaView({ entries, cursor, now, onOpen }: { entries: readonly Entry[]; cursor: number; now: number; onOpen: (key: string) => void }) {
  const first = startOfLocalDay(cursor);
  const today = startOfLocalDay(now);
  const days = Array.from({ length: AGENDA_DAYS }, (_, k) => addLocalDays(first, k));
  const sections = days.map((day) => ({ day, list: entriesOnDay(entries, day) })).filter((s) => s.list.length > 0 || s.day === today);
  return (
    <section aria-label="Agenda" className="scrollbar-pixel max-h-[min(470px,56vh)] overflow-auto pr-1">
      {sections.length === 0 && <p className="m-0 py-3 text-[15px]">Nothing in these two weeks. Even the ghosts are resting.</p>}
      {sections.map(({ day, list }) => {
        const isToday = day === today;
        const allDay = list.filter((e) => e.allDay);
        const timed = list.filter((e) => !e.allDay);
        const started = isToday ? timed.filter((e) => e.start <= now).length : 0;
        const row = (e: Entry) => <Row key={e.key} e={e} day={day} now={now} onOpen={onOpen} />;
        return (
          <section key={day} aria-label={dayLongFmt.format(day)} className="mb-3">
            <h3 className={`m-0 mb-1.5 flex items-center gap-1.5 border-b-2 pb-0.5 font-pixel text-[11px] uppercase tracking-wider ${isToday ? "border-crimson-500 text-crimson-700" : "border-parch-500 text-parch-700"}`}>
              {isToday && <Icon name="pumpkin" size={12} />}
              {isToday ? `Today · ${dayLongFmt.format(day)}` : dayLongFmt.format(day)}
            </h3>
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {allDay.map(row)}
              {timed.slice(0, started).map(row)}
              {isToday && (
                <li className="flex items-center gap-2" aria-label={`Now, ${timeFmt.format(now)}`}>
                  <span className="w-[60px] shrink-0 text-right font-pixel text-[9px] uppercase leading-tight text-crimson-500">
                    Now
                    <br />
                    {timeFmt.format(now)}
                  </span>
                  <span aria-hidden="true" className="h-[3px] flex-1 bg-crimson-500 shadow-[0_1px_0_#1a1220]" />
                </li>
              )}
              {timed.slice(started).map(row)}
            </ul>
            {isToday && list.length === 0 && <p className="m-0 mt-1 text-[13px] text-parch-700">Nothing else today.</p>}
          </section>
        );
      })}
    </section>
  );
}
