import { describe, expect, it } from "vitest";
import { parseSpookiness, SPOOKINESS, spookScale } from "../src/store/prefs.ts";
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
