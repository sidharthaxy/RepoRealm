import { describe, expect, it } from "vitest";
import { generateForestLayout } from "../src/layout/forest.ts";
import { generateTavernLayout } from "../src/layout/tavern.ts";
import type { AreaLayout, Zone } from "../src/types.ts";
import { reachableFrom } from "./helpers.ts";

/** Task 3.8: the Witch and the Scarecrow stand by what they keep, and can be walked up to (Requirements 44.2, 44.3). */
function reachable(l: AreaLayout, z: Zone): boolean {
  const seen = reachableFrom(l, l.spawn.x, l.spawn.y);
  for (let j = z.j; j < z.j + z.d; j++) for (let i = z.i; i < z.i + z.w; i++) if (seen.has(j * l.w + i)) return true;
  return false;
}

describe("the Town Crier", () => {
  it("stands by the Tavern's notice board, and neither blocks the other", () => {
    const l = generateTavernLayout("r");
    const witch = l.props.find((p) => p.kind === "crier")!;
    const notice = l.zones.find((z) => z.id === "tavern-notice")!;
    expect(Math.hypot(witch.i - notice.i, witch.j - notice.j)).toBeLessThan(4);
    for (const id of ["tavern-crier", "tavern-notice", "tavern-door"]) expect(reachable(l, l.zones.find((z) => z.id === id)!), id).toBe(true);
  });
});

describe("the Scarecrow", () => {
  it("stands beside each Forest's Bounty Board and opens it", () => {
    for (const g of ["web", "api", "night-watch"]) {
      const l = generateForestLayout(g);
      const crow = l.props.find((p) => p.kind === "scarecrow")!;
      const board = l.props.find((p) => p.kind === "board")!;
      expect(Math.hypot(crow.i - board.i, crow.j - board.j)).toBeLessThan(3);
      const z = l.zones.find((x) => x.id === "forest-scarecrow")!;
      expect(z.kind).toBe("board");
      for (const id of ["forest-scarecrow", "forest-board", "forest-gate"]) expect(reachable(l, l.zones.find((x) => x.id === id)!), id).toBe(true);
      expect(l.props.filter((p) => p !== crow && Math.floor(p.i) === crow.i && Math.floor(p.j) === crow.j)).toEqual([]);
    }
  });
});
