import { lazy, Suspense } from "react";
import { game } from "../game/Game.ts";
import { closeStream } from "../game/stream.ts";
import { useUi } from "../store/ui.ts";
import { Btn, Icon, Panel } from "./Pixel.tsx";

/** xterm.js is loaded only when someone opens a stream, so neither the title screen nor the world grows. */
const StreamTerminal = lazy(() => import("./StreamTerminal.tsx"));

/**
 * The read-only terminal panel of a Terminal_Stream (Requirement 32.3): title, LIVE or the exit
 * status, and a "truncated" notice. It floats beside the world, so watchers can keep walking;
 * leaving the streamer's Room stops watching.
 */
export function StreamWindow() {
  const s = useUi((st) => st.stream);
  if (!s) return null;
  const status = s.ended ? (s.ended.code === null ? "Stopped" : s.ended.code === 0 ? "Done · exit 0" : `Failed · exit ${s.ended.code}`) : "LIVE";
  const tone = !s.ended ? "bg-[#b8443a] text-glint" : s.ended.code === 0 ? "bg-[#52a852] text-ink" : s.ended.code === null ? "bg-parch-300 text-ink" : "bg-[#922a2a] text-glint";
  return (
    <div className="pointer-events-auto absolute bottom-[96px] right-4 w-[min(700px,64vw)]">
      <Panel
        style="dark"
        icon="scroll"
        onClose={() => closeStream((a) => game.act(a))}
        title={
          <span className="flex min-w-0 items-center gap-2">
            <span className={`shrink-0 border-2 border-ink px-1.5 font-pixel text-[11px] leading-[18px] ${tone}`} aria-label={`Stream status: ${status}`}>
              {status}
            </span>
            <span className="truncate">{s.byName}'s terminal</span>
          </span>
        }
      >
        <div className="mb-1 truncate font-mono text-[13px] text-parch-300" title={s.title}>
          $ {s.title}
        </div>
        <div className="overflow-x-auto border-2 border-ink bg-void">
          <Suspense fallback={<div className="flex h-[270px] items-center justify-center text-[14px] text-parch-300">Opening the terminal…</div>}>
            <StreamTerminal />
          </Suspense>
        </div>
        {s.truncated && (
          <div className="mt-1 border-2 border-ink bg-[#ffd870] px-2 py-0.5 text-[13px] font-semibold text-ink">Stream truncated: it passed 5 MB, so the rest of its output isn't shown.</div>
        )}
        <div className="mt-1 text-[12px] text-parch-300">Read-only. Secrets and paths outside the repository were redacted on {s.byName}'s machine; nothing is saved.</div>
      </Panel>
    </div>
  );
}

/** "<name> is streaming — Watch", when someone in this Room starts (Requirement 32.3). */
export function StreamOffer() {
  const offer = useUi((st) => st.streamOffer);
  const set = useUi((st) => st.set);
  if (!offer) return null;
  return (
    <div className="pointer-events-auto absolute right-4 top-[150px] w-[min(340px,80vw)]">
      <Panel style="parchment">
        <div className="flex items-center gap-2">
          <Icon name="scroll" size={24} />
          <div className="flex-1 text-[15px] font-semibold">{offer.byName} is streaming a terminal here.</div>
        </div>
        <div className="mt-2 flex gap-2">
          <Btn tone="moss" className="flex-1" onClick={() => (game.act({ type: "stream:watch", streamId: offer.streamId }), set({ streamOffer: null }))}>
            Watch
          </Btn>
          <Btn className="flex-1" onClick={() => set({ streamOffer: null })}>
            Not now
          </Btn>
        </div>
      </Panel>
    </div>
  );
}
