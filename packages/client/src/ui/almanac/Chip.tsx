import type { CSSProperties } from "react";
import type { Entry } from "../../calendar/model.ts";
import { Icon } from "../Pixel.tsx";
import { ariaOf, chipStyle, chipTime, LOOK, timeFmt } from "./look.ts";

/** One entry as a small chip (month cells, the all-day row, the day list). Opens its card. */
export function Chip({ entry, onOpen, time = true, className = "" }: { entry: Entry; onOpen: (key: string) => void; time?: boolean; className?: string }) {
  const look = LOOK[entry.style];
  const t = time ? chipTime(entry) : "";
  return (
    <button
      type="button"
      onClick={(ev) => {
        ev.stopPropagation();
        onOpen(entry.key);
      }}
      className={`flex h-[17px] w-full min-w-0 cursor-pointer items-center gap-1 border-2 border-l-4 border-ink px-[3px] text-left leading-none hover:brightness-95 focus-visible:outline-2 focus-visible:outline-gold-500 ${look.chip} ${look.text} ${entry.free ? "border-dashed" : ""} ${className}`}
      style={chipStyle(entry)}
      aria-label={ariaOf(entry)}
      title={ariaOf(entry)}
    >
      <Icon name={look.icon} size={9} />
      {t && <span className="shrink-0 font-pixel text-[8px]">{t}</span>}
      <span className="min-w-0 truncate text-[12px] font-semibold">{entry.title}</span>
    </button>
  );
}

/** An entry in the week view, sized by its duration (moments get a short marker). */
export function Block({ entry, onOpen, style }: { entry: Entry; onOpen: (key: string) => void; style: CSSProperties }) {
  const look = LOOK[entry.style];
  const tall = typeof style.height === "number" && style.height >= 30;
  return (
    <button
      type="button"
      onClick={(ev) => {
        ev.stopPropagation();
        onOpen(entry.key);
      }}
      className={`absolute z-[1] flex min-w-0 cursor-pointer flex-col items-stretch overflow-hidden border-2 border-l-4 border-ink px-[3px] text-left leading-tight hover:z-[2] hover:brightness-95 focus-visible:z-[2] focus-visible:outline-2 focus-visible:outline-gold-500 ${look.chip} ${look.text} ${entry.free ? "border-dashed" : ""} ${entry.moment ? "shadow-[0_2px_0_rgb(26_18_32/0.35)]" : ""}`}
      style={{ ...chipStyle(entry), ...style }}
      aria-label={ariaOf(entry)}
      title={ariaOf(entry)}
    >
      <span className="flex min-w-0 items-center gap-1">
        <Icon name={look.icon} size={9} />
        {!tall && <span className="shrink-0 font-pixel text-[8px]">{timeFmt.format(entry.start)}</span>}
        <span className="min-w-0 truncate text-[12px] font-semibold">{entry.title}</span>
      </span>
      {tall && <span className="font-pixel text-[8px] opacity-80">{entry.moment ? timeFmt.format(entry.start) : `${timeFmt.format(entry.start)}–${timeFmt.format(entry.end)}`}</span>}
    </button>
  );
}
