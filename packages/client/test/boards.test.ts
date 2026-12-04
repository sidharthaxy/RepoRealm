import { generateCryptLayout, generateForestLayout, generateHallLayout, generateTavernLayout, generateWarRoomLayout, type AreaLayout } from "@reporealm/shared";
import { describe, expect, it } from "vitest";
import { boardLines, BOARD_LINE_MAX } from "../src/forge/text.ts";
import { boardAt, BOARD_MAX_H, BOARD_MAX_W } from "../src/world/boards.ts";

/** Requirement 59: names on boards over doors, legible and apart. */

describe("boardLines", () => {
  it("keeps a short name on one line", () => {
    expect(boardLines("spellbook")).toEqual(["spellbook"]);
  });

  it("wraps on spaces and after hyphens, two lines at most", () => {
    expect(boardLines("The Haunted Tavern")).toEqual(["The Haunted", "Tavern"]);
    expect(boardLines("hollowmere-api")).toEqual(["hollowmere-", "api"]);
  });

  it("cuts what doesn't fit with …", () => {
    const lines = boardLines("War Room: Pumpkin Patch Planning Committee");
    expect(lines).toHaveLength(2);
    expect(lines[1]!.endsWith("…")).toBe(true);
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(BOARD_LINE_MAX);
  });

  it("cuts one very long word", () => {
    const [l] = boardLines("supercalifragilisticexpialidocious");
    expect(l!.length).toBeLessThanOrEqual(BOARD_LINE_MAX);
    expect(l!.endsWith("…")).toBe(true);
  });
});

/** Every signposted way out of a layout, as the board's widest possible rectangle. */
function boardRects(layout: AreaLayout) {
  return layout.props
    .filter((p) => p.signpost)
    .flatMap((p) => {
      const z = layout.zones.find((x) => x.id === p.signpost);
      if (!z) return [];
      const { x, y } = boardAt(z);
      return [{ id: z.id, x0: x - BOARD_MAX_W / 2, x1: x + BOARD_MAX_W / 2, y0: y - BOARD_MAX_H / 2, y1: y + BOARD_MAX_H / 2 }];
    });
}

const overlaps = (a: { x0: number; x1: number; y0: number; y1: number }, b: typeof a) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

describe("boards in the built-in layouts", () => {
  const crypts = Array.from({ length: 8 }, (_, k) => ({ repo: `a-very-long-repository-${k}`, color: "#4aa0ff" }));
  const layouts: [string, AreaLayout][] = [
    ["tavern", generateTavernLayout("r")],
    ["hall", generateHallLayout({ guildId: "web", guildName: "Web", color: "#4aa0ff", crypts, warRooms: [{ id: "w1", name: "Pumpkin Patch" }, { id: "w2", name: "Lantern Launch" }, { id: "w3", name: "Moonlight" }] })],
    ["forest", generateForestLayout("web")],
  ];
  const files = Array.from({ length: 24 }, (_, k) => ({ path: `src/dir${k % 6}/file${k}.ts`, bytes: 1000, lastModified: 0 }));
  layouts.push(["crypt", generateCryptLayout({ repo: "spellbook", files, at: 0 })]);
  layouts.push(["war room", generateWarRoomLayout({ allianceId: "a", name: "Pumpkin Patch", guilds: [{ id: "web", name: "Web Wizards", color: "#4aa0ff" }, { id: "api", name: "API Alchemists", color: "#ff6a3d" }] })]);

  for (const [name, layout] of layouts) {
    it(`${name}: no two boards overlap`, () => {
      const rects = boardRects(layout);
      for (let a = 0; a < rects.length; a++) for (let b = a + 1; b < rects.length; b++) expect(overlaps(rects[a]!, rects[b]!), `${rects[a]!.id} and ${rects[b]!.id}`).toBe(false);
    });
  }

  it("the Hall has a board for every Portal and door", () => {
    const hall = layouts[1]![1];
    expect(boardRects(hall).length).toBeGreaterThanOrEqual(8 + 2 + 3);
  });
});
