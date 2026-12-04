import { describe, expect, it } from "vitest";
import { portalHaunts } from "../src/world/model.ts";

/** Task 4.15: a Hall's Portal says what waits inside its Crypt (Requirement 55.2). */
describe("portalHaunts", () => {
  const ref = (repo: string, pr: number) => ({ repo, pr, title: "t", url: "" });
  it("counts each Crypt's creatures, red main first", () => {
    expect(portalHaunts({ horsemen: [ref("a", 1), ref("a", 2), ref("b", 3)], mummies: [ref("a", 4)], bansheeIn: ["b"] })).toEqual({ a: "2 Horsemen · 1 Mummy", b: "main is red · 1 Horseman" });
    expect(portalHaunts({ horsemen: [], mummies: [] })).toEqual({});
  });
});
