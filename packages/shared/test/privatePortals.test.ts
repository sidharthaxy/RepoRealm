import { describe, expect, it } from "vitest";
import { RealmSim } from "../src/sim/realm.ts";
import type { WorldDef, WorldGuild } from "../src/sim/world.ts";

/** Task 2.2a: a repository a Player can't read is "Private repository" everywhere (Requirement 50.5). */

const NOW = 1_800_000_000_000;
const guild = (id: string, over: Partial<WorldGuild> = {}): WorldGuild => ({ id, name: id.toUpperCase(), color: "#4aa0ff", emblem: 1, foyer: "open", repos: [], motto: "", trophies: [], slack: "", ...over });
const repo = (name: string, color = "#4aa0ff") => ({ name, fullName: `org/${name}`, color, files: [{ path: "src/a.ts", bytes: 4000, lastModified: NOW }], at: NOW });
const world = (): WorldDef => ({
  realmId: "gh-1",
  name: "Crypt Keepers",
  isDemo: false,
  guilds: [guild("web", { repos: ["altar", "hush.vault", "spellbook"], trophies: ["Lich Slayer · hush.vault #7", "Lich Slayer · altar #3", "Zero Ghosts"] }), guild("ops", { repos: ["altar"] })],
  repos: { altar: repo("altar"), "hush.vault": repo("hush.vault", "#ff0000"), spellbook: repo("spellbook") },
  people: [],
});
function sim(readable: string[], guild = "web"): RealmSim {
  const s = new RealmSim({ world: world(), allowDebug: true });
  s.join({ id: "a", name: "Ada", guild, isGuest: false, xp: 0, readable });
  return s;
}
const facts = (s: RealmSim) => s.facts(s.players.get("a")!);

describe("a Hall's locked Portals", () => {
  it("name, colour, and place nothing about the repository behind them", () => {
    const s = sim(["altar", "spellbook"]);
    const l = s.layoutFor(facts(s), "hall:web");
    expect(JSON.stringify(l)).not.toMatch(/hush|#ff0000/);
    const locked = l.zones.filter((z) => z.locked);
    expect(locked).toMatchObject([{ kind: "portal", id: "portal-private-1", label: "Private repository", target: { kind: "crypt", id: "private/web/1" } }]);
    expect(l.props.filter((p) => p.signpost === "portal-private-1")).toMatchObject([{ kind: "sign", label: "Private repository" }]);
    expect(l.zones.filter((z) => z.kind === "portal" && !z.locked).map((z) => z.label)).toEqual(["altar", "spellbook"]);
  });

  it("stand where the open ones do, so walking is the same for everyone", () => {
    const s = sim(["altar"]);
    const mine = s.layoutFor(facts(s), "hall:web");
    const full = s.layout("hall:web");
    expect(mine.solid).toEqual(full.solid);
    expect(mine.zones.map(({ i, j, w, d }) => ({ i, j, w, d }))).toEqual(full.zones.map(({ i, j, w, d }) => ({ i, j, w, d })));
    expect(full.zones.some((z) => z.locked)).toBe(false);
  });

  it("leave the layout alone for someone who can read everything", () => {
    const s = sim(["altar", "hush.vault", "spellbook"]);
    expect(s.layoutFor(facts(s), "hall:web")).toBe(s.layout("hall:web"));
  });

  it("are locked for a Foyer visitor too, and a visitor sees the ones they can read", () => {
    const s = sim(["altar"], "ops");
    expect(s.layoutFor(facts(s), "hall:web").zones.filter((z) => z.kind === "portal").map((z) => z.label)).toEqual(["altar", "Private repository", "Private repository"]);
  });

  it("bounce a Player who walks in, without naming the repository", () => {
    const s = sim(["altar"]);
    s.drain();
    const z = s.layout("hall:web").zones.find((x) => x.id === "portal-hush.vault")!;
    s.tick(0.5);
    Object.assign(s.area("hall:web").entities.get("a")!, { x: z.i + 1, y: 0.35 });
    s.tick(0.05);
    const out = s.drain();
    expect(s.players.get("a")!.areaId).toBe("hall:web");
    expect(JSON.stringify(out)).not.toContain("hush");
    expect(JSON.stringify(out)).toContain("That Portal is locked");
  });

  it("refuse the opaque id and the real name alike", () => {
    const s = sim(["altar"]);
    for (const id of ["private/web/1", "hush.vault"]) {
      s.drain();
      s.act("a", { type: "travel", to: { kind: "crypt", id } });
      expect(s.players.get("a")!.areaId).toBe("hall:web");
      expect(JSON.stringify(s.drain())).not.toContain("hush");
    }
  });
});

describe("a Player's layout key", () => {
  it("changes when a repository opens to them, and they get the Hall again", () => {
    const s = sim(["altar"]);
    const before = s.layoutKey(facts(s), "hall:web");
    s.drain();
    s.setAccess("a", { guilds: ["web"], readable: ["altar", "hush.vault"] });
    expect(s.layoutKey(facts(s), "hall:web")).not.toBe(before);
    expect(s.drain()).toContainEqual({ to: "transfer", id: "a" });
    s.setAccess("a", { guilds: ["web"], readable: ["altar", "hush.vault"] });
    expect(s.drain().some((m) => m.to === "transfer")).toBe(false);
  });

  it("changes with the layout itself", () => {
    const s = sim(["altar"]);
    const before = s.layoutKey(facts(s), "crypt:altar");
    const w = world();
    w.repos.altar!.files.push({ path: "lib/b.ts", bytes: 90, lastModified: NOW });
    s.setWorld(w);
    expect(s.layoutKey(facts(s), "crypt:altar")).not.toBe(before);
  });
});

describe("counts, trophies, and notices", () => {
  it("count and name only what the Player can read", () => {
    const s = sim(["altar"]);
    s.setRepoSpikes("hush.vault", [{ filePath: "src/a.ts", errorCount: 2 }]);
    s.setRepoSpikes("altar", [{ filePath: "src/a.ts", errorCount: 1 }]);
    s.pushNotice({ id: "n1", guildName: "WEB", text: "WEB defeated the Merge Lich of hush.vault PR #7" }, "web");
    s.pushNotice({ id: "n2", guildName: "WEB", text: "WEB defeated the Merge Lich of altar PR #3" }, "web");
    const snap = s.snapshot("a", 1, (e) => e)!;
    expect(snap.counts.spikes).toBe(1);
    expect(snap.trophies).toEqual(["Lich Slayer", "Lich Slayer · altar #3", "Zero Ghosts"]);
    expect(s.request("a", { kind: "notices" })!.map((n) => n.id)).toEqual(["n2"]);
    s.drain();
    s.addTrophy("web", "Lich Slayer · hush.vault #9");
    expect(JSON.stringify(s.drain())).not.toContain("hush");
  });
});
