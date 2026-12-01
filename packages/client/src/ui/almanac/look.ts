import type { CSSProperties } from "react";
import { addLocalDays } from "../../calendar/dates.ts";
import type { Entry, EntryStyle } from "../../calendar/model.ts";
import type { IconName } from "../../forge/ui.ts";

/** How each kind of Almanac entry looks: a pixel icon, a label, paper colour, ink colour, and the stripe down its left edge. */
export interface Look {
  icon: IconName;
  label: string;
  chip: string;
  text: string;
  stripe: string;
}

export const LOOK: Record<EntryStyle, Look> = {
  mine: { icon: "event", label: "Your event", chip: "bg-[#dfe8fb]", text: "text-ink", stripe: "#3a8ef0" },
  guild: { icon: "event", label: "Guild event", chip: "bg-parch-50", text: "text-ink", stripe: "#a8875a" },
  deadline: { icon: "deadline", label: "Deadline", chip: "bg-[#f6d7cb]", text: "text-crimson-700", stripe: "#922a2a" },
  reminder: { icon: "reminder", label: "Reminder", chip: "bg-[#fae7ae]", text: "text-ink", stripe: "#e0a83a" },
  claim: { icon: "claim", label: "Claim lapses", chip: "bg-[#d6eeee]", text: "text-ink", stripe: "#5a8a9a" },
  milestone: { icon: "milestone", label: "Milestone due", chip: "bg-[#e2edcd]", text: "text-ink", stripe: "#4a7a2a" },
  hunt: { icon: "hunt", label: "Blood Moon Hunt", chip: "bg-[#4a1418]", text: "text-glint", stripe: "#e0303a" },
  google: { icon: "google", label: "Google Calendar", chip: "bg-[#fbfaf4]", text: "text-ink", stripe: "#4a86c8" },
  focus: { icon: "google", label: "Focus time", chip: "bg-[#e6dcff]", text: "text-ink", stripe: "#9046ff" },
  away: { icon: "google", label: "Out of office", chip: "bg-parch-200", text: "text-ink", stripe: "#a8875a" },
};

/** The legend under the Almanac, one swatch per kind. */
export const LEGEND: EntryStyle[] = ["mine", "guild", "deadline", "reminder", "claim", "milestone", "hunt", "google"];

const hex = (c: string) => {
  const m = /^#([0-9a-f]{6})$/i.exec(c);
  const n = m ? parseInt(m[1]!, 16) : 0xa8875a;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
};

/** A Guild colour washed into parchment, so ink stays readable on it. */
export function wash(color: string, amount = 0.3): string {
  const [r, g, b] = hex(color);
  const [pr, pg, pb] = hex("#f4e6c0");
  const mix = (x: number, p: number) => Math.round(p + (x - p) * amount);
  return `rgb(${mix(r, pr)} ${mix(g, pg)} ${mix(b, pb)})`;
}

export const stripeOf = (e: Entry) => (e.style === "guild" ? (e.guild?.color ?? LOOK.guild.stripe) : LOOK[e.style].stripe);

export function chipStyle(e: Entry): CSSProperties {
  return { borderLeftColor: stripeOf(e), ...(e.style === "guild" ? { backgroundColor: wash(stripeOf(e)) } : {}) };
}

export function labelOf(e: Entry): string {
  if (e.style === "guild") return `${e.guild?.name ?? "Guild"} Guild event`;
  if ((e.style === "google" || e.style === "focus" || e.style === "away") && e.demo) return e.style === "google" ? "Demo calendar" : `${LOOK[e.style].label} · demo`;
  if (e.rr?.scope === "guild" && (e.style === "deadline" || e.style === "reminder")) return `${e.guild?.name ?? "Guild"} ${LOOK[e.style].label.toLowerCase()}`;
  return LOOK[e.style].label;
}

export const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
export const hourFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric" });
export const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" });
export const dayLongFmt = new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long" });
export const weekdayFmt = new Intl.DateTimeFormat(undefined, { weekday: "short" });
export const monthFmt = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
export const shortDateFmt = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });
export const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** "Tue 1 Dec · 10:00–10:15", "Tue 1 Dec · all day", "1 Dec – 3 Dec · all day", or "Tue 1 Dec · 17:00". */
export function whenText(e: Entry): string {
  if (e.allDay) {
    const last = addLocalDays(e.end, -1);
    return last > e.start ? `${shortDateFmt.format(e.start)} – ${shortDateFmt.format(last)} · all day` : `${dayFmt.format(e.start)} · all day`;
  }
  if (e.moment) return `${dayFmt.format(e.start)} · ${timeFmt.format(e.start)}`;
  const sameDay = new Date(e.start).toDateString() === new Date(e.end - 1).toDateString();
  return sameDay ? `${dayFmt.format(e.start)} · ${timeFmt.format(e.start)}–${timeFmt.format(e.end)}` : `${dayFmt.format(e.start)} ${timeFmt.format(e.start)} – ${dayFmt.format(e.end)} ${timeFmt.format(e.end)}`;
}

/** A chip's short time: "10:00", "all day", or nothing. */
export const chipTime = (e: Entry) => (e.allDay ? "" : timeFmt.format(e.start));

export const ariaOf = (e: Entry) => `${e.title}, ${whenText(e)}, ${labelOf(e)}`;

export const linkClass = "font-semibold text-crimson-700 underline decoration-2 underline-offset-2 hover:text-crimson-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-500";
export const fieldClass = "w-full border-[3px] border-ink bg-parch-50 px-2 py-1 font-ui text-[15px] text-ink outline-none placeholder:text-parch-500 focus:border-gold-500 disabled:opacity-60";
