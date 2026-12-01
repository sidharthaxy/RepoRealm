import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CalendarKind } from "@reporealm/shared";
import { buildInput, defaultRemind, REMIND_CHOICES, type Draft, type DraftErrors, type DraftField } from "../../calendar/form.ts";
import { deleteEvent, saveEvent, type MyGuild } from "../../calendar/store.ts";
import type { IconName } from "../../forge/ui.ts";
import { Btn, Icon, Label } from "../Pixel.tsx";
import { fieldClass, ZONE } from "./look.ts";
import { Sheet } from "./Sheet.tsx";

const KINDS: { kind: CalendarKind; label: string; icon: IconName }[] = [
  { kind: "event", label: "Event", icon: "event" },
  { kind: "deadline", label: "Deadline", icon: "deadline" },
  { kind: "reminder", label: "Reminder", icon: "reminder" },
];

/** Native pickers in parchment colours (the page itself is dark). */
const light = { colorScheme: "light" } as const;
const FORM_ID = "almanac-event-form";

function Field({ label, error, children, htmlFor }: { label: string; error?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="mb-2">
      <label htmlFor={htmlFor}>
        <Label>{label}</Label>
      </label>
      <div className="mt-0.5">{children}</div>
      {error && (
        <div className="mt-0.5 text-[13px] font-semibold text-crimson-700" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

/**
 * Add or edit a RepoRealm event (Requirement 36.2): kind, title, date, all day or times, who
 * it's for, a link, notes, and a reminder, checked with the Server's own schema before it's
 * sent. Enter saves (Ctrl+Enter in the notes), Esc closes.
 */
export function EventForm({ initial, guilds, guest, canDelete, onClose, onSaved }: { initial: Draft; guilds: readonly MyGuild[]; guest: boolean; canDelete: boolean; onClose: () => void; onSaved: (id: string | null) => void }) {
  const [d, setD] = useState(initial);
  const [errors, setErrors] = useState<DraftErrors>({});
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const title = useRef<HTMLInputElement>(null);
  useEffect(() => title.current?.focus(), []);
  const up = (p: Partial<Draft>) => {
    setD((x) => {
      const next = { ...x, ...p };
      // A reminder still at the old default follows the new kind or all-day switch.
      if (("kind" in p || "allDay" in p) && x.remind === defaultRemind(x.kind, x.allDay)) next.remind = defaultRemind(next.kind, next.allDay);
      return next;
    });
    setErrors({});
  };
  const submit = async () => {
    if (busy) return;
    const r = buildInput(d);
    if (!r.ok) {
      setErrors(r.errors);
      return;
    }
    setBusy(true);
    const saved = await saveEvent(r.input, d.id);
    setBusy(false);
    if (saved.ok) onSaved(saved.id);
    else setErrors({ form: saved.message });
  };
  const remove = async () => {
    if (!d.id) return;
    setBusy(true);
    const ok = await deleteEvent(d.id);
    setBusy(false);
    if (ok) onSaved(null);
  };
  const err = (f: DraftField) => errors[f];
  const id = (f: string) => `almanac-${f}`;
  const timed = !d.allDay;
  const footer = (
    <>
      {errors.form && (
        <div className="mb-2 border-2 border-crimson-500 bg-parch-100 px-2 py-1 text-[13px] font-semibold text-crimson-700" role="alert">
          {errors.form}
        </div>
      )}
      {confirm ? (
        <div className="flex flex-wrap items-center gap-2 border-2 border-crimson-500 bg-parch-100 px-2 py-1.5" role="alert">
          <span className="flex-1 text-[14px] font-semibold">Delete it{d.scope !== "me" ? " for the whole Guild" : ""}?</span>
          <Btn type="button" tone="crimson" disabled={busy} onClick={() => void remove()}>
            Yes, delete
          </Btn>
          <Btn type="button" disabled={busy} onClick={() => setConfirm(false)}>
            Keep it
          </Btn>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Btn type="submit" form={FORM_ID} tone="crimson" disabled={busy} hint="⏎">
            {busy ? "Saving…" : "Save"}
          </Btn>
          <Btn type="button" onClick={onClose} disabled={busy} hint="Esc">
            Cancel
          </Btn>
          {d.id && canDelete && (
            <Btn type="button" disabled={busy} onClick={() => setConfirm(true)}>
              Delete
            </Btn>
          )}
        </div>
      )}
    </>
  );
  return (
    <Sheet label={d.id ? "Edit event" : "New event"} title={d.id ? "Edit event" : "New event"} icon={KINDS.find((k) => k.kind === d.kind)!.icon} onClose={onClose} closeLabel="Close the form" footer={footer}>
      <form
        id={FORM_ID}
        aria-label={d.id ? "Edit event" : "New event"}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        onKeyDown={(e) => {
          // Enter saves from any field; in the notes it takes Ctrl or Cmd (Enter alone is a new line).
          const t = e.target as HTMLElement;
          if (e.key !== "Enter" || t.tagName === "BUTTON") return;
          if (t.tagName === "TEXTAREA" && !(e.ctrlKey || e.metaKey)) return;
          e.preventDefault();
          void submit();
        }}
      >
        <div className="mb-2 flex gap-1" role="radiogroup" aria-label="Kind">
          {KINDS.map((k) => (
            <button
              key={k.kind}
              type="button"
              role="radio"
              aria-checked={d.kind === k.kind}
              onClick={() => up({ kind: k.kind })}
              className={`btn ${d.kind === k.kind ? "btn-crimson" : "btn-wood"} flex h-9 flex-1 items-center justify-center !px-1 text-[13px]`}
            >
              <span className="ink-text-sm flex items-center gap-1">
                <Icon name={k.icon} size={12} />
                {k.label}
              </span>
            </button>
          ))}
        </div>
        <Field label="Title" error={err("title")} htmlFor={id("title")}>
          <input ref={title} id={id("title")} className={fieldClass} value={d.title} maxLength={120} onChange={(e) => up({ title: e.target.value })} placeholder={d.kind === "deadline" ? "e.g. Release notes due" : d.kind === "reminder" ? "e.g. Water the mandrakes" : "e.g. Lich post-mortem"} autoComplete="off" />
        </Field>
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <Field label="Date" error={err("date")} htmlFor={id("date")}>
              <input id={id("date")} type="date" className={fieldClass} style={light} value={d.date} min="2020-01-01" max="2099-12-31" onChange={(e) => up({ date: e.target.value })} />
            </Field>
          </div>
          <label className="mb-2 flex h-[36px] cursor-pointer items-center gap-1.5 text-[14px] font-semibold">
            <input type="checkbox" checked={d.allDay} onChange={(e) => up({ allDay: e.target.checked })} className="h-4 w-4 accent-crimson-500" style={light} />
            All day
          </label>
        </div>
        {timed && (
          <div className="flex gap-2">
            <div className="flex-1">
              <Field label={d.kind === "event" ? "Starts" : "At"} error={err("start")} htmlFor={id("start")}>
                <input id={id("start")} type="time" className={fieldClass} style={light} value={d.start} onChange={(e) => up({ start: e.target.value })} />
              </Field>
            </div>
            {d.kind === "event" && (
              <div className="flex-1">
                <Field label="Ends" error={err("end")} htmlFor={id("end")}>
                  <input id={id("end")} type="time" className={fieldClass} style={light} value={d.end} onChange={(e) => up({ end: e.target.value })} />
                </Field>
              </div>
            )}
          </div>
        )}
        {timed && <div className="-mt-1 mb-2 text-[11px] text-parch-700">Times in {ZONE}. An end before the start means the next day.</div>}
        <Field label="For" error={err("scope")} htmlFor={id("scope")}>
          <select id={id("scope")} className={fieldClass} style={light} value={d.scope} onChange={(e) => up({ scope: e.target.value })} disabled={guest || guilds.length === 0}>
            <option value="me">Just me</option>
            {guilds.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} Guild
              </option>
            ))}
          </select>
          {guest && <div className="mt-0.5 text-[11px] text-parch-700">Guests keep events in this browser, for themselves only.</div>}
        </Field>
        <Field label="Link" error={err("link")} htmlFor={id("link")}>
          <input id={id("link")} type="url" inputMode="url" className={fieldClass} value={d.link} maxLength={500} onChange={(e) => up({ link: e.target.value })} placeholder="https://github.com/…" autoComplete="off" />
        </Field>
        <Field label="Notes" error={err("notes")} htmlFor={id("notes")}>
          <textarea id={id("notes")} className={`${fieldClass} min-h-[56px] resize-y`} value={d.notes} maxLength={1000} onChange={(e) => up({ notes: e.target.value })} rows={2} />
        </Field>
        <Field label="Reminder" error={err("remind")} htmlFor={id("remind")}>
          <select id={id("remind")} className={fieldClass} style={light} value={d.remind} onChange={(e) => up({ remind: e.target.value })}>
            {REMIND_CHOICES.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
          {d.kind === "deadline" && <div className="mt-0.5 text-[11px] text-parch-700">Deadlines also warn you 5 minutes before.</div>}
        </Field>
      </form>
    </Sheet>
  );
}
