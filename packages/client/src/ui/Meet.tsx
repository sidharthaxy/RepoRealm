import { CLASS_LABEL, CONFIG, type Directory, type MeetSpots, type SpotRef } from "@reporealm/shared";
import { useState } from "react";
import { lookFor } from "../forge/characters.ts";
import { game } from "../game/Game.ts";
import { portraitUrl } from "./art.ts";
import { meetAction, spotKey, togglePerson } from "./meetModel.ts";
import { close, Modal, useRequest } from "./Panels.tsx";
import { Btn, Label, Panel } from "./Pixel.tsx";

/** Gather people at one Spot (Requirement 41): pick where, pick who, send. Loaded when first opened. */
export function Meet() {
  const [spot, setSpot] = useState<SpotRef | null>(null);
  const [repo, setRepo] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [find, setFind] = useState("");
  const [spots] = useRequest<MeetSpots>(() => game.request({ kind: "spots", ...(repo ? { repo } : {}) }), [repo]);
  const [dir] = useRequest<Directory>(() => game.request({ kind: "directory" }), []);
  const action = meetAction(spot, picked);
  const full = picked.length >= CONFIG.meetMaxPeople;
  const people = (dir?.people ?? []).filter((p) => p.name.toLowerCase().includes(find.trim().toLowerCase()));
  const option = (s: SpotRef, label: string, hint: string) => (
    <label key={spotKey(s)} className="mb-1 flex cursor-pointer items-center gap-2 bg-parch-50 px-2 py-1.5">
      <input type="radio" name="spot" checked={!!spot && spotKey(spot) === spotKey(s)} onChange={() => setSpot(s)} className="h-4 w-4 accent-crimson-500" />
      <span className="min-w-0 flex-1 text-[15px] font-semibold">{label}</span>
      <span className="text-[12px] text-parch-700">{hint}</span>
    </label>
  );
  return (
    <Modal width="min(820px, 94vw)">
      <Panel title="Call a Meet" onClose={close} icon="meet">
        <div className="grid gap-4 sm:grid-cols-2">
          <fieldset className="m-0 min-w-0 border-0 p-0">
            <legend className="p-0">
              <Label>Where</Label>
            </legend>
            <div className="mt-1 max-h-[46vh] overflow-auto pr-1 scrollbar-pixel">
              {!spots && <p className="text-[14px]">Looking for free seats…</p>}
              {spots?.tables.map((t) => option({ kind: "table", zoneId: t.zoneId }, t.label, `${t.topic} · ${t.free} free`))}
              {spots?.warRooms.map((w) => option({ kind: "warroom", id: w.id }, `${w.name} War Room`, "War Room"))}
              {!!spots?.crypts.length && (
                <>
                  <select
                    value={repo}
                    onChange={(e) => {
                      setRepo(e.target.value);
                      if (spot?.kind === "room") setSpot(null);
                    }}
                    className="mb-1 mt-2 w-full border-[3px] border-ink bg-parch-50 px-2 py-1 font-ui text-[15px] text-ink"
                    aria-label="Crypt to meet in"
                  >
                    <option value="">A Room of a Crypt…</option>
                    {spots.crypts.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  {repo && spots.rooms?.map((r) => option({ kind: "room", repo, room: r.id }, r.label, "Room"))}
                </>
              )}
            </div>
          </fieldset>
          <fieldset className="m-0 min-w-0 border-0 p-0">
            <legend className="p-0">
              <Label>
                Who · {picked.length} of {CONFIG.meetMaxPeople}
              </Label>
            </legend>
            <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find someone…" aria-label="Find someone" className="mb-1 mt-1 w-full border-[3px] border-ink bg-parch-50 px-2 py-1 font-ui text-[15px] text-ink outline-none placeholder:text-parch-500 focus:border-gold-500" />
            <div className="max-h-[40vh] overflow-auto pr-1 scrollbar-pixel">
              {!dir && <p className="text-[14px]">Looking around…</p>}
              {dir && people.length === 0 && <p className="text-[14px]">Nobody else is here right now.</p>}
              {people.map((p) => {
                const on = picked.includes(p.id);
                return (
                  <label key={p.id} className={`mb-1 flex items-center gap-2 bg-parch-50 px-2 py-1 ${full && !on ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}>
                    <input type="checkbox" checked={on} disabled={full && !on} onChange={() => setPicked(togglePerson(picked, p.id))} className="h-5 w-5 accent-crimson-500" />
                    <img src={portraitUrl(p.id, lookFor(p.appearance))} alt="" className="pixel h-8 w-8 border-2 border-ink" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold leading-tight">{p.name}</span>
                      <span className="block text-[12px] text-parch-700">
                        {CLASS_LABEL[p.cls]} · {p.place}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p className="m-0 min-w-[200px] flex-1 text-[12px] text-parch-700">Everyone gets one card and decides for themselves. You go there now. A Meet never lets anyone in where GitHub doesn't.</p>
          <Btn
            tone="crimson"
            disabled={!action}
            onClick={() => {
              if (!action) return;
              close();
              game.act(action);
            }}
          >
            Call the Meet
          </Btn>
        </div>
      </Panel>
    </Modal>
  );
}
