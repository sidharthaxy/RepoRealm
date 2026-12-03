import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { toWire, type Entity } from "../src/entities.ts";
import { AreaDiffer } from "../src/sim/broadcast.ts";
import { RealmSim } from "../src/sim/realm.ts";
import type { WorldDef, WorldGuild } from "../src/sim/world.ts";

/** Task 4.6: Forest Creatures and board items only for repositories the viewer can read (Requirement 53.3). */

const NOW = 1_800_000_000_000;
const REPOS = ["altar", "hush-vault", "spell.book"];
const guild = (id: string, over: Partial<WorldGuild> = {}): WorldGuild => ({ id, name: id.toUpperCase(), color: "#4aa0ff", emblem: 1, foyer: "open", repos: [], motto: "", trophies: [], slack: "", ...over });
const repo = (name: string) => ({ name, fullName: `org/${name}`, color: "#4aa0ff", files: [{ path: "src/a.ts", bytes: 4000, lastModified: NOW }], at: NOW });
const world = (): WorldDef => ({ realmId: "gh-1", name: "R", isDemo: false, guilds: [guild("web", { repos: REPOS })], repos: Object.fromEntries(REPOS.map((r) => [r, repo(r)])), people: [] });
const issue = (number: number) => ({ number, title: `Secret plan ${number}`, state: "open" as const, labels: ["help wanted"], roomHint: "src", url: "", updatedAt: NOW, version: "" });
const ghost = { testId: "src/a.test.ts > does: it#1", testFile: "src/a.test.ts", message: "boom" };

function sim(readable: string[]): RealmSim {
  const s = new RealmSim({ world: world(), allowDebug: true });
  s.join({ id: "a", name: "Ada", guild: "web", isGuest: false, readable });
  for (const r of REPOS) {
    s.setRepoIssues(r, [issue(1), issue(2)]);
    s.setRepoGhosts(r, [ghost]);
  }
  s.act("a", { type: "travel", to: { kind: "forest", id: "home" } });
  s.drain();
  return s;
}
const repos = (es: Entity[]) => [...new Set(es.flatMap((e) => (e.kind === "creature" ? [e.repo] : [])))].sort();
const snap = (s: RealmSim) => s.snapshot("a", 1, toWire)!;

describe("the Haunted Forest", () => {
  it("shows exactly the Creatures of readable repositories, in snapshots and in deltas", () => {
    fc.assert(
      fc.property(fc.subarray(REPOS), (readable) => {
        const s = sim(readable);
        expect(s.players.get("a")!.areaId).toBe("forest:web");
        expect(repos(snap(s).entities)).toEqual([...readable].sort());
        const p = s.players.get("a")!;
        const differ = new AreaDiffer();
        const all = () => JSON.stringify(s.changesFor(p, differ.diff("forest:web", s)));
        let text = all(); // everything is new to this differ
        s.tick(0.5);
        text += all(); // they roam
        for (const r of REPOS) s.setRepoIssues(r, [issue(3)]);
        text += all(); // some go, some come
        for (const r of REPOS) expect(text.includes(`:${r}`), r).toBe(readable.includes(r));
        if (readable.length === 0) expect(text).not.toContain("Secret plan");
      }),
    );
  });

  it("offers the same on the Bounty Board and the dice", () => {
    const s = sim(["altar"]);
    expect(new Set(s.request("a", { kind: "board" })!.map((i) => i.repo))).toEqual(new Set(["altar"]));
    for (let k = 0; k < 20; k++) expect(s.request("a", { kind: "dice" })!.repo).toBe("altar");
  });

  it("is sent again when access changes while standing in it", () => {
    const s = sim(["altar"]);
    s.setAccess("a", { guilds: ["web"], readable: ["altar", "hush-vault"] });
    expect(s.drain()).toContainEqual({ to: "transfer", id: "a" });
    expect(repos(snap(s).entities)).toEqual(["altar", "hush-vault"]);
  });

  it("leaves other entities alone", () => {
    const s = sim([]);
    expect(snap(s).entities.some((e) => e.id === "a")).toBe(true);
  });
});
