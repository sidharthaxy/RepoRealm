import { describe, expect, it } from "vitest";
import type { IssueRec } from "../src/domain/gremlins.ts";
import type { Notify } from "../src/protocol.ts";
import { RealmSim, type Outbound } from "../src/sim/realm.ts";
import type { WorldDef } from "../src/sim/world.ts";

/**
 * Regression tests for the security review: claims only for readable, offered work; secret
 * Guilds never named to people who can't see them; Foyer visitors kept out of Hall chat; and
 * a reconnect applying fresh access.
 */

const NOW = 1_800_000_000_000;

function world(): WorldDef {
  const files = (paths: string[]) => paths.map((path) => ({ path, bytes: 4000, lastModified: NOW - 86_400_000 }));
  return {
    realmId: "gh-1",
    name: "Crypt Keepers",
    isDemo: false,
    guilds: [
      { id: "web", name: "Web", color: "#4aa0ff", emblem: 1, foyer: "open", repos: ["ledger", "spellbook"], motto: "", trophies: ["Lich Slayer"], slack: "" },
      { id: "data", name: "Data", color: "#52a852", emblem: 2, foyer: "open", repos: ["ledger"], motto: "", trophies: [], slack: "" },
      { id: "night", name: "Night Watch", color: "#22408a", emblem: 3, foyer: "open", secret: true, repos: ["warden"], motto: "", trophies: ["Secret op"], slack: "" },
    ],
    repos: {
      spellbook: { name: "spellbook", fullName: "crypt-keepers/spellbook", color: "#4aa0ff", files: files(["src/fire.ts", "src/fire.test.ts"]), at: NOW },
      ledger: { name: "ledger", fullName: "crypt-keepers/ledger", color: "#52a852", files: files(["src/ledger.ts", "src/ledger.test.ts"]), at: NOW },
      warden: { name: "warden", fullName: "crypt-keepers/warden", color: "#22408a", files: files(["src/watch.ts"]), at: NOW },
    },
    people: [],
  };
}

const issue = (number: number): IssueRec => ({ number, title: `Issue ${number}`, state: "open", labels: ["good first issue"], roomHint: "", url: "", updatedAt: 1, version: "v" });
const hostEvents = (out: Outbound[]) => out.flatMap((m) => (m.to === "host" ? [m.event] : []));
const notes = (out: Outbound[], id: string) => out.flatMap((m) => (m.to === "player" && m.id === id ? [m.notify] : [])) as Notify[];

function sim(): RealmSim {
  const s = new RealmSim({ world: world(), allowDebug: true, rng: () => 0.5 });
  s.setRepoIssues("spellbook", [issue(2)]);
  s.setRepoIssues("ledger", [issue(3)]);
  // Web lists ledger, but this Player can't read it on GitHub.
  s.join({ id: "w", name: "Wren", guild: "web", guilds: ["web"], readable: ["spellbook"], isGuest: false });
  s.join({ id: "n", name: "Nox", guild: "night", guilds: ["night"], readable: ["warden"], isGuest: false, guildmasterOf: ["night"] });
  s.drain();
  return s;
}

describe("claims follow GitHub read access", () => {
  it("vanquish claims only open work in the Player's pool; unreadable and unknown items get the same answer", () => {
    const s = sim();
    s.act("w", { type: "vanquish", itemKey: "issue:ledger#3" });
    s.act("w", { type: "vanquish", itemKey: "issue:nope#9" });
    let out = s.drain();
    expect(hostEvents(out)).toEqual([]);
    const texts = notes(out, "w").flatMap((n) => (n.kind === "toast" ? [n.text] : []));
    expect(texts).toEqual(["That quest isn't available any more.", "That quest isn't available any more."]);
    s.act("w", { type: "vanquish", itemKey: "issue:spellbook#2" });
    out = s.drain();
    expect(hostEvents(out)).toEqual([{ kind: "claim-issue", playerId: "w", repo: "spellbook", number: 2 }]);
  });

  it("a direct claim in a Crypt the Player can no longer read is refused", () => {
    const s = sim();
    s.join({ id: "r", name: "Rae", guild: "data", guilds: ["data"], readable: ["ledger"], isGuest: false });
    s.act("r", { type: "travel", to: { kind: "crypt", id: "ledger" } });
    s.drain();
    expect(s.players.get("r")!.areaId).toBe("crypt:ledger");
    const gremlin = [...s.entitiesOf("crypt:ledger").values()].find((e) => e.kind === "gremlin")!;
    expect(gremlin).toBeDefined();
    // Access went stale between GitHub and the world.
    s.players.get("r")!.readable = new Set();
    s.act("r", { type: "claim", id: gremlin.id });
    expect(hostEvents(s.drain())).toEqual([]);
  });

  it("joining again applies the freshly computed access", () => {
    const s = sim();
    s.join({ id: "r", name: "Rae", guild: "data", guilds: ["data"], readable: ["ledger"], isGuest: false });
    expect(s.players.get("r")!.readable.has("ledger")).toBe(true);
    s.act("r", { type: "travel", to: { kind: "crypt", id: "ledger" } });
    expect(s.players.get("r")!.areaId).toBe("crypt:ledger");
    // A reconnect inside the grace period, after GitHub took the repository away.
    s.join({ id: "r", name: "Rae", guild: "data", guilds: ["data"], readable: [], isGuest: false });
    expect([...s.players.get("r")!.readable]).toEqual([]);
    expect(s.players.get("r")!.areaId).toBe("hall:data");
  });
});

describe("secret Guilds stay hidden", () => {
  it("world entities name only Guilds every member can see", () => {
    const s = sim();
    s.act("w", { type: "travel", to: { kind: "tavern", id: "home" } });
    s.act("n", { type: "travel", to: { kind: "tavern", id: "home" } });
    s.drain();
    const tavern = s.entitiesOf("tavern:gh-1");
    expect((tavern.get("w") as { guild: string }).guild).toBe("web");
    expect((tavern.get("n") as { guild: string }).guild).toBe("");
  });

  it("entities stop naming a Guild once it hides its Foyer, and follow a Player's new primary Guild", () => {
    const s = sim();
    s.act("w", { type: "travel", to: { kind: "tavern", id: "home" } });
    s.drain();
    const tavern = () => s.entitiesOf("tavern:gh-1");
    expect((tavern().get("w") as { guild: string }).guild).toBe("web");
    const w = world();
    s.setWorld({ ...w, guilds: w.guilds.map((g) => (g.id === "web" ? { ...g, foyer: "hidden" as const } : g)) });
    expect((tavern().get("w") as { guild: string }).guild).toBe("");
    s.setWorld(world());
    s.setAccess("w", { guilds: ["data"], readable: ["ledger"], guild: "data" });
    s.act("w", { type: "travel", to: { kind: "tavern", id: "home" } });
    s.drain();
    expect((tavern().get("w") as { guild: string }).guild).toBe("data");
  });

  it("the Waystone_Directory lists everyone but redacts a Guild the viewer can't see, and its Hall", () => {
    const s = sim();
    const dir = s.request("w", { kind: "directory" })!;
    expect(dir.guilds.map((g) => g.id)).not.toContain("night");
    expect(dir.people.find((x) => x.id === "n")).toMatchObject({ name: "Nox", guild: "", guildName: "", place: "in a Guild Hall" });
    expect(JSON.stringify(dir)).not.toMatch(/night/i);
    // Searching by name finds people whatever their Guild.
    expect(s.request("w", { kind: "directory", q: "nox" })!.people.map((x) => x.id)).toEqual(["n"]);
    // A member of the secret Guild sees the open one as usual.
    expect(s.request("n", { kind: "directory" })!.people.find((x) => x.id === "w")).toMatchObject({ guild: "web", guildName: "Web", place: "in the Web Hall" });
  });

  it("an invite from a secret Guild's Hall doesn't name the Hall", () => {
    const s = sim();
    s.act("n", { type: "invite", id: "w" });
    const invite = notes(s.drain(), "w").find((x) => x.kind === "invite") as Extract<Notify, { kind: "invite" }> | undefined;
    expect(invite?.invite).toMatchObject({ fromName: "Nox", place: "in a Guild Hall" });
  });

  it("Adventurer_Cards redact a Guild the viewer can't see, with its trophies", () => {
    const s = sim();
    const other = s.request("w", { kind: "card", id: "n" })!;
    expect(other).toMatchObject({ guild: "", guildName: "", guildmaster: false, trophies: [] });
    expect(JSON.stringify(other)).not.toContain("Night");
    expect(s.request("n", { kind: "card", id: "n" })).toMatchObject({ guild: "night", guildName: "Night Watch" });
    expect(s.request("n", { kind: "card", id: "w" })).toMatchObject({ guild: "web", guildName: "Web" });
  });
});

describe("Foyer visitors", () => {
  it("get the Foyer's channel, never the Hall's channel or its history", () => {
    const s = sim();
    s.loadChat("#data-hall", [{ from: "Dee", body: "migration plans", tone: "person" }]);
    s.act("w", { type: "travel", to: { kind: "hall", id: "data" }, visitor: true });
    const n = notes(s.drain(), "w");
    expect(s.players.get("w")!.areaId).toBe("hall:data");
    expect(n.filter((x) => x.kind === "channel").map((x) => (x as { channel: string }).channel)).toEqual(["#data-foyer"]);
    expect(JSON.stringify(n)).not.toContain("migration plans");
    expect(JSON.stringify(n)).not.toContain("#data-hall");
  });
});
