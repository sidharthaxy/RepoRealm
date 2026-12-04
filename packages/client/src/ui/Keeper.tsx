import { CLASS_LABEL, type KeeperView } from "@reporealm/shared";
import { useState } from "react";
import { lookFor } from "../forge/characters.ts";
import { game } from "../game/Game.ts";
import { useUi } from "../store/ui.ts";
import { portraitUrl } from "./art.ts";
import { keeperWords } from "./keeperModel.ts";
import { close, Modal, useRequest } from "./Panels.tsx";
import { Btn, Icon, Label, Panel } from "./Pixel.tsx";

/** A Crypt's Keeper (Requirement 50): who looks after it, how to ask them, and, for Guildmasters and Realm admins, who it is. */
export function Keeper({ place }: { place: string }) {
  const tick = useUi((s) => s.keeperTick);
  const [v, loading] = useRequest<KeeperView>(() => game.request({ kind: "keeper", place }), [place, tick]);
  return (
    <Modal width="min(460px, 94vw)">
      <Panel title="Keeper of the Crypt" onClose={close} icon="door">
        {v ? <Body v={v} /> : <p className="text-[15px]">{loading ? "Reading the plaque…" : "There's nothing to read here."}</p>}
      </Panel>
    </Modal>
  );
}

function Body({ v }: { v: KeeperView }) {
  const w = keeperWords(v);
  const [changing, setChanging] = useState(false);
  return (
    <>
      <div className="flex items-center gap-1.5 text-[15px] font-bold">
        <Icon name={v.locked ? "lock" : "door"} size={18} />
        <span className="min-w-0 break-words">{v.label}</span>
      </div>
      {v.keeper && (
        <div className="mt-2 flex items-center gap-3 bg-parch-50 px-2 py-2">
          <img src={portraitUrl(v.keeper.id, lookFor(v.keeper.appearance))} alt="" className="pixel h-14 w-14 shrink-0 border-[3px] border-ink" />
          <div className="min-w-0">
            <div className="break-words text-[18px] font-semibold leading-tight">{v.keeper.name}</div>
            <div className="text-[13px] text-parch-700">{CLASS_LABEL[v.keeper.cls]} · Keeper</div>
          </div>
        </div>
      )}
      <p className="my-2 text-[14px]">{w.note}</p>
      <div className="flex flex-wrap gap-2">
        {v.keeper && !v.mine && (
          <Btn
            tone="moss"
            disabled={!v.canAsk}
            onClick={() => {
              close();
              game.act({ type: "keeper:ask", place: v.place });
            }}
          >
            {w.ask}
          </Btn>
        )}
        {v.canSet && !changing && (
          <Btn
            onClick={() => {
              useUi.getState().set({ keeperList: null });
              game.act({ type: "keeper:list", repo: v.place });
              setChanging(true);
            }}
          >
            Change the Keeper
          </Btn>
        )}
      </div>
      {changing && <Change v={v} onDone={() => setChanging(false)} />}
    </>
  );
}

function Change({ v, onDone }: { v: KeeperView; onDone: () => void }) {
  const list = useUi((s) => (s.keeperList?.repo === v.place ? s.keeperList.people : null));
  const [pick, setPick] = useState(v.keeper?.id ?? "");
  const set = (playerId: string | null) => {
    game.act({ type: "keeper:set", repo: v.place, playerId });
    onDone();
  };
  return (
    <div className="mt-3 border-t-[3px] border-ink/30 pt-2">
      <Label>New Keeper</Label>
      <select value={pick} disabled={!list} onChange={(e) => setPick(e.target.value)} aria-label="New Keeper" className="mb-2 mt-1 w-full border-[3px] border-ink bg-parch-50 px-2 py-1 font-ui text-[15px] text-ink">
        <option value="">{list ? "Choose someone…" : "Looking for people…"}</option>
        {list?.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <div className="flex flex-wrap gap-2">
        <Btn tone="moss" disabled={!pick || pick === v.keeper?.id} onClick={() => set(pick)}>
          Make Keeper
        </Btn>
        <Btn onClick={() => set(null)}>Use the default</Btn>
        <Btn onClick={onDone}>Cancel</Btn>
      </div>
      <p className="mb-0 mt-2 text-[12px] text-parch-700">Only people who can read the repository on GitHub. The default comes from CODEOWNERS or the team. A Keeper gets no extra access.</p>
    </div>
  );
}
