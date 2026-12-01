import { useState, type ReactNode } from "react";
import { httpsUrl } from "../../calendar/events.ts";
import { entriesOnDay, type Entry } from "../../calendar/model.ts";
import { deleteEvent } from "../../calendar/store.ts";
import type { IconName } from "../../forge/ui.ts";
import { game } from "../../game/Game.ts";
import { useUi } from "../../store/ui.ts";
import { Btn, Icon, Label } from "../Pixel.tsx";
import { Chip } from "./Chip.tsx";
import { dayLongFmt, labelOf, linkClass, LOOK, stripeOf, whenText, ZONE } from "./look.ts";

/** A sheet of parchment laid over the right side of the Almanac (details, a day, the form). `footer` stays in view. */
export function Sheet({ label, title, icon, onClose, closeLabel, children, footer }: { label: string; title: ReactNode; icon?: IconName; onClose: () => void; closeLabel: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <section
      aria-label={label}
      className="frame frame-parchment absolute bottom-0 right-0 top-0 z-20 flex w-[min(360px,100%)] flex-col shadow-[-8px_8px_0_rgb(26_18_32/0.45)]"
      style={{ borderWidth: "calc(5 * var(--px))" }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="mb-2 flex items-start gap-2">
        {icon && <Icon name={icon} size={18} className="mt-0.5" />}
        <h3 className="m-0 min-w-0 flex-1 break-words text-[18px] font-bold leading-tight">{title}</h3>
        <button type="button" className="btn btn-wood h-7 w-7 shrink-0 !p-0" onClick={onClose} aria-label={closeLabel}>
          <span className="text-[12px] text-glint">✕</span>
        </button>
      </div>
      <div className="scrollbar-pixel min-h-0 flex-1 overflow-auto pr-1">{children}</div>
      {footer && <div className="mt-2 shrink-0 border-t-2 border-parch-500 pt-2">{footer}</div>}
    </section>
  );
}

const linkName = (url: string) => (url.startsWith("https://github.com/") ? "Open on GitHub ↗" : "Open link ↗");

/** The entity a Claim item is about, when it stands in this Area (to show its card). */
function claimedEntity(e: Entry): string | null {
  const id = e.item?.source === "claim" ? e.item.id.replace(/^claim:/, "") : null;
  return id && game.entity(id) ? id : null;
}

/** One entry's card: what, when, whose, its links, and Edit and Delete when the viewer may. */
export function DetailSheet({ entry, onClose, onEdit }: { entry: Entry; onClose: () => void; onEdit: (e: Entry) => void }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const look = LOOK[entry.style];
  const rr = entry.rr;
  const links: { href: string; label: string }[] = [];
  const add = (href: string | null | undefined, label?: string) => {
    const url = httpsUrl(href);
    if (url && !links.some((l) => l.href === url)) links.push({ href: url, label: label ?? linkName(url) });
  };
  add(rr?.link);
  add(entry.item?.url);
  add(entry.google?.joinUrl, "Join ↗");
  add(entry.google?.htmlLink, entry.demo ? "Open Google Calendar ↗" : "Open in Google Calendar ↗");
  const entity = claimedEntity(entry);
  const remove = async () => {
    if (!rr) return;
    setBusy(true);
    const ok = await deleteEvent(rr.id);
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Sheet label={`Details: ${entry.title}`} title={entry.title} icon={look.icon} onClose={onClose} closeLabel="Close the details">
      <div className="mb-2 inline-flex items-center gap-1.5 border-2 border-ink px-1.5 py-0.5 font-pixel text-[9px] uppercase" style={{ background: stripeOf(entry), color: entry.style === "reminder" || entry.style === "google" ? "#1a1220" : "#fff6d8" }}>
        {labelOf(entry)}
      </div>
      <Label>When</Label>
      <div className="mb-2 text-[15px] font-semibold">{whenText(entry)}</div>
      <div className="mb-2 text-[12px] text-parch-700">Times in {ZONE}</div>
      {rr && (
        <>
          <Label>{rr.scope === "guild" ? "Guild" : "Who sees it"}</Label>
          <div className="mb-2 flex items-center gap-1.5 text-[14px]">
            {rr.scope === "guild" && <span className="inline-block h-3 w-3 border-2 border-ink" style={{ background: stripeOf(entry) }} />}
            {rr.scope === "guild" ? `${entry.guild?.name ?? rr.guildId} Guild members` : "Only you"}
          </div>
          <div className="mb-2 text-[13px] text-parch-700">Added by {rr.createdByName}</div>
          {rr.remindMinutes !== null && <div className="mb-2 text-[13px]">Reminder {rr.remindMinutes === 0 ? "at the time" : rr.remindMinutes >= 1440 ? `${Math.round(rr.remindMinutes / 1440)} day${rr.remindMinutes >= 2880 ? "s" : ""} before` : rr.remindMinutes >= 60 ? `${Math.round(rr.remindMinutes / 60)} hour${rr.remindMinutes >= 120 ? "s" : ""} before` : `${rr.remindMinutes} minutes before`}</div>}
          {rr.notes && <p className="mb-2 mt-0 whitespace-pre-wrap break-words border-l-4 border-parch-500 bg-parch-100 px-2 py-1 text-[14px]">{rr.notes}</p>}
        </>
      )}
      {entry.item && (
        <>
          {entry.item.repo && <div className="mb-1 text-[13px] text-parch-700">{entry.item.repo}</div>}
          {entry.item.detail && <p className="mb-2 mt-0 text-[14px]">{entry.item.detail}</p>}
        </>
      )}
      {entry.google && <p className="mb-2 mt-0 text-[13px] text-parch-700">{entry.demo ? "From the Hollowmere demo calendar." : "From your Google Calendar. Read-only here: change it in Google Calendar."}</p>}
      {links.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-x-3 gap-y-1 text-[14px]">
          {links.map((l) => (
            <a key={l.href} className={linkClass} href={l.href} target="_blank" rel="noreferrer">
              {l.label}
            </a>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {entry.item?.source === "hunt" && (
          <Btn tone="crimson" onClick={() => useUi.getState().set({ panel: { kind: "bounty" } })}>
            Open the Bounty Board
          </Btn>
        )}
        {entity && (
          <Btn onClick={() => useUi.getState().set({ panel: { kind: "inspect", id: entity } })}>Show its card</Btn>
        )}
        {rr && entry.editable && !confirm && (
          <>
            <Btn tone="moss" onClick={() => onEdit(entry)}>
              Edit
            </Btn>
            <Btn tone="crimson" onClick={() => setConfirm(true)}>
              Delete
            </Btn>
          </>
        )}
        {rr && entry.editable && confirm && (
          <div className="flex w-full flex-wrap items-center gap-2 border-2 border-crimson-500 bg-parch-100 px-2 py-1.5" role="alert">
            <span className="flex-1 text-[14px] font-semibold">Delete this {rr.kind}{rr.scope === "guild" ? " for the whole Guild" : ""}?</span>
            <Btn tone="crimson" disabled={busy} onClick={() => void remove()}>
              Yes, delete
            </Btn>
            <Btn disabled={busy} onClick={() => setConfirm(false)}>
              Keep it
            </Btn>
          </div>
        )}
      </div>
      {rr && !entry.editable && <p className="mb-0 mt-2 text-[12px] text-parch-700">Only {rr.createdByName} or a Guildmaster can change it.</p>}
      {entry.item && <p className="mb-0 mt-2 text-[12px] text-parch-700">From the Realm's real state: it changes when the work does.</p>}
    </Sheet>
  );
}

/** Everything on one day, with a way to add more. */
export function DaySheet({ day, entries, onOpen, onAdd, onClose }: { day: number; entries: readonly Entry[]; onOpen: (key: string) => void; onAdd: (day: number) => void; onClose: () => void }) {
  const list = entriesOnDay(entries, day);
  return (
    <Sheet label={`Day: ${dayLongFmt.format(day)}`} title={dayLongFmt.format(day)} icon="calendar" onClose={onClose} closeLabel="Close the day">
      {list.length === 0 ? <p className="mt-0 text-[14px]">Nothing on this day yet.</p> : null}
      <ul className="m-0 mb-3 flex list-none flex-col gap-1 p-0">
        {list.map((e) => (
          <li key={e.key}>
            <Chip entry={e} onOpen={onOpen} className="!h-[22px]" />
          </li>
        ))}
      </ul>
      <Btn tone="moss" onClick={() => onAdd(day)}>
        + Add on this day
      </Btn>
    </Sheet>
  );
}
