import type { DiffView } from "@reporealm/shared";
import { useEffect, useMemo } from "react";
import { game } from "../game/Game.ts";
import { useUi } from "../store/ui.ts";
import { parseUnifiedDiff, safeGitHubUrl, type DiffLine } from "./diffParse.ts";
import { Btn, Icon, Label, Panel } from "./Pixel.tsx";

/**
 * The shared Diff_View (Requirement 33): a read-only unified diff shown to everyone in the
 * opener's Room, beside the world so people can keep walking and talking. The opener closes it
 * for everyone; others can hide it for themselves. Always links to GitHub.
 */

const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';

const ROW: Record<DiffLine["kind"], { bg: string; fg: string; sign: string }> = {
  add: { bg: "bg-[#1d3a22]", fg: "text-[#a8efa8]", sign: "+" },
  del: { bg: "bg-[#3d1d22]", fg: "text-[#f5b0b0]", sign: "-" },
  ctx: { bg: "", fg: "text-parch-100", sign: " " },
  note: { bg: "", fg: "text-parch-300 italic", sign: "\\" },
};

function DiffBody({ diff }: { diff: DiffView }) {
  const files = useMemo(() => parseUnifiedDiff(diff.text), [diff.text]);
  return (
    <div className="max-h-[min(52vh,560px)] overflow-auto border-2 border-ink bg-void scrollbar-pixel" style={{ fontFamily: MONO }}>
      {files.map((f, fi) => (
        <div key={fi}>
          {f.meta
            .filter((m) => !m.startsWith("diff --git") && !m.startsWith("index "))
            .map((m, k) => (
              <div key={`m${k}`} className="whitespace-pre px-2 text-[11px] leading-[18px] text-parch-300">
                {m}
              </div>
            ))}
          {f.hunks.map((h, hi) => (
            <div key={hi}>
              <div className="sticky top-0 whitespace-pre bg-[#2a2140] px-2 text-[11px] leading-[20px] text-[#c9b6ff]">{h.header}</div>
              {h.lines.map((l, li) => {
                const r = ROW[l.kind];
                return (
                  <div key={li} className={`flex whitespace-pre text-[12px] leading-[18px] ${r.bg}`}>
                    <span className="w-10 shrink-0 select-none pr-1 text-right text-parch-700">{l.old ?? ""}</span>
                    <span className="w-10 shrink-0 select-none pr-1 text-right text-parch-700">{l.new ?? ""}</span>
                    <span className={`w-4 shrink-0 select-none text-center ${r.fg}`}>{r.sign}</span>
                    <span className={`pr-3 ${r.fg}`}>{l.text}</span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      ))}
      {files.every((f) => f.hunks.length === 0) && <div className="px-2 py-3 text-[13px] text-parch-300">No line changes to show (only the file's mode or name changed).</div>}
    </div>
  );
}

export function DiffWindow() {
  const diff = useUi((s) => s.diff);
  const hidden = useUi((s) => s.diffHidden);
  const selfId = useUi((s) => s.selfId);
  const set = useUi((s) => s.set);
  if (!diff || hidden === diff.id) return null;
  const mine = diff.openedBy === selfId;
  const url = safeGitHubUrl(diff.url);
  const where = diff.pr !== undefined ? `PR #${diff.pr}` : "latest change";
  return (
    <div className="pointer-events-auto absolute left-4 top-[96px] w-[min(680px,52vw)] min-w-[320px]">
      <Panel
        style="dark"
        icon="scroll"
        onClose={mine ? () => game.act({ type: "diff:close" }) : () => set({ diffHidden: diff.id })}
        title={
          <span className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 border-2 border-ink bg-parch-200 px-1.5 font-pixel text-[11px] leading-[18px] text-ink">{where}</span>
            <span className="truncate" title={diff.path}>
              {diff.path}
            </span>
          </span>
        }
      >
        <div className="mb-1 flex items-center gap-2 text-[13px] text-parch-300">
          <span className="flex-1 truncate">
            Opened by <b className="text-glint">{mine ? "you" : diff.openedByName}</b> · {diff.repo} · shown to everyone in this Room
          </span>
          {url && (
            <a className="btn btn-wood inline-flex h-8 items-center text-[13px]" href={url} target="_blank" rel="noreferrer noopener">
              <span className="ink-text-sm">View on GitHub ↗</span>
            </a>
          )}
        </div>
        <DiffBody diff={diff} />
        {diff.truncated && <div className="mt-1 border-2 border-ink bg-[#ffd870] px-2 py-0.5 text-[13px] font-semibold text-ink">Truncated: diffs show at most 2,000 lines and 256 KB. See the rest on GitHub.</div>}
        <div className="mt-1 flex items-center gap-2 text-[12px] text-parch-300">
          <span className="flex-1">Read-only. It closes when {mine ? "you close it or leave" : `${diff.openedByName} closes it or leaves`} the Room.</span>
          {mine ? (
            <Btn className="!h-8" onClick={() => game.act({ type: "diff:close" })}>
              Close for everyone
            </Btn>
          ) : (
            <Btn className="!h-8" onClick={() => set({ diffHidden: diff.id })}>
              Hide
            </Btn>
          )}
        </div>
      </Panel>
    </div>
  );
}

/** Show a file's latest default-branch change to the Room (Ghost, Pillar, and Gravestone cards). */
export function LatestChangeButton({ repo, path, onDone }: { repo: string; path: string; onDone?: () => void }) {
  return (
    <Btn
      onClick={() => {
        game.act({ type: "diff:open", repo, path });
        onDone?.();
      }}
      title={`Show the latest change to ${path} to everyone in this Room`}
    >
      Latest change
    </Btn>
  );
}

/** The Lich card's list of the pull request's changed files, each with "Show to Room". */
export function PrFiles({ repo, pr, onDone }: { repo: string; pr: number; onDone?: () => void }) {
  const list = useUi((s) => s.diffFiles);
  useEffect(() => {
    useUi.getState().set({ diffFiles: { repo, pr, files: null } });
    game.act({ type: "diff:files", repo, pr });
  }, [repo, pr]);
  const files = list && list.repo === repo && list.pr === pr ? list.files : null;
  return (
    <>
      <Label>Changed files{files ? ` (${files.length})` : ""}</Label>
      <ul className="mb-3 mt-1 max-h-40 list-none overflow-auto p-0 text-[13px] scrollbar-pixel">
        {files === null && <li className="py-1 text-parch-700">Reading the pull request…</li>}
        {files?.length === 0 && <li className="py-1 text-parch-700">No changed files to show.</li>}
        {files?.map((f) => (
          <li key={f.path} className="flex items-center gap-2 border-b border-parch-300 py-1">
            <span className="min-w-0 flex-1 truncate" title={f.path}>
              {f.path}
            </span>
            <span className="shrink-0 font-pixel text-[10px]">
              <span className="text-[#2f7a2f]">+{f.additions}</span> <span className="text-[#a33]">-{f.deletions}</span>
            </span>
            <button
              className="btn btn-wood h-7 shrink-0 !px-2 text-[12px]"
              onClick={() => {
                game.act({ type: "diff:open", repo, path: f.path, pr });
                onDone?.();
              }}
            >
              <span className="ink-text-sm">Show to Room</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

/** A Pillar (a big file) or a Gravestone (untouched for 90 days): the file, and its latest change. */
export function FilePanel({ repo, path, prop }: { repo: string; path: string; prop: "pillar" | "grave" }) {
  const realmId = useUi((s) => s.realmId);
  const close = () => useUi.getState().set({ panel: null });
  const link = realmId === "demo" ? `https://github.com/hollowmere-inc/${repo}/blob/main/${path}` : undefined;
  return (
    <div className="pointer-events-auto absolute inset-0 flex items-center justify-center bg-ink/35" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="w-[min(480px,92vw)]">
        <Panel title={prop === "pillar" ? "Pillar · a big file" : "Gravestone · a stale file"} onClose={close} icon={prop === "pillar" ? "scroll" : "ghost"}>
          <div className="mb-2 break-all text-[16px] font-semibold">{path}</div>
          <p className="mb-3 text-[14px]">{prop === "pillar" ? "One of the biggest files in this Room." : "Nobody has changed this file in 90 days or more."}</p>
          <div className="flex flex-wrap gap-2">
            <LatestChangeButton repo={repo} path={path} onDone={close} />
            {link && (
              <a className="btn btn-wood inline-flex h-10 items-center text-[15px]" href={link} target="_blank" rel="noreferrer noopener">
                <span className="ink-text-sm">GitHub ↗</span>
              </a>
            )}
          </div>
          <p className="mt-3 flex items-center gap-1 text-[12px] text-parch-700">
            <Icon name="scroll" size={14} /> "Latest change" shows the diff to everyone in this Room.
          </p>
        </Panel>
      </div>
    </div>
  );
}
