import { describe, expect, it } from "vitest";
import { cannedLatestDiff, cannedPullDiff, cannedPullFiles, DEMO_DIFF_PR } from "../src/demo/diffs.ts";
import { DEMO_NOW, REPOS } from "../src/demo/data.ts";
import { capDiff, DIFF_MAX_LINES, diffStat, isBinaryDiff, isDiffPath } from "../src/diff.ts";
import { generateCryptLayout } from "../src/layout/crypt.ts";
import type { DiffView, Notify } from "../src/protocol.ts";
import { ClientActionSchema } from "../src/schemas.ts";
import { RealmSim } from "../src/sim/realm.ts";
import type { WorldDef } from "../src/sim/world.ts";

/**
 * Task 47: the shared Diff_View in the simulation (Requirement 33.3, 33.4): one per Crypt
 * Room, shown to everyone there and to Players who walk in, replaced by a newer one, closed by
 * its opener, by the opener leaving the Room or the world; host-computed in persistent Realms,
 * canned in the Demo_Realm. Plus the shared caps and path rules (Requirement 33.5, 33.6).
 */

const NOW = 1_800_000_000_000;
const CRYPT = "crypt:spellbook";

function world(): WorldDef {
  const files = (paths: string[]) => paths.map((path) => ({ path, bytes: 4000, lastModified: NOW - 86_400_000 }));
  return {
    realmId: "gh-1",
    name: "Crypt Keepers",
    isDemo: false,
    guilds: [
      { id: "web", name: "Web", color: "#4aa0ff", emblem: 1, foyer: "open", repos: ["spellbook"], motto: "", trophies: [], slack: "" },
      { id: "data", name: "Data", color: "#52a852", emblem: 2, foyer: "open", repos: ["ledger"], motto: "", trophies: [], slack: "" },
    ],
    repos: {
      spellbook: { name: "spellbook", fullName: "crypt-keepers/spellbook", color: "#4aa0ff", files: files(["README.md", "src/fire.ts", "src/fire.test.ts", "docs/guide.md", "docs/more.md"]), at: NOW },
      ledger: { name: "ledger", fullName: "crypt-keepers/ledger", color: "#52a852", files: files(["src/ledger.ts"]), at: NOW },
    },
    people: [],
  };
}

function setup() {
  const sim = new RealmSim({ world: world(), allowDebug: true, rng: () => 0.5 });
  for (const id of ["mira", "theo", "ada"]) sim.join({ id, name: id[0]!.toUpperCase() + id.slice(1), guild: "web", isGuest: false });
  sim.join({ id: "dana", name: "Dana", guild: "data", isGuest: false });
  for (const id of ["mira", "theo", "ada"]) sim.act(id, { type: "travel", to: { kind: "crypt", id: "spellbook" } });
  sim.tick(0.05);
  sim.drain();
  return sim;
}

function toRoom(sim: RealmSim, id: string, room: string): void {
  const r = sim.layout(CRYPT).rooms.find((x) => x.id === room)!;
  sim.act(id, { type: "debug:teleport", x: r.i + r.w / 2, y: r.j + r.d / 2 });
  sim.tick(0.05);
  expect(sim.players.get(id)!.room).toBe(room);
}

/** Notifications per Player since the last drain. */
function drainBy(sim: RealmSim): Map<string, Notify[]> {
  const out = new Map<string, Notify[]>();
  for (const m of sim.drain()) if (m.to === "player") out.set(m.id, [...(out.get(m.id) ?? []), m.notify]);
  return out;
}
const diffs = (ns: Notify[] | undefined) => (ns ?? []).flatMap((n) => (n.kind === "diff" ? [n.diff] : []));
const toasts = (ns: Notify[] | undefined) => (ns ?? []).flatMap((n) => (n.kind === "toast" ? [n.text] : []));
const content = { repo: "spellbook", path: "src/fire.ts", text: "diff --git a/src/fire.ts b/src/fire.ts\n@@ -1 +1 @@\n-a\n+b\n", url: "https://github.com/crypt-keepers/spellbook/commit/abc", truncated: false };

describe("Diff_View in a persistent Realm (Requirement 33.3, 33.4)", () => {
  it("asks the host, then shows the diff to everyone in the opener's Room only", () => {
    const sim = setup();
    toRoom(sim, "mira", "src");
    toRoom(sim, "theo", "src");
    toRoom(sim, "ada", "docs");
    sim.drain();
    sim.act("mira", { type: "diff:open", repo: "spellbook", path: "src/fire.ts", pr: 7 });
    const host = sim.drain().flatMap((m) => (m.to === "host" ? [m.event] : []));
    expect(host).toEqual([{ kind: "diff-open", playerId: "mira", repo: "spellbook", path: "src/fire.ts", pr: 7 }]);

    expect(sim.openDiff("mira", { ...content, pr: 7 })).toBe(true);
    const got = drainBy(sim);
    const shown = diffs(got.get("mira"))[0]!;
    expect(shown).toMatchObject({ repo: "spellbook", path: "src/fire.ts", pr: 7, openedBy: "mira", openedByName: "Mira", room: "src", truncated: false } satisfies Partial<DiffView>);
    expect(diffs(got.get("theo"))).toEqual([shown]);
    expect(got.get("ada")).toBeUndefined();
    expect(got.get("dana")).toBeUndefined();
    expect(sim.diffs.viewIn(CRYPT, "src")?.id).toBe(shown.id);
  });

  it("lists PR files through the host; refuses repositories the Player can't read, the same way as unknown ones", () => {
    const sim = setup();
    sim.act("mira", { type: "diff:files", repo: "spellbook", pr: 7 });
    expect(sim.drain().flatMap((m) => (m.to === "host" ? [m.event] : []))).toEqual([{ kind: "diff-files", playerId: "mira", repo: "spellbook", pr: 7 }]);

    sim.act("mira", { type: "diff:files", repo: "ledger", pr: 1 });
    sim.act("mira", { type: "diff:files", repo: "nope", pr: 1 });
    const out = sim.drain();
    expect(out.some((m) => m.to === "host")).toBe(false);
    const ns = out.flatMap((m) => (m.to === "player" && m.id === "mira" ? [m.notify] : []));
    expect(ns.filter((n) => n.kind === "diffFiles")).toEqual([
      { kind: "diffFiles", repo: "ledger", pr: 1, files: [] },
      { kind: "diffFiles", repo: "nope", pr: 1, files: [] },
    ]);
    expect(new Set(toasts(ns)).size).toBe(1);

    // Opening needs read access and standing in that Crypt; an unsafe path never reaches the host.
    sim.act("dana", { type: "diff:open", repo: "spellbook", path: "src/fire.ts" });
    sim.act("mira", { type: "diff:open", repo: "spellbook", path: "../etc/passwd" });
    sim.act("mira", { type: "travel", to: { kind: "tavern", id: "home" } });
    sim.act("mira", { type: "diff:open", repo: "spellbook", path: "src/fire.ts" });
    expect(sim.drain().some((m) => m.to === "host")).toBe(false);
    expect(sim.openDiff("mira", content)).toBe(false);
  });

  it("a newer Diff_View replaces the Room's; only the opener closes it", () => {
    const sim = setup();
    toRoom(sim, "mira", "src");
    toRoom(sim, "theo", "src");
    sim.openDiff("mira", content);
    const first = diffs(drainBy(sim).get("theo"))[0]!;
    sim.openDiff("theo", { ...content, path: "src/fire.test.ts" });
    const got = drainBy(sim);
    const second = diffs(got.get("mira"))[0]!;
    expect(second.id).not.toBe(first.id);
    expect(second).toMatchObject({ path: "src/fire.test.ts", openedBy: "theo" });
    expect(sim.diffs.size).toBe(1);

    // Mira didn't open this one: her diff:close changes nothing.
    sim.act("mira", { type: "diff:close" });
    sim.tick(0.05);
    expect(drainBy(sim).size).toBe(0);
    sim.act("theo", { type: "diff:close" });
    const closed = drainBy(sim);
    expect(diffs(closed.get("mira"))).toEqual([null]);
    expect(diffs(closed.get("theo"))).toEqual([null]);
    expect(sim.diffs.size).toBe(0);
  });

  it("Players walking in get it, those walking out lose it, and it closes when the opener leaves the Room, the Area, or the world", () => {
    const sim = setup();
    toRoom(sim, "mira", "src");
    toRoom(sim, "ada", "docs");
    sim.openDiff("mira", content);
    const id = diffs(drainBy(sim).get("mira"))[0]!.id;

    toRoom(sim, "ada", "src");
    expect(diffs(drainBy(sim).get("ada")).map((d) => d?.id)).toEqual([id]);
    toRoom(sim, "ada", "docs");
    expect(diffs(drainBy(sim).get("ada"))).toEqual([null]);
    toRoom(sim, "ada", "src");
    drainBy(sim);

    // The opener walks into another Room: closed for everyone.
    toRoom(sim, "mira", "docs");
    const left = drainBy(sim);
    expect(diffs(left.get("ada"))).toEqual([null]);
    expect(sim.diffs.size).toBe(0);

    // The opener leaves the Area.
    toRoom(sim, "mira", "src");
    sim.openDiff("mira", content);
    drainBy(sim);
    sim.act("mira", { type: "travel", to: { kind: "tavern", id: "home" } });
    sim.tick(0.05);
    expect(diffs(drainBy(sim).get("ada"))).toEqual([null]);

    // The opener leaves the world (after the reconnect grace, the host calls leave).
    sim.act("mira", { type: "travel", to: { kind: "crypt", id: "spellbook" } });
    toRoom(sim, "mira", "src");
    sim.openDiff("mira", content);
    drainBy(sim);
    sim.leave("mira");
    sim.tick(0.05);
    expect(diffs(drainBy(sim).get("ada"))).toEqual([null]);
    expect(sim.diffs.size).toBe(0);
  });

  it("a reconnect inside the grace period gets the Room's Diff_View again", () => {
    const sim = setup();
    toRoom(sim, "mira", "src");
    toRoom(sim, "theo", "src");
    sim.openDiff("mira", content);
    drainBy(sim);
    sim.join({ id: "theo", name: "Theo", guild: "web", isGuest: false });
    sim.tick(0.05);
    expect(diffs(drainBy(sim).get("theo"))).toHaveLength(1);
  });
});

describe("Diff_View in the Demo_Realm (canned diffs)", () => {
  function demo() {
    const sim = new RealmSim({ allowDebug: true, rng: () => 0.5 });
    sim.join({ id: "guest-1", name: "Soul", guild: "frontend", isGuest: true });
    sim.join({ id: "guest-2", name: "Wisp", guild: "frontend", isGuest: true });
    for (const id of ["guest-1", "guest-2"]) sim.act(id, { type: "travel", to: { kind: "crypt", id: "hollowmere-web" } });
    sim.tick(0.05);
    sim.drain();
    return sim;
  }

  it("lists PR #42's files and shows one to the Room, without a host", () => {
    const sim = demo();
    sim.act("guest-1", { type: "diff:files", repo: "hollowmere-web", pr: DEMO_DIFF_PR });
    const files = sim.drain().flatMap((m) => (m.to === "player" && m.notify.kind === "diffFiles" ? [m.notify.files] : []))[0]!;
    expect(files.map((f) => f.path)).toEqual(expect.arrayContaining(["src/routes/checkout.tsx", "src/lib/spice.ts", "public/pumpkin-spice.png"]));
    expect(files.find((f) => f.path === "src/lib/spice.ts")).toMatchObject({ status: "added", additions: 21, deletions: 0 });

    sim.act("guest-1", { type: "diff:open", repo: "hollowmere-web", path: "src/routes/checkout.tsx", pr: DEMO_DIFF_PR });
    const got = drainBy(sim);
    const d = diffs(got.get("guest-1"))[0]!;
    expect(d).toMatchObject({ pr: 42, truncated: false, url: "https://github.com/hollowmere-inc/hollowmere-web/pull/42/files" });
    expect(d.text).toContain("+import { spiceDiscount, isCursed }");
    expect(diffs(got.get("guest-2"))).toEqual([d]);

    // The binary image is refused; the generated table is truncated.
    sim.act("guest-1", { type: "diff:open", repo: "hollowmere-web", path: "public/pumpkin-spice.png", pr: DEMO_DIFF_PR });
    const bin = drainBy(sim);
    expect(toasts(bin.get("guest-1")).join()).toMatch(/binary/);
    expect(diffs(bin.get("guest-2"))).toEqual([]);
    sim.act("guest-1", { type: "diff:open", repo: "hollowmere-web", path: "src/data/spice-table.json", pr: DEMO_DIFF_PR });
    const big = diffs(drainBy(sim).get("guest-1"))[0]!;
    expect(big.truncated).toBe(true);
    expect(big.text.split("\n").length - 1).toBe(DIFF_MAX_LINES);

    // A latest change for a Ghost's test file and a Gravestone.
    sim.act("guest-2", { type: "diff:open", repo: "hollowmere-web", path: "src/components/CandleButton.test.tsx" });
    const latest = diffs(drainBy(sim).get("guest-1"))[0]!;
    expect(latest).toMatchObject({ openedByName: "Wisp", path: "src/components/CandleButton.test.tsx" });
    expect(latest.url).toMatch(/^https:\/\/github\.com\/hollowmere-inc\/hollowmere-web\/commit\/[0-9a-f]{40}$/);
    expect(latest.pr).toBeUndefined();
  });

  it("canned diffs: every demo file has a latest change; unknown files and PRs have none", () => {
    for (const [repo, files] of Object.entries(REPOS))
      for (const f of files) {
        const d = cannedLatestDiff(repo, files, f.path)!;
        expect(d.binary).toBe(false);
        expect(d.text.startsWith(`diff --git a/${f.path} b/${f.path}\n`)).toBe(true);
        expect(diffStat(d.text).additions).toBeGreaterThan(0);
      }
    expect(cannedLatestDiff("hollowmere-web", REPOS["hollowmere-web"]!, "nope.ts")).toBeNull();
    expect(cannedPullFiles(41)).toBeNull();
    expect(cannedPullDiff(DEMO_DIFF_PR, "README.md")).toBeNull();
  });
});

describe("caps, binary detection, and safe paths (Requirement 33.5, 33.6)", () => {
  it("caps at 2,000 lines and at 256 KB on a line boundary", () => {
    const lines = Array.from({ length: 2500 }, (_, k) => `+line ${k}`).join("\n") + "\n";
    const a = capDiff(lines);
    expect(a.truncated).toBe(true);
    expect(a.text.split("\n").length - 1).toBe(2000);
    const wide = Array.from({ length: 300 }, () => "+" + "é".repeat(600)).join("\n");
    const b = capDiff(wide);
    expect(b.truncated).toBe(true);
    // "é" is two bytes in UTF-8; "+" and newlines one.
    const bytes = b.text.length + (b.text.match(/é/g) ?? []).length;
    expect(bytes).toBeLessThanOrEqual(256 * 1024);
    expect(bytes).toBeGreaterThan(256 * 1024 - 1300);
    expect(b.text.endsWith("\n")).toBe(true);
    expect(capDiff("+a\n-b\n")).toEqual({ text: "+a\n-b\n", truncated: false });
  });

  it("detects binary diffs", () => {
    expect(isBinaryDiff("diff --git a/x.png b/x.png\nBinary files a/x.png and b/x.png differ\n")).toBe(true);
    expect(isBinaryDiff("diff --git a/x b/x\nGIT binary patch\nliteral 1\n")).toBe(true);
    expect(isBinaryDiff("diff --git a/x b/x\n@@ -1 +1 @@\n-Binary files are fun\n")).toBe(false);
  });

  it("accepts repository-relative paths only, and the schema refuses the rest", () => {
    for (const ok of ["README.md", "src/a b/c.ts", "src/routes/checkout.test.tsx", ".github/workflows/ci.yml", "a-b/-c"]) expect(isDiffPath(ok)).toBe(true);
    for (const bad of ["", "/etc/passwd", "../x", "src/../../x", "-p", "--output=/tmp/x", ":(glob)*", "a//b", "a/./b", "a\\b", "a/", "x\ny", "a".repeat(301)]) expect(isDiffPath(bad)).toBe(false);
    expect(ClientActionSchema.safeParse({ type: "diff:open", repo: "r", path: "--output=/tmp/x" }).success).toBe(false);
    expect(ClientActionSchema.safeParse({ type: "diff:open", repo: "r", path: "src/a.ts", pr: 0 }).success).toBe(false);
    expect(ClientActionSchema.safeParse({ type: "diff:open", repo: "r", path: "src/a.ts", pr: 3 }).success).toBe(true);
    expect(ClientActionSchema.safeParse({ type: "diff:files", repo: "r", pr: 3 }).success).toBe(true);
    expect(ClientActionSchema.safeParse({ type: "diff:close" }).success).toBe(true);
  });

  it("Pillars and Gravestones name the file they stand for", () => {
    const layout = generateCryptLayout({ repo: "hollowmere-web", files: REPOS["hollowmere-web"]!, at: DEMO_NOW });
    const props = layout.props.filter((p) => p.kind === "pillar" || p.kind === "grave");
    expect(props.length).toBeGreaterThan(0);
    const paths = new Set(REPOS["hollowmere-web"]!.map((f) => f.path));
    for (const p of props) {
      expect(paths.has(p.path!)).toBe(true);
      expect(p.path!.endsWith(p.label!)).toBe(true);
    }
  });
});
