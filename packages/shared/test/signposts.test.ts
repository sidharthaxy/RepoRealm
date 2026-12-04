import { describe, expect, it } from "vitest";
import { demoAreaIds } from "../src/demo/data.ts";
import { generateHallLayout } from "../src/layout/hall.ts";
import { RealmSim } from "../src/sim/realm.ts";
import type { AreaLayout } from "../src/types.ts";

/** Task 1.6: every door, Portal, and exit has one signpost beside it naming where it leads (Requirement 39.3). */
function assertSignposted(l: AreaLayout): void {
  const ways = l.zones.filter((z) => z.kind === "door" || z.kind === "portal" || z.kind === "exit");
  expect(ways.length, l.id).toBeGreaterThan(0);
  for (const z of ways) {
    const signs = l.props.filter((p) => p.signpost === z.id);
    expect(signs, `${l.id}: ${z.id}`).toHaveLength(1);
    const s = signs[0]!;
    expect(s.kind).toBe("sign");
    expect(s.facing, "a post on the floor, not a wall sign").toBeUndefined();
    expect(s.label?.trim()).toBeTruthy();
    // Beside the way through, never in it.
    const inside = s.i >= z.i && s.i < z.i + z.w && s.j >= z.j && s.j < z.j + z.d;
    expect(inside).toBe(false);
    expect(s.i >= z.i - 1 && s.i <= z.i + z.w && s.j >= z.j - 1 && s.j <= z.j + z.d).toBe(true);
    expect(l.floor[s.j * l.w + s.i]).not.toBe("none");
  }
}

describe("signposts", () => {
  it("stand at every way out of every Area of the Demo_Realm", () => {
    const sim = new RealmSim({});
    for (const id of demoAreaIds()) assertSignposted(sim.layout(id));
  });

  it("name the Crypt behind a Portal, and where a door leads", () => {
    const l = generateHallLayout({ guildId: "web", guildName: "Web", color: "#fff", crypts: [{ repo: "b", color: "#fff" }, { repo: "a", color: "#fff" }], warRooms: [{ id: "w1", name: "Night Watch" }] });
    const label = (zone: string) => l.props.find((p) => p.signpost === zone)?.label;
    expect([label("portal-a"), label("portal-b"), label("hall-tavern-door"), label("hall-forest-gate"), label("hall-warroom-w1")]).toEqual(["a", "b", "The Haunted Tavern", "The Haunted Forest", "War Room: Night Watch"]);
    assertSignposted(l);
  });

  it("never share a tile with each other or another solid prop", () => {
    const l = generateHallLayout({ guildId: "web", guildName: "Web", color: "#fff", crypts: ["a", "b", "c", "d"].map((repo) => ({ repo, color: "#fff" })), warRooms: ["x", "y"].map((id) => ({ id, name: id })) });
    for (const s of l.props.filter((p) => p.signpost)) expect(l.props.filter((p) => p !== s && Math.floor(p.i) === s.i && Math.floor(p.j) === s.j && p.kind !== "rug" && p.kind !== "rope")).toEqual([]);
  });
});
