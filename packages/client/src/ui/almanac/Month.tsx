import { addLocalDays, monthGrid, moonPhase, MOON_NAMES, sameMonth, startOfLocalDay } from "../../calendar/dates.ts";
import { entriesOnDay, type Entry } from "../../calendar/model.ts";
import { moonUrl } from "../art.ts";
import { Icon } from "../Pixel.tsx";
import { Chip } from "./Chip.tsx";
import { dayLongFmt, weekdayFmt } from "./look.ts";

const SHOWN = 3;

/**
 * Six weeks on a parchment grid: up to three chips a day and "+n", a pumpkin on today, and the
 * moon's phase beside each week. Click a date for its day list, a chip for its card, or an
 * empty part of a day to add an event there.
 */
export function MonthView({ entries, cursor, now, firstDay, onOpen, onDay, onAdd }: { entries: readonly Entry[]; cursor: number; now: number; firstDay: number; onOpen: (key: string) => void; onDay: (day: number) => void; onAdd: (day: number) => void }) {
  const days = monthGrid(cursor, firstDay);
  const today = startOfLocalDay(now);
  const weeks = Array.from({ length: 6 }, (_, w) => days.slice(w * 7, w * 7 + 7));
  return (
    <section aria-label="Month view" className="border-[3px] border-ink bg-parch-500">
      <div className="grid grid-cols-[20px_repeat(7,minmax(0,1fr))] gap-[2px]">
        <div className="bg-parch-300" />
        {weeks[0]!.map((d) => (
          <div key={d} className="bg-parch-300 py-[2px] text-center font-pixel text-[9px] uppercase tracking-wider text-parch-700">
            {weekdayFmt.format(d)}
          </div>
        ))}
        {weeks.map((week) => {
          const phase = moonPhase(addLocalDays(week[0]!, 3) + 12 * 3600_000);
          return [
            <div key={`moon-${week[0]}`} className="flex items-start justify-center bg-parch-300 pt-1" title={MOON_NAMES[phase]}>
              <img src={moonUrl(phase)} alt={MOON_NAMES[phase]} className="pixel block h-[14px] w-[14px]" />
            </div>,
            ...week.map((day) => {
              const list = entriesOnDay(entries, day);
              const isToday = day === today;
              const inMonth = sameMonth(day, cursor);
              const more = list.length - SHOWN;
              const weekend = [0, 6].includes(new Date(day).getDay());
              return (
                <div
                  key={day}
                  onClick={() => onAdd(day)}
                  className={`relative flex min-h-[74px] min-w-0 cursor-pointer flex-col gap-[2px] p-[3px] ${inMonth ? (weekend ? "bg-parch-100" : "bg-parch-50") : "bg-parch-200 text-parch-500"} hover:brightness-[1.03]`}
                  title="Click to add an event on this day"
                >
                  {isToday && <div aria-hidden="true" className="pointer-events-none absolute inset-0 border-[3px] border-crimson-500" />}
                  <div className="relative flex items-center gap-1">
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onDay(day);
                      }}
                      className={`cursor-pointer border-0 bg-transparent p-0 font-pixel text-[11px] leading-none hover:underline focus-visible:outline-2 focus-visible:outline-gold-500 ${isToday ? "font-bold text-crimson-700" : inMonth ? "text-ink" : "text-parch-500"}`}
                      aria-label={`${dayLongFmt.format(day)}${isToday ? " (today)" : ""}: ${list.length} ${list.length === 1 ? "entry" : "entries"}`}
                    >
                      {new Date(day).getDate()}
                    </button>
                    {isToday && <Icon name="pumpkin" size={10} />}
                    {more > 0 && (
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          onDay(day);
                        }}
                        className="ml-auto cursor-pointer border-0 bg-transparent p-0 font-pixel text-[9px] text-crimson-700 hover:underline"
                        aria-label={`${more} more on ${dayLongFmt.format(day)}`}
                      >
                        +{more}
                      </button>
                    )}
                  </div>
                  {list.slice(0, SHOWN).map((e) => (
                    <Chip key={e.key} entry={e} onOpen={onOpen} />
                  ))}
                </div>
              );
            }),
          ];
        })}
      </div>
    </section>
  );
}
