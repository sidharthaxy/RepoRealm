import type { CreatureRef } from "@reporealm/shared";
import { close, Modal } from "./Panels.tsx";
import { Panel } from "./Pixel.tsx";

const WORDS = {
  horseman: { title: "Headless Horseman", text: "These pull requests have waited too long for a review. A review sends their rider away." },
  mummy: { title: "Mummy", text: "A dependency update is waiting. Merge it or close it and the Mummy goes back to sleep." },
};

/** The pull requests a creature stands for (Requirement 43.5). RepoRealm only links to GitHub. */
export function Creature({ creature, pulls }: { creature: "horseman" | "mummy"; pulls: CreatureRef[] }) {
  const w = WORDS[creature];
  return (
    <Modal width="min(520px, 94vw)">
      <Panel title={w.title} onClose={close} icon="creature">
        <p className="mb-2 mt-0 text-[14px]">{w.text}</p>
        <ul className="m-0 max-h-[46vh] list-none overflow-auto p-0 scrollbar-pixel">
          {pulls.map((p) => (
            <li key={`${p.repo}#${p.pr}`} className="mb-1 flex items-center gap-2 bg-parch-50 px-2 py-1.5">
              <span className="min-w-0 flex-1">
                <span className="block break-words text-[15px] font-semibold leading-tight">{p.title}</span>
                <span className="block text-[12px] text-parch-700">
                  {p.repo} · PR #{p.pr}
                </span>
              </span>
              {p.url && (
                <a className="btn btn-wood inline-flex h-9 items-center text-[14px]" href={p.url} target="_blank" rel="noreferrer">
                  <span className="ink-text-sm">Open PR ↗</span>
                </a>
              )}
            </li>
          ))}
        </ul>
      </Panel>
    </Modal>
  );
}
