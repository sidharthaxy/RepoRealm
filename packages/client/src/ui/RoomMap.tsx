import type { MapRoom } from "@reporealm/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { game } from "../game/Game.ts";
import { iconUrl } from "./art.ts";
import { floorPath, mapView, nextCell, roomAt, roomChips, roomHealth, roomLabel } from "./mapModel.ts";
import { close } from "./Panels.tsx";
import { Btn } from "./Pixel.tsx";

/**
 * The Room_Map (Requirement 38): this Crypt's Rooms from above, coloured by health, with what
 * haunts each, the exit, and the Player. Choosing a Room walks there with the shared path finder.
 */

/** The Player's spot, a few times a second while the map is open. */
function useSelfSpot(): { x: number; y: number } {
  const read = () => ({ x: game.self?.x ?? 0, y: game.self?.y ?? 0 });
  const [spot, setSpot] = useState(read);
  useEffect(() => {
    const t = window.setInterval(() => setSpot((s) => (game.self && Math.hypot(game.self.x - s.x, game.self.y - s.y) > 0.1 ? read() : s)), 250);
    return () => window.clearInterval(t);
  }, []);
  return spot;
}

const FILL = { clean: "#4f7d42", haunted: "#6b3f96", none: "#5a4632" } as const;

export function RoomMap({ rooms, onWhole }: { rooms: MapRoom[]; onWhole: () => void }) {
  const layout = game.state.layout;
  const me = useSelfSpot();
  const here = roomAt(rooms, me.x, me.y);
  const exit = layout.zones.find((z) => z.kind === "exit");
  const floor = useMemo(() => floorPath(layout), [layout]);
  const svg = useRef<SVGSVGElement>(null);
  // Turned so the long side of the Crypt lies along the panel's long side.
  const view = useMemo(() => mapView(layout), [layout]);
  const cells = useMemo(() => rooms.map((r) => ((b) => ({ key: r.id, col: b.x + b.w / 2, row: b.y + b.h / 2 }))(view.rect(r))), [rooms, view]);
  const self = view.rect({ i: me.x, j: me.y, w: 0, d: 0 });
  const way = exit && view.rect({ i: exit.i - 1, j: exit.j, w: 1.2, d: exit.d });
  const start = here?.id ?? rooms[0]?.id;
  const focus = (id: string) => svg.current?.querySelector<SVGElement>(`[data-room="${CSS.escape(id)}"]`)?.focus();
  // Focus the Player's Room once, so the arrow keys and Enter work at once.
  useEffect(() => {
    if (start !== undefined) focus(start);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const go = (id: string) => {
    close();
    game.walkToRoom(id);
  };
  const onKey = (e: React.KeyboardEvent) => {
    const id = (document.activeElement as SVGElement | null)?.dataset?.room ?? null;
    if (e.key.startsWith("Arrow")) {
      e.preventDefault();
      const to = nextCell(cells, id, e.key);
      if (to) focus(to.key);
    } else if ((e.key === "Enter" || e.key === " ") && id !== null) {
      e.preventDefault();
      go(id);
    }
  };
  const m = 2;
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <div className="flex-1 text-[17px] font-bold">{layout.name}</div>
        <span className="flex items-center gap-1 font-pixel text-[10px]">
          <span className="inline-block h-3 w-3 border-2 border-ink" style={{ background: FILL.clean }} /> CLEAN
        </span>
        <span className="flex items-center gap-1 font-pixel text-[10px]">
          <span className="inline-block h-3 w-3 border-2 border-ink" style={{ background: FILL.haunted }} /> HAUNTED
        </span>
        <Btn onClick={onWhole}>Whole Realm</Btn>
      </div>
      <div className="border-[3px] border-ink bg-[#14101c] p-2" onKeyDown={onKey}>
        <svg ref={svg} viewBox={`${-m} ${-m} ${view.w + m * 2} ${view.h + m * 2}`} className="block max-h-[56vh] w-full" role="group" aria-label={`Rooms of ${layout.name}`} shapeRendering="crispEdges">
          <path d={floor} fill="#4a4038" transform={view.transform} />
          {rooms.map((r) => {
            const chips = roomChips(r);
            const isHere = r.id === here?.id;
            const name = r.id === "" ? "Lobby" : r.label;
            const b = view.rect(r);
            // Text sized to the Room, so long folder names stay inside it.
            const size = Math.min(2, (b.w - 0.8) / Math.max(3, name.length * 0.6));
            const cx = b.x + b.w / 2;
            const cy = b.y + b.h / 2;
            const perRow = b.w >= 10 ? 3 : 2;
            return (
              <g key={r.id} data-room={r.id} role="button" tabIndex={0} aria-label={roomLabel(r, isHere)} aria-current={isHere ? "location" : undefined} onClick={() => go(r.id)} className="cursor-pointer outline-none [&:focus-visible>rect]:stroke-[#ffd870] [&:hover>rect]:brightness-125">
                <title>{roomLabel(r, isHere)}</title>
                <rect x={b.x} y={b.y} width={b.w} height={b.h} fill={FILL[roomHealth(r)]} stroke={isHere ? "#ffd870" : "#1a1220"} strokeWidth={0.45} />
                <text x={cx} y={chips.length ? cy - 0.6 : cy + size / 3} fontSize={size} textAnchor="middle" fill="#fff6d8" fontFamily="var(--font-ui)" fontWeight={600}>
                  {name}
                </text>
                {chips.map((c, k) => {
                  const inRow = Math.min(perRow, chips.length - Math.floor(k / perRow) * perRow);
                  return (
                    <g key={c.icon} transform={`translate(${cx + ((k % perRow) - inRow / 2) * 3.2 + 0.2} ${cy + Math.floor(k / perRow) * 2.1})`}>
                      <image href={iconUrl(c.icon)} width={1.7} height={1.7} style={{ imageRendering: "pixelated" }} />
                      <text x={1.8} y={1.35} fontSize={1.3} fill="#fff6d8" fontFamily="var(--font-pixel)">
                        {c.n}
                      </text>
                    </g>
                  );
                })}
              </g>
            );
          })}
          {way && (
            <g pointerEvents="none">
              <title>{exit!.label}</title>
              <rect x={way.x} y={way.y} width={way.w} height={way.h} fill="#ffd870" stroke="#1a1220" strokeWidth={0.25} />
              <text x={way.x + way.w / 2} y={way.y - 0.4} fontSize={1.2} textAnchor="middle" fill="#ffd870" fontFamily="var(--font-pixel)">
                EXIT
              </text>
            </g>
          )}
          <g pointerEvents="none">
            <circle cx={self.x} cy={self.y} r={0.8} fill="#ffd870" stroke="#1a1220" strokeWidth={0.3} />
            <circle cx={self.x} cy={self.y} r={0.35} fill="#922a2a" />
          </g>
        </svg>
      </div>
      <p className="mt-2 text-[12px] text-parch-700">Click a Room to walk there. The gold dot is you.</p>
    </>
  );
}
