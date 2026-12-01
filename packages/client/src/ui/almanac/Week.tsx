import { useEffect, useRef } from "react";
import { atMinutes, MINUTES_PER_DAY, minutesOfDay, startOfLocalDay, weekDays } from "../../calendar/dates.ts";
import { entriesOnDay, placeDay, type Entry } from "../../calendar/model.ts";
import { Icon } from "../Pixel.tsx";
import { Block, Chip } from "./Chip.tsx";
import { dayLongFmt, hourFmt, timeFmt, weekdayFmt } from "./look.ts";

export const HOUR_PX = 26;
const FIRST_VISIBLE_HOUR = 7;
const VISIBLE_HOURS = 15;
const ALL_DAY_SHOWN = 2;
/** Hour labels come from a day without a clock change, so every hour has one. */
const LABEL_DAY = atMinutes(new Date(2026, 0, 15).getTime(), 0);

/**
 * Seven columns of hour rows (7:00 to 22:00 in view, the rest a scroll away), an all-day row,
 * and a crimson line at the current time. Chips are as tall as their events. Click an empty
 * slot to add an event at that half hour.
 */
export function WeekView({ entries, cursor, now, firstDay, onOpen, onDay, onAdd }: { entries: readonly Entry[]; cursor: number; now: number; firstDay: number; onOpen: (key: string) => void; onDay: (day: number) => void; onAdd: (day: number, minutes: number | null) => void }) {
  const days = weekDays(cursor, firstDay);
  const today = startOfLocalDay(now);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = FIRST_VISIBLE_HOUR * HOUR_PX;
  }, []);
  const cols = "grid-cols-[44px_repeat(7,minmax(0,1fr))]";
  const slotAt = (day: number, ev: React.MouseEvent<HTMLDivElement>) => {
    const r = ev.currentTarget.getBoundingClientRect();
    const minutes = Math.floor(((ev.clientY - r.top) / HOUR_PX) * 2) * 30;
    onAdd(day, Math.max(0, Math.min(MINUTES_PER_DAY - 30, minutes)));
  };
  return (
    <section aria-label="Week view" className="border-[3px] border-ink bg-parch-500">
      <div className={`grid ${cols} gap-x-[2px]`}>
        <div className="bg-parch-300" />
        {days.map((d) => (
          <button
            key={d}
            type="button"
            onClick={(ev) => {
              ev.stopPropagation();
              onDay(d);
            }}
            className={`flex cursor-pointer items-center justify-center gap-1 border-0 py-1 font-pixel text-[10px] uppercase hover:brightness-95 focus-visible:outline-2 focus-visible:outline-gold-500 ${d === today ? "bg-crimson-500 text-gold-300" : "bg-parch-300 text-parch-700"}`}
            aria-label={`${dayLongFmt.format(d)}${d === today ? " (today)" : ""}`}
          >
            {d === today && <Icon name="pumpkin" size={10} />}
            {weekdayFmt.format(d)} {new Date(d).getDate()}
          </button>
        ))}
        <div className="flex items-center justify-end bg-parch-300 pr-1 font-pixel text-[8px] uppercase text-parch-700">All day</div>
        {days.map((d) => {
          const list = entriesOnDay(entries, d).filter((e) => e.allDay);
          const more = list.length - ALL_DAY_SHOWN;
          return (
            <div key={d} onClick={() => onAdd(d, null)} className="flex min-h-[24px] min-w-0 cursor-pointer flex-col gap-[2px] border-t-2 border-ink bg-parch-100 p-[2px]" title="Click to add an all-day event">
              {list.slice(0, ALL_DAY_SHOWN).map((e) => (
                <Chip key={e.key} entry={e} onOpen={onOpen} time={false} />
              ))}
              {more > 0 && (
                <button
                  type="button"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    onDay(d);
                  }}
                  className="cursor-pointer border-0 bg-transparent p-0 text-left font-pixel text-[9px] text-crimson-700 hover:underline"
                >
                  +{more} more
                </button>
              )}
            </div>
          );
        })}
      </div>
      <div ref={scroller} className="scrollbar-pixel overflow-y-auto border-t-[3px] border-ink" style={{ height: VISIBLE_HOURS * HOUR_PX }} tabIndex={0} aria-label="Hours of the week">
        <div className={`relative grid ${cols} gap-x-[2px]`} style={{ height: 24 * HOUR_PX }}>
          {/* Hour lines across all columns. */}
          {Array.from({ length: 24 }, (_, h) => (
            <div key={h} aria-hidden="true" className="pointer-events-none absolute left-0 right-0 z-0 border-t border-parch-300" style={{ top: h * HOUR_PX }} />
          ))}
          <div className="relative bg-parch-200">
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} className="absolute right-1 font-pixel text-[8px] text-parch-700" style={{ top: h * HOUR_PX + 2 }}>
                {hourFmt.format(LABEL_DAY + h * 3600_000)}
              </div>
            ))}
          </div>
          {days.map((d) => {
            const placed = placeDay(entries, d, 20);
            const isToday = d === today;
            return (
              <div key={d} onClick={(ev) => slotAt(d, ev)} className={`relative min-w-0 cursor-pointer ${isToday ? "bg-[#fbf1d6]" : "bg-parch-50/80"}`} title="Click to add an event at this time">
                {placed.map((p) => (
                  <Block
                    key={p.entry.key}
                    entry={p.entry}
                    onOpen={onOpen}
                    style={{ top: (p.top / 60) * HOUR_PX, height: Math.max(16, (p.height / 60) * HOUR_PX - 1), left: `calc(${(p.lane / p.lanes) * 100}% + 1px)`, width: `calc(${100 / p.lanes}% - 2px)` }}
                  />
                ))}
                {isToday && (
                  <div aria-label={`Now, ${timeFmt.format(now)}`} role="img" className="pointer-events-none absolute left-0 right-0 z-[3] flex items-center" style={{ top: (minutesOfDay(now) / 60) * HOUR_PX - 2 }}>
                    <span className="h-[7px] w-[7px] shrink-0 border border-ink bg-crimson-400" />
                    <span className="h-[3px] flex-1 bg-crimson-500 shadow-[0_1px_0_#1a1220]" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
