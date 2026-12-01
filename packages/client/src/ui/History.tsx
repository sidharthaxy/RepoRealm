import { useEffect, useRef } from "react";
import { game } from "../game/Game.ts";
import { memoryTitle, snapshotNote } from "../game/replay.ts";
import { useUi } from "../store/ui.ts";
import { Btn, Panel } from "./Pixel.tsx";

/**
 * The History_Slider (Requirement 34): a Crypt's recent default-branch commits, newest first.
 * Picking one shows the Crypt as it was, to this Player only, in the sepia "memory" style;
 * Close (or Esc, or H) returns to the live Crypt.
 */

const short = (date: number) => new Date(date).toLocaleDateString(undefined, { day: "numeric", month: "short" });

/** Older (+1) or newer (-1) than the commit picked now. */
export function stepHistory(delta: number): void {
  const h = useUi.getState().history;
  if (!h?.commits?.length) return;
  const k = Math.max(0, h.commits.findIndex((c) => c.sha === h.sha));
  const next = h.commits[Math.max(0, Math.min(h.commits.length - 1, k + delta))]!;
  game.pickCommit(next.sha);
}

export function HistoryPanel() {
  const h = useUi((s) => s.history);
  const list = useRef<HTMLOListElement>(null);
  const commits = h?.commits ?? null;
  const k = commits ? Math.max(0, commits.findIndex((c) => c.sha === h?.sha)) : 0;
  useEffect(() => {
    list.current?.querySelector<HTMLElement>("[aria-current='true']")?.scrollIntoView({ block: "nearest" });
  }, [k, commits]);
  if (!h) return null;
  const n = commits?.length ?? 0;
  const v = h.view;
  const pending = !!h.sha && v?.sha !== h.sha;
  return (
    <div className="pointer-events-auto absolute bottom-24 left-1/2 flex w-[min(640px,62vw)] -translate-x-1/2 flex-col items-center gap-2">
      <div role="status" aria-live="polite" className="frame frame-parchment w-full px-3 py-1 text-center" style={{ borderWidth: "calc(5 * var(--px))", filter: "sepia(0.6)" }}>
        <div className="truncate text-[17px] font-bold text-ink">{v ? memoryTitle(v) : "Opening the Crypt's memory…"}</div>
        {v && <div className="text-[13px] text-parch-700">{snapshotNote(v)}</div>}
        {pending && <div className="font-pixel text-[10px] uppercase text-parch-700">Remembering…</div>}
      </div>
      <Panel style="dark" title="History" icon="scroll" onClose={() => game.closeHistory()} className="w-full">
        {commits === null ? (
          <div className="ink-text-sm py-2 text-[15px] text-parch-100">Reading the default branch's commits…</div>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <Btn onClick={() => stepHistory(1)} disabled={k >= n - 1} hint="," aria-label="Older commit" title="Older commit (, or [)">
                ‹
              </Btn>
              <input
                type="range"
                min={0}
                max={Math.max(0, n - 1)}
                value={n - 1 - k}
                onChange={(e) => {
                  const c = commits[n - 1 - Number(e.target.value)];
                  if (c) game.pickCommit(c.sha);
                }}
                className="h-6 flex-1 cursor-pointer accent-[#e8c547]"
                aria-label="Commit: older to the left, newer to the right"
                aria-valuetext={commits[k] ? `${commits[k]!.sha.slice(0, 7)} ${commits[k]!.message}` : undefined}
              />
              <Btn onClick={() => stepHistory(-1)} disabled={k <= 0} hint="." aria-label="Newer commit" title="Newer commit (. or ])">
                ›
              </Btn>
            </div>
            <ol ref={list} className="mt-2 max-h-[150px] list-none overflow-y-auto p-0" aria-label="Commits, newest first">
              {commits.map((c, i) => (
                <li key={c.sha}>
                  <button
                    onClick={() => game.pickCommit(c.sha)}
                    aria-current={i === k ? "true" : undefined}
                    className={`flex w-full cursor-pointer items-baseline gap-2 border-0 px-2 py-0.5 text-left text-[14px] focus-visible:outline-2 focus-visible:outline-gold-500 ${i === k ? "bg-parch-300/25 text-glint" : "bg-transparent text-parch-100 hover:bg-parch-300/10"}`}
                  >
                    <span className="font-pixel text-[10px] text-ghost">{c.sha.slice(0, 7)}</span>
                    <span className="font-pixel text-[10px] text-parch-300">{short(c.date)}</span>
                    <span className="truncate">{c.message}</span>
                    {i === 0 && <span className="ml-auto font-pixel text-[9px] text-parch-300">HEAD</span>}
                  </button>
                </li>
              ))}
            </ol>
            <div className="ink-text-sm mt-1 font-pixel text-[9px] uppercase text-parch-300">Only you see this memory · WASD looks around · H or Esc returns to the live Crypt</div>
          </>
        )}
      </Panel>
    </div>
  );
}
