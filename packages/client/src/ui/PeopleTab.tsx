import { CLASS_LABEL, type Directory } from "@reporealm/shared";
import { useEffect, useState } from "react";
import { lookFor } from "../forge/characters.ts";
import { game } from "../game/Game.ts";
import { useUi } from "../store/ui.ts";
import { portraitUrl } from "./art.ts";
import { close, useRequest } from "./Panels.tsx";
import { Btn, Icon, Label } from "./Pixel.tsx";

/** A Guildmaster's proposal of a manual Alliance (Requirement 31.1): a name and an optional issue label. */
function ProposeAllianceForm({ guildName, onSend, onCancel }: { guildName: string; onSend: (name: string, label: string) => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const ok = name.trim().length > 0;
  const field = "w-full border-[3px] border-ink bg-parch-50 px-2 py-1.5 font-ui text-[15px] text-ink outline-none placeholder:text-parch-500 focus:border-gold-500";
  return (
    <form
      className="-mt-1 mb-2 bg-parch-100 px-2 py-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onSend(name.trim(), label.trim());
      }}
    >
      <div className="mb-1 text-[13px] text-parch-700">A shared War Room with the {guildName} Guild. Their Guildmasters have 7 days to accept. It never grants access to anyone's Crypts.</div>
      <div className="flex flex-wrap gap-2">
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Alliance name" aria-label="Alliance name" className={`${field} min-w-[180px] flex-[2]`} />
        <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={50} placeholder="Issue label (optional)" aria-label="Issue label for the War Room's Bounty Board" className={`${field} min-w-[150px] flex-1`} />
        <Btn tone="crimson" disabled={!ok}>
          Send proposal
        </Btn>
        <Btn type="button" onClick={onCancel}>
          Cancel
        </Btn>
      </div>
    </form>
  );
}

/** The Guilds & People tab (Requirement 37.8): search, people, Foyers, knocks, and Alliances. */
export function PeopleTab() {
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  // Search once typing pauses, not on every key.
  useEffect(() => {
    const t = window.setTimeout(() => setQ(text.trim()), 150);
    return () => window.clearTimeout(t);
  }, [text]);
  const [dir, , reload] = useRequest<Directory>(() => game.request({ kind: "directory", q }), [q]);
  const [proposeTo, setProposeTo] = useState<string | null>(null);
  const [dissolving, setDissolving] = useState<string | null>(null);
  const travel = (to: { kind: "hall" | "warroom"; id: string }, visitor?: boolean) => {
    close();
    game.act({ type: "travel", to, visitor });
  };
  const later = () => window.setTimeout(reload, 400);
  return (
    <>
      <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Search Guilds and people…" className="mb-3 w-full border-[3px] border-ink bg-parch-50 px-3 py-2 font-ui text-[16px] text-ink outline-none placeholder:text-parch-500 focus:border-gold-500" aria-label="Search Guilds and people" />
      <div className="max-h-[56vh] overflow-auto pr-1 scrollbar-pixel">
        {!dir && <div className="px-2 py-3 text-[14px]">Consulting the Waystone…</div>}
        {!!dir?.warRooms?.length && <Label>Your War Rooms</Label>}
        {dir?.warRooms?.map((w) => (
          <div key={w.id} className="mb-2 flex items-center gap-3 bg-parch-50 px-2 py-2">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center border-[3px] border-ink bg-[#3a2416]">
              <Icon name="flag" size={24} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[17px] font-semibold">{w.name} War Room</div>
              <div className="text-[13px] text-parch-700">
                {w.guilds.map((g) => (g.name ? `${g.name} Guild` : "a hidden Guild")).join(" + ")} · {w.online} here · {w.label ? `board: issues labelled "${w.label}"` : "board: both Guilds' open labels"}
              </div>
            </div>
            {w.canDissolve &&
              (dissolving === w.id ? (
                <Btn onClick={() => (game.act({ type: "alliance:dissolve", allianceId: w.id }), setDissolving(null), later())}>Really dissolve?</Btn>
              ) : (
                <Btn onClick={() => setDissolving(w.id)} title="Close the War Room for both Guilds">
                  Dissolve
                </Btn>
              ))}
            <Btn tone="crimson" onClick={() => travel({ kind: "warroom", id: w.id })}>
              Travel
            </Btn>
          </div>
        ))}
        {!!dir?.warRooms?.length && <Label>Guilds</Label>}
        {dir?.guilds.map((g) => (
          <div key={g.id}>
          <div className="mb-2 flex items-center gap-3 bg-parch-50 px-2 py-2">
            <div className="h-10 w-10 shrink-0 border-[3px] border-ink" style={{ background: g.color }} />
            <div className="min-w-0 flex-1">
              <div className="text-[17px] font-semibold">
                {g.name} Guild {g.mine && <span className="text-parch-700">· your Hall</span>}
                {g.ally && <span className="text-ok"> · ally</span>}
              </div>
              <div className="text-[13px] text-parch-700">
                {g.online} online · {g.liches} {g.liches === 1 ? "lich" : "liches"} · {g.trophies} trophies · {g.mine ? "full access" : g.foyer === "open" ? "Foyer open" : "knock to enter"}
              </div>
            </div>
            {g.mine ? (
              <Btn tone="crimson" onClick={() => travel({ kind: "hall", id: g.id })}>
                Travel
              </Btn>
            ) : g.foyer === "open" ? (
              <Btn tone="crimson" onClick={() => travel({ kind: "hall", id: g.id }, true)}>
                Visit Foyer
              </Btn>
            ) : (
              <Btn onClick={() => travel({ kind: "hall", id: g.id }, true)}>Knock</Btn>
            )}
            {g.canPropose && (
              <Btn onClick={() => setProposeTo(proposeTo === g.id ? null : g.id)} aria-expanded={proposeTo === g.id} title="Propose a manual Alliance with a shared War Room">
                Propose Alliance
              </Btn>
            )}
          </div>
          {proposeTo === g.id && <ProposeAllianceForm guildName={g.name} onSend={(name, label) => (game.act({ type: "alliance:propose", guildId: g.id, name, ...(label ? { label } : {}) }), setProposeTo(null), later())} onCancel={() => setProposeTo(null)} />}
          </div>
        ))}
        {dir?.people.map((p) => (
          <div key={p.id} className="mb-2 flex items-center gap-3 bg-parch-50 px-2 py-1.5">
            <img src={portraitUrl(p.id, lookFor(p.appearance))} alt="" className="pixel h-10 w-10 border-[3px] border-ink" />
            <div className="min-w-0 flex-1">
              <div className="text-[16px] font-semibold">
                {p.name} {p.isPlayer && <span className="font-pixel text-[10px] text-ok">· ONLINE PLAYER</span>}
              </div>
              <div className="text-[13px] text-parch-700">
                {CLASS_LABEL[p.cls]} · {p.guildName} · {p.place}
              </div>
            </div>
            {p.canJoin && (
              <Btn tone="moss" onClick={() => (close(), game.act({ type: "join:ask", id: p.id }))} title={`Ask ${p.name} if you may come to where they are`}>
                Ask to join
              </Btn>
            )}
            <Btn onClick={() => useUi.getState().set({ panel: { kind: "card", personId: p.id } })}>Card</Btn>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[12px] text-parch-700">Hidden Guilds don't appear here. Visiting a Foyer never grants access to a Guild's Crypts.</p>
    </>
  );
}
