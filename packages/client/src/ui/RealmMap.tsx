import { mapLayout, type MapCell, type MapPlace, type MapView } from "@reporealm/shared";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { lookFor } from "../forge/characters.ts";
import type { IconName } from "../forge/ui.ts";
import { game } from "../game/Game.ts";
import { useUi } from "../store/ui.ts";
import { Bestiary } from "./Bestiary.tsx";
import { portraitUrl } from "./art.ts";
import { chipsOf, chooseAction, healthOf, isHere, nextCell, placeLabel } from "./mapModel.ts";
import { close, Modal } from "./Panels.tsx";
import { PeopleTab } from "./PeopleTab.tsx";
import { Btn, Icon, Panel } from "./Pixel.tsx";
import { RoomMap } from "./RoomMap.tsx";

const CompanyTab = lazy(() => import("./CompanyTab.tsx").then((m) => ({ default: m.CompanyTab })));

/**
 * The Realm_Map (Requirement 37): every place the Player can reach, laid out like their Guild
 * Hall, with live counts. Drawn with HTML and CSS (architecture rule 11) and loaded in its own
 * chunk. The host decides access; a click only sends the existing `travel` action.
 */

/** How often the open map asks for fresh counts. Nothing is asked while it is closed. */
const REFRESH_MS = 2000;

function useMapView(): MapView | null {
  const [view, setView] = useState<MapView | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => void game.request({ kind: "map" }).then((v) => live && v && setView(v));
    load();
    const t = window.setInterval(load, REFRESH_MS);
    return () => {
      live = false;
      window.clearInterval(t);
    };
  }, []);
  return view;
}

const GROUP_ICON: Record<MapPlace["group"], IconName> = { tavern: "pumpkin", hall: "star", crypt: "door", forest: "moon", warroom: "flag", guild: "waystone" };

const HEALTH_EDGE = { clean: "var(--color-ok)", haunted: "var(--color-familiar)", none: "var(--color-wood-400)" } as const;

function PlaceCard({ cell, view, first }: { cell: MapCell; view: MapView; first: boolean }) {
  const p = cell.place;
  const here = isHere(p, view.current);
  const selfId = useUi((s) => s.selfId);
  const look = useUi((s) => s.selfAppearance);
  const health = healthOf(p);
  const locked = !p.enter.ok;
  const choose = () => {
    const a = chooseAction(p, view.current);
    if (!a && !here) return;
    close();
    if (a) game.act(a);
  };
  const openKeeper = () => useUi.getState().set({ panel: { kind: "keeper", place: p.ref.id } });
  // A locked Crypt still says whom to ask (Requirement 50.5).
  const ask = locked && !!p.keeper;
  return (
    <div className="flex min-w-0 flex-col" style={{ gridColumn: cell.col + 1, gridRow: cell.row + 1 }}>
      <button
        type="button"
        data-place={cell.key}
        onClick={ask ? openKeeper : choose}
        autoFocus={first}
        aria-disabled={locked && !ask && !(!p.enter.ok && p.enter.knock)}
        aria-current={here ? "location" : undefined}
        aria-label={placeLabel(p, view.current)}
        title={here ? "You are here" : p.enter.ok ? `Travel to ${p.label}` : p.enter.reason}
        className={`relative flex min-h-[92px] w-full flex-1 flex-col items-start gap-1 border-[3px] border-ink px-2 py-1.5 text-left font-ui text-ink focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-gold-300 ${locked ? "cursor-not-allowed bg-parch-500/70 text-ink/80 grayscale" : "cursor-pointer bg-parch-100 hover:bg-parch-50"} ${ask || (!p.enter.ok && p.enter.knock) ? "!cursor-pointer" : ""} ${here ? "shadow-[0_0_0_3px_var(--color-gold-300)]" : ""}`}
        style={{ borderTopColor: p.color ?? undefined, borderBottomColor: HEALTH_EDGE[health] }}
      >
        <span className="flex w-full items-center gap-1.5">
          <Icon name={locked ? "lock" : GROUP_ICON[p.group]} size={18} />
          <span className="min-w-0 flex-1 break-words text-[15px] font-bold leading-tight">{p.label}</span>
        </span>
        {here && (
          <span className="flex items-center gap-1 font-pixel text-[10px] text-crimson-500">
            <img src={portraitUrl(selfId || "hero", lookFor(look))} alt="" className="pixel h-5 w-5 border-2 border-ink" />
            YOU ARE HERE
          </span>
        )}
        {!p.enter.ok && <span className="text-[12px] leading-tight">{p.enter.reason}</span>}
        <span className="mt-auto flex flex-wrap gap-x-2 gap-y-0.5">
          {chipsOf(p.counts).map((c) => (
            <span key={c.label} className="flex items-center gap-0.5 font-pixel text-[11px]" title={c.label}>
              <Icon name={c.icon} size={14} />
              {c.n}
            </span>
          ))}
          {health === "clean" && <span className="font-pixel text-[10px] text-ok">CLEAN</span>}
        </span>
      </button>
      {p.keeper && (
        <button type="button" onClick={openKeeper} aria-label={`${ask ? "Ask the Keeper for GitHub access" : "Ask the Keeper"} of ${p.label}: ${p.keeper.name}`} className="flex w-full cursor-pointer items-center gap-1.5 border-[3px] border-t-0 border-ink bg-parch-200 px-1.5 py-1 text-left font-ui text-[12px] leading-tight text-ink hover:bg-parch-100 focus-visible:outline-3 focus-visible:outline-gold-300">
          <img src={portraitUrl(p.keeper.id, lookFor(p.keeper.appearance))} alt="" className="pixel h-5 w-5 shrink-0 border-2 border-ink" />
          <span className="min-w-0 flex-1 truncate">Keeper: {p.keeper.name}</span>
        </button>
      )}
    </div>
  );
}

function RealmTab() {
  const view = useMapView();
  // Inside a Crypt the map opens on its Rooms (Requirement 38.1).
  const [whole, setWhole] = useState(false);
  if (view?.rooms && !whole) return <RoomMap rooms={view.rooms} onWhole={() => setWhole(true)} />;
  return view ? (
    <RealmPlaces view={view} onRooms={view.rooms ? () => setWhole(false) : undefined} />
  ) : (
    <p className="px-2 py-6 text-center text-[15px]">Unrolling the map…</p>
  );
}

function RealmPlaces({ view, onRooms }: { view: MapView; onRooms?: () => void }) {
  const grid = useMemo(() => mapLayout(view), [view]);
  const floor = useRef<HTMLDivElement>(null);
  const start = grid.cells.find((c) => isHere(c.place, view.current)) ?? grid.cells[0];
  const arrows = (e: React.KeyboardEvent) => {
    if (!e.key.startsWith("Arrow")) return;
    e.preventDefault();
    const from = (document.activeElement as HTMLElement | null)?.dataset.place ?? null;
    const to = nextCell(grid.cells, from, e.key);
    if (to) floor.current?.querySelector<HTMLElement>(`[data-place="${CSS.escape(to.key)}"]`)?.focus();
  };
  return (
    <>
      {onRooms && (
        <div className="mb-2 flex justify-end">
          <Btn onClick={onRooms}>This Crypt's Rooms</Btn>
        </div>
      )}
      <div className="max-h-[60vh] overflow-auto border-[3px] border-ink bg-wood-800 p-3 scrollbar-pixel" onKeyDown={arrows}>
        <div ref={floor} className="relative grid gap-3" style={{ gridTemplateColumns: `repeat(${grid.cols}, minmax(136px, 1fr))`, gridTemplateRows: `repeat(${grid.rows}, auto)` }}>
          {/* The Hall's back wall behind the Crypts and its left wall behind the doors. */}
          <div aria-hidden className="pointer-events-none -m-1.5 bg-wood-600 shadow-[inset_0_-4px_0_var(--color-wood-900)]" style={{ gridRow: 1, gridColumn: "1 / -1" }} />
          <div aria-hidden className="pointer-events-none -m-1.5 bg-wood-600 shadow-[inset_-4px_0_0_var(--color-wood-900)]" style={{ gridColumn: 1, gridRow: "2 / -1" }} />
          {grid.cells.map((c) => (
            <PlaceCard key={c.key} cell={c} view={view} first={c === start} />
          ))}
        </div>
      </div>
      <p className="mt-2 text-[12px] text-parch-700">Click a place to travel. Crypts stand in the same order as the Portals on your Hall's back wall. GitHub decides which ones open.</p>
    </>
  );
}

const TABS = [
  { id: "realm", label: "Realm" },
  { id: "people", label: "Guilds & People" },
  { id: "company", label: "Company" },
  { id: "bestiary", label: "Bestiary" },
] as const;
export type MapTab = (typeof TABS)[number]["id"];

function Tabs({ tab }: { tab: MapTab }) {
  const go = (id: MapTab) => useUi.getState().set({ panel: { kind: "map", tab: id } });
  return (
    <div role="tablist" aria-label="Realm Map" className="mb-2 flex flex-wrap gap-2">
      {TABS.map((t, k) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          id={`map-tab-${t.id}`}
          aria-selected={t.id === tab}
          aria-controls="map-panel"
          tabIndex={t.id === tab ? 0 : -1}
          onClick={() => go(t.id)}
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            const next = TABS[(k + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length]!;
            go(next.id);
            document.getElementById(`map-tab-${next.id}`)?.focus();
          }}
          className={`cursor-pointer border-[3px] border-ink px-3 py-1 font-ui text-[15px] font-semibold text-ink focus-visible:outline-2 focus-visible:outline-gold-300 ${t.id === tab ? "bg-gold-300" : "bg-parch-200 hover:bg-parch-100"}`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function RealmMap({ tab }: { tab: MapTab }) {
  return (
    <Modal width="min(1080px, 95vw)">
      <Panel title="Realm Map" onClose={close} icon="map">
        <Tabs tab={tab} />
        <div role="tabpanel" id="map-panel" aria-labelledby={`map-tab-${tab}`}>
          {tab === "people" ? (
            <PeopleTab />
          ) : tab === "company" ? (
            <Suspense fallback={<p className="px-2 py-3 text-[15px]">Opening the charter…</p>}>
              <CompanyTab />
            </Suspense>
          ) : tab === "bestiary" ? <Bestiary /> : <RealmTab />}
        </div>
      </Panel>
    </Modal>
  );
}
