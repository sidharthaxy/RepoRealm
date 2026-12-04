import { BESTIARY } from "./bestiary.ts";

const pictures = new Map<string, string>();

/** A tab of the Realm_Map (Requirement 45.4). The pictures are the Sprite Forge's own, drawn once. */
export function Bestiary() {
  return (
    <ul className="m-0 grid max-h-[60vh] list-none gap-2 overflow-auto p-0 scrollbar-pixel sm:grid-cols-2">
      {BESTIARY.map((b) => {
        let url = pictures.get(b.id);
        if (!url) pictures.set(b.id, (url = b.draw().toDataURL()));
        return (
          <li key={b.id} className="flex items-center gap-3 border-[3px] border-ink bg-parch-100 px-2 py-2">
            <span className="flex h-[76px] w-[76px] shrink-0 items-center justify-center border-[3px] border-ink bg-wood-900">
              <img src={url} alt="" className="pixel max-h-[70px] max-w-[70px]" style={{ minHeight: 40 }} />
            </span>
            <span className="min-w-0">
              <span className="block text-[16px] font-bold leading-tight">{b.name}</span>
              <span className="block text-[13px] leading-snug">{b.means}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
