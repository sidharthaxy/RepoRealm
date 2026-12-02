import { mapKey, type AreaRef, type ClientAction, type MapPlace } from "@reporealm/shared";
import type { IconName } from "../forge/ui.ts";

/** The Realm_Map's logic without React (Requirement 37): what each place shows and what a click does. */

export interface Chip {
  icon: IconName;
  n: number;
  /** For the tooltip and screen readers, e.g. "2 Ghosts". */
  label: string;
}

const COUNTS: { key: keyof MapPlace["counts"]; icon: IconName; one: string; many: string }[] = [
  { key: "liches", icon: "lich", one: "Merge Lich", many: "Merge Liches" },
  { key: "ghosts", icon: "ghost", one: "Ghost", many: "Ghosts" },
  { key: "gremlins", icon: "gremlin", one: "Gremlin", many: "Gremlins" },
  { key: "spikes", icon: "spike", one: "spike trap", many: "spike traps" },
  { key: "horsemen", icon: "creature", one: "Headless Horseman", many: "Headless Horsemen" },
  { key: "mummies", icon: "creature", one: "Mummy", many: "Mummies" },
  { key: "banshee", icon: "creature", one: "Banshee", many: "Banshees" },
  { key: "forest", icon: "creature", one: "open quest", many: "open quests" },
  { key: "here", icon: "card", one: "person here", many: "people here" },
];

/** The live counts worth showing on a place: never a zero. */
export function chipsOf(counts: MapPlace["counts"]): Chip[] {
  return COUNTS.flatMap((c) => (counts[c.key] > 0 ? [{ icon: c.icon, n: counts[c.key], label: `${counts[c.key]} ${counts[c.key] === 1 ? c.one : c.many}` }] : []));
}

export type Health = "clean" | "haunted" | "none";

/** A Crypt's health by what haunts it; other places have none. */
export function healthOf(p: MapPlace): Health {
  if (p.group !== "crypt" || !p.enter.ok) return "none";
  const c = p.counts;
  return c.ghosts + c.gremlins + c.liches + c.spikes + c.banshee > 0 ? "haunted" : "clean";
}

export const isHere = (p: MapPlace, current: AreaRef): boolean => mapKey(p.ref) === mapKey(current);

/**
 * What choosing a place does: the existing `travel` action (access is the host's to decide),
 * a knock at a `knock` Foyer, or nothing for the place the Player is in and places they can't enter.
 */
export function chooseAction(p: MapPlace, current: AreaRef): ClientAction | null {
  if (isHere(p, current)) return null;
  if (!p.enter.ok && !p.enter.knock) return null;
  return { type: "travel", to: p.ref, ...(p.group === "guild" ? { visitor: true } : {}) };
}

/** Screen-reader text for a place: name, state, counts. */
export function placeLabel(p: MapPlace, current: AreaRef): string {
  const state = isHere(p, current) ? "You are here" : p.enter.ok ? "Travel here" : p.enter.reason;
  return [p.label, state, ...chipsOf(p.counts).map((c) => c.label)].join(", ");
}

/** The Tab key (Requirement 37.1): opens the map when nothing else is open, closes it when it is. */
export function tabKey(e: { key: string; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }, typing: boolean, panel: string | null): "open" | "close" | null {
  if (e.key !== "Tab" || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || typing) return null;
  if (panel === "map") return "close";
  // Other dialogs keep Tab for moving between their controls.
  return panel === null || panel === "emotes" ? "open" : null;
}

/** Arrow keys move between places by where they are on the map. */
export function nextCell<T extends { key: string; col: number; row: number }>(cells: readonly T[], from: string | null, arrow: string): T | null {
  const cur = cells.find((c) => c.key === from);
  if (!cur) return cells[0] ?? null;
  const [dc, dr] = arrow === "ArrowLeft" ? [-1, 0] : arrow === "ArrowRight" ? [1, 0] : arrow === "ArrowUp" ? [0, -1] : arrow === "ArrowDown" ? [0, 1] : [0, 0];
  let best: T | null = null;
  let bestD = Infinity;
  for (const c of cells) {
    const along = (c.col - cur.col) * dc + (c.row - cur.row) * dr;
    if (along <= 0) continue;
    const across = Math.abs((c.col - cur.col) * dr) + Math.abs((c.row - cur.row) * dc);
    const d = along + across * 2;
    if (d < bestD) {
      best = c;
      bestD = d;
    }
  }
  return best;
}
