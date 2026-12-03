import { generateHallLayout } from "@reporealm/shared";
import { describe, expect, it } from "vitest";
import { parseSpookiness, SPOOKINESS, spookScale } from "../src/store/prefs.ts";
import { batsIn, FLOOR_FOG_MAX, floorFog, SHAFTS_MAX, shaftsOf } from "../src/world/ambience.ts";
import { BESTIARY } from "../src/ui/bestiary.ts";

/** Task 3.6: Spookiness and the Bestiary (Requirements 45.3, 45.4). */
describe("Spookiness", () => {
  it("is what was chosen, else Low for reduced motion and Normal for everyone else", () => {
    expect(parseSpookiness(null, false)).toBe("normal");
    expect(parseSpookiness(null, true)).toBe("low");
    expect(parseSpookiness("max", true)).toBe("max");
    expect(parseSpookiness("low", false)).toBe("low");
    for (const junk of ["", "MAX", "{}", "extreme"]) expect(parseSpookiness(junk, true)).toBe("low");
  });
  it("draws no ambience at Low and more at Max", () => {
    expect(SPOOKINESS.map((s) => spookScale(s.id))).toEqual([0, 1, 1.6]);
  });
});

describe("ambience", () => {
  const hall = generateHallLayout({ guildId: "w", guildName: "W", color: "#fff", crypts: [{ repo: "a", color: "#fff" }] });
  it("has moonlight at windows and fog on the floor of Halls, capped and the same every visit", () => {
    expect(shaftsOf(hall).length).toBeGreaterThan(0);
    expect(shaftsOf({ backWalls: Array.from({ length: 9 }, () => hall.backWalls[0]!) }).length).toBeLessThanOrEqual(SHAFTS_MAX);
    const fog = floorFog(hall);
    expect(floorFog(hall)).toEqual(fog);
    expect(fog.length).toBeGreaterThan(4);
    expect(floorFog({ id: "hall:x", theme: "hall", w: 200, h: 200 })).toHaveLength(FLOOR_FOG_MAX);
    for (const f of fog) expect(f.x > 0 && f.x < hall.w && f.y > 0 && f.y < hall.h).toBe(true);
    expect(floorFog({ id: "tavern:x", theme: "tavern", w: 20, h: 20 })).toEqual([]);
  });
  it("flies no bats at Low, and more at Max", () => {
    for (const kind of ["hall", "crypt", "forest", "tavern", "warroom"] as const) expect(batsIn(kind, true, "low")).toBe(0);
    expect([batsIn("crypt", false, "normal"), batsIn("crypt", false, "max")]).toEqual([3, 6]);
    expect([batsIn("hall", true, "normal"), batsIn("hall", false, "max"), batsIn("forest", true, "normal"), batsIn("tavern", true, "max")]).toEqual([2, 0, 6, 0]);
  });
});

describe("the Bestiary", () => {
  it("has a picture and one short line for everything that haunts", () => {
    expect(new Set(BESTIARY.map((b) => b.id)).size).toBe(BESTIARY.length);
    for (const b of BESTIARY) {
      expect(b.draw().bounds(), b.id).not.toBeNull();
      expect(b.means.length).toBeLessThan(90);
      expect(b.means).not.toContain("\n");
    }
    for (const id of ["ghost", "gremlin", "spike", "lich", "horseman", "mummy", "banshee"]) expect(BESTIARY.some((b) => b.id === id)).toBe(true);
  });
});
