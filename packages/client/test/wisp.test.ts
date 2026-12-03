import type { Entity } from "@reporealm/shared";
import { describe, expect, it } from "vitest";
import { nearPath, pointAhead, wispTarget } from "../src/game/wisp.ts";

const at = (id: string, x: number, y: number) => [id, { id, x, y } as Entity] as const;
const world = new Map([at("ghost:r:near", 5, 0), at("ghost:r:far", 20, 0), at("friend", 9, 0), at("other", 1, 1)]);

describe("what a Will-o'-wisp leads to", () => {
  it("is the nearest claim in this Area", () => {
    expect(wispTarget(world, { x: 0, y: 0 }, ["ghost:r:far", "ghost:r:near", "ghost:elsewhere"], null)).toEqual({ id: "ghost:r:near", x: 5, y: 0 });
  });
  it("is the person whose card was accepted first", () => {
    expect(wispTarget(world, { x: 0, y: 0 }, ["ghost:r:near"], "friend")?.id).toBe("friend");
    expect(wispTarget(world, { x: 8, y: 0 }, ["ghost:r:near"], "friend")?.id).toBe("ghost:r:near");
    expect(wispTarget(world, { x: 0, y: 0 }, [], "gone")).toBeNull();
  });
  it("is nothing without a claim, or beside it", () => {
    expect(wispTarget(world, { x: 0, y: 0 }, [], null)).toBeNull();
    expect(wispTarget(world, { x: 4, y: 0 }, ["ghost:r:near"], null)).toBeNull();
  });
});

describe("where it floats", () => {
  const path = [0.5, 1.5, 2.5, 3.5, 4.5, 5.5].map((x) => ({ x, y: 0.5 }));
  it("is the given number of tiles ahead along the path, round corners too", () => {
    expect(pointAhead({ x: 0.5, y: 0.5 }, path, 3)).toEqual({ x: 3.5, y: 0.5 });
    const corner = pointAhead({ x: 0, y: 0 }, [{ x: 2, y: 0 }, { x: 2, y: 4 }], 3)!;
    expect(corner.x).toBeCloseTo(2);
    expect(corner.y).toBeCloseTo(1);
  });
  it("keeps its path while the Player follows it", () => {
    expect(nearPath({ x: 2, y: 1.5 }, path)).toBe(true);
    expect(nearPath({ x: 2, y: 4 }, path)).toBe(false);
    expect(nearPath({ x: 2, y: 4 }, [])).toBe(true);
  });
  it("never leads back, and stops at the end", () => {
    expect(pointAhead({ x: 4.4, y: 0.6 }, path, 3)).toEqual({ x: 5.5, y: 0.5 });
    expect(pointAhead({ x: 3.5, y: 0.5 }, path, 1)!.x).toBeGreaterThan(3.5);
    expect(pointAhead({ x: 0, y: 0 }, [], 3)).toBeNull();
  });
});
