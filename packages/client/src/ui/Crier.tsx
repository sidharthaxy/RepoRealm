import type { GuildDigest, Notice } from "@reporealm/shared";
import { game } from "../game/Game.ts";
import { crierLines } from "./crierModel.ts";
import { close, Modal, useRequest } from "./Panels.tsx";
import { Icon, Label, Panel } from "./Pixel.tsx";

/** The Town Crier (Requirement 46): the last day in each Guild's Crypts, in counts, and the notice board. */
export function Crier() {
  const [guilds, loading] = useRequest<GuildDigest[]>(() => game.request({ kind: "crier" }), []);
  const [notices] = useRequest<Notice[]>(() => game.request({ kind: "notices" }), []);
  return (
    <Modal width="min(640px, 94vw)">
      <Panel title="Hear ye! The last 24 hours" onClose={close} icon="scroll">
        <div className="max-h-[62vh] overflow-auto pr-1 scrollbar-pixel">
          {loading && <p className="text-[15px]">She clears her throat…</p>}
          {!loading && !guilds?.length && <p className="text-[15px]">No Guild whose Crypts you can read. Join a team on GitHub and come back.</p>}
          {guilds?.map((g) => {
            const lines = crierLines(g.digest);
            return (
              <section key={g.guildId} className="mb-2 border-[3px] border-ink bg-parch-100 px-3 py-2" style={{ borderLeftColor: g.color }}>
                <h3 className="m-0 mb-1 text-[16px] font-bold">
                  {g.guildName}
                  {g.mine && <span className="ml-2 font-pixel text-[10px] text-parch-700">YOUR GUILD</span>}
                </h3>
                {lines.length === 0 && <p className="m-0 text-[14px]">All quiet. The candles burn straight.</p>}
                <ul className="m-0 list-none p-0">
                  {lines.map((l) => (
                    <li key={l.text} className="flex items-center gap-2 py-0.5 text-[15px]">
                      <Icon name={l.icon} size={18} />
                      <span>{l.text}</span>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          {!!notices?.length && (
            <>
              <Label>On the notice board</Label>
              <ul className="m-0 mt-1 list-none p-0">
                {notices.slice(0, 8).map((n) => (
                  <li key={n.id} className="border-b border-parch-300 py-1">
                    <span className="block font-pixel text-[10px] text-parch-700">{n.guildName.toUpperCase()}</span>
                    <span className="block whitespace-pre-wrap break-words text-[14px]">{n.text}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <p className="mb-0 mt-2 text-[12px] text-parch-700">Counts per Guild, for repositories you can read. No names, no activity.</p>
      </Panel>
    </Modal>
  );
}
