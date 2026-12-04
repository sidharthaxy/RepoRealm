import type { DiffView, Notify } from "@reporealm/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RealmHost } from "../src/realms/RealmHost.ts";
import { Harness, type Client, slow } from "./harness.ts";

/**
 * The shared Diff_View end to end (task 47, Requirement 33), on a real database with the
 * fixture organization: Mira and Tobias (both in Web) stand in spellbook-web. Mira lists PR
 * #42's files and shows one to her Room; only Players in that Room see it, Players who walk in
 * get it, a binary file is refused, a repository she can't read is refused the same way as one
 * that doesn't exist (in the simulation and again in the host), and the Diff_View closes when
 * she closes it, walks out of the Room, or leaves the world; a reconnect gets it back.
 */

const DB_URL = process.env.TEST_DATABASE_URL;
const WEB = "crypt:spellbook-web";
const REFUSED = "There's no diff you can read for that Crypt.";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!DB_URL)("Diff_View (database)", () => {
  const h = new Harness();
  let m: Client;
  let t: Client;
  let miraSession = "";
  let host: RealmHost;
  let rooms: string[] = [];

  const idOf = (c: Client) => c.snapshot!.self.id;
  const simPlayer = (c: Client) => host.runtime.sim.players.get(idOf(c))!;
  const toRoom = async (c: Client, room: string) => {
    const r = host.runtime.sim.layout(WEB).rooms.find((x) => x.id === room)!;
    c.act({ type: "debug:teleport", x: r.i + r.w / 2, y: r.j + r.d / 2 });
    await c.until(() => simPlayer(c).room === room, 3000, `${room} room`);
  };
  const after = <K extends Notify["kind"]>(c: Client, from: number, kind: K) => c.notes.slice(from).filter((n): n is Extract<Notify, { kind: K }> => n.kind === kind);
  const diffsAfter = (c: Client, from: number): (DiffView | null)[] => after(c, from, "diff").map((n) => n.diff);
  const toastsAfter = (c: Client, from: number) => after(c, from, "toast").map((n) => n.text);
  /** Mira shows a file of PR #42 to her Room and gets it back. */
  const open = async (path = "src/routes/checkout.tsx"): Promise<DiffView> => {
    const from = m.notes.length;
    m.act({ type: "diff:open", repo: "spellbook-web", path, pr: 42 });
    await m.until(() => diffsAfter(m, from).some((d) => d?.path === path), 5000, "diff shown");
    return diffsAfter(m, from).find((d) => d?.path === path)!;
  };

  beforeAll(async () => {
    await h.start(DB_URL!);
    miraSession = await h.signIn("mira");
    m = h.client(miraSession);
    t = h.client(await h.signIn("tobias"));
    for (const c of [m, t]) await c.open();
    for (const c of [m, t]) await c.goto(WEB, { type: "travel", to: { kind: "crypt", id: "spellbook-web" } });
    host = (await h.realms.loaded(Harness.REALM))!;
    rooms = host.runtime.sim.layout(WEB).rooms.map((r) => r.id).filter((id) => id !== "");
    expect(rooms.length).toBeGreaterThanOrEqual(2);
    await toRoom(m, rooms[0]!);
  }, slow(30_000));

  afterAll(async () => {
    for (const c of [m, t]) c?.close();
    await h.stop();
  });

  it("lists a pull request's changed files to the asking Player only", async () => {
    const [fm, ft] = [m.notes.length, t.notes.length];
    m.act({ type: "diff:files", repo: "spellbook-web", pr: 42 });
    await m.until(() => after(m, fm, "diffFiles").length > 0, 5000, "files");
    const files = after(m, fm, "diffFiles")[0]!;
    expect(files).toMatchObject({ repo: "spellbook-web", pr: 42 });
    expect(files.files.map((f) => f.path)).toEqual(expect.arrayContaining(["src/routes/checkout.tsx", "public/pumpkin-spice.png", "src/data/spice-table.json"]));
    await sleep(150);
    expect(after(t, ft, "diffFiles")).toEqual([]);
  });

  it("shows the diff to the opener's Room only, and to Players who walk in", async () => {
    await toRoom(t, rooms[1]!);
    const ft = t.notes.length;
    const d = await open();
    expect(d).toMatchObject({ repo: "spellbook-web", path: "src/routes/checkout.tsx", pr: 42, truncated: false, openedBy: idOf(m), room: rooms[0] });
    expect(d.url).toMatch(/^https:\/\/github\.com\/crypt-keepers\/spellbook-web\/pull\/42\/files#diff-/);
    expect(d.text).toContain("+import { spiceDiscount, isCursed }");
    // Tobias, in another Room of the Crypt, gets nothing.
    await sleep(200);
    expect(diffsAfter(t, ft)).toEqual([]);
    // He walks in: he gets it; he walks out: it goes.
    await toRoom(t, rooms[0]!);
    await t.until(() => diffsAfter(t, ft).some((x) => x?.id === d.id), 3000, "diff on entering");
    const f2 = t.notes.length;
    await toRoom(t, rooms[1]!);
    await t.until(() => diffsAfter(t, f2).includes(null), 3000, "diff gone on leaving");
    await toRoom(t, rooms[0]!);
  });

  it("refuses binary files and says when a diff was truncated", async () => {
    const fm = m.notes.length;
    m.act({ type: "diff:open", repo: "spellbook-web", path: "public/pumpkin-spice.png", pr: 42 });
    await m.until(() => toastsAfter(m, fm).some((x) => /binary/.test(x)), 5000, "binary refusal");
    expect(diffsAfter(m, fm).filter((d) => d?.path === "public/pumpkin-spice.png")).toEqual([]);
    const big = await open("src/data/spice-table.json");
    expect(big.truncated).toBe(true);
    expect(big.text.split("\n").length - 1).toBe(2000);
    // A latest change for a file outside a pull request.
    const fl = m.notes.length;
    m.act({ type: "diff:open", repo: "spellbook-web", path: "src/components/CandleButton.tsx" });
    await m.until(() => diffsAfter(m, fl).some((d) => d?.path === "src/components/CandleButton.tsx"), 5000, "latest change");
    const latest = diffsAfter(m, fl).find((d) => d?.path === "src/components/CandleButton.tsx")!;
    expect(latest.pr).toBeUndefined();
    expect(latest.url).toMatch(/^https:\/\/github\.com\/crypt-keepers\/spellbook-web\/commit\/[0-9a-f]{40}#diff-/);
  });

  it("refuses a repository the opener can't read exactly like one that doesn't exist, in the simulation and in the host", async () => {
    let fm = m.notes.length;
    m.act({ type: "diff:files", repo: "grimoire-api", pr: 4 });
    m.act({ type: "diff:files", repo: "no-such-repo", pr: 4 });
    await m.until(() => after(m, fm, "diffFiles").length === 2, 3000, "refusals");
    expect(after(m, fm, "diffFiles").map((n) => n.files)).toEqual([[], []]);
    expect(new Set(toastsAfter(m, fm))).toEqual(new Set([REFUSED]));

    // Past the simulation's check, the host checks GitHub read access again (requireReader).
    fm = m.notes.length;
    const mira = idOf(m);
    host.runtime.command((sim) => {
      sim.outbox.push({ to: "host", event: { kind: "diff-open", playerId: mira, repo: "grimoire-api", path: "src/server.ts" } });
      sim.outbox.push({ to: "host", event: { kind: "diff-files", playerId: mira, repo: "grimoire-api", pr: 4 } });
    });
    await m.until(() => after(m, fm, "diffFiles").length === 1 && toastsAfter(m, fm).length >= 2, 5000, "host refusals");
    expect(new Set(toastsAfter(m, fm))).toEqual(new Set([REFUSED]));
    expect(after(m, fm, "diffFiles")[0]!.files).toEqual([]);
    expect(diffsAfter(m, fm).filter((d) => d?.repo === "grimoire-api")).toEqual([]);

    // An unsafe path is an invalid payload: nothing happens.
    fm = m.notes.length;
    m.act({ type: "diff:open", repo: "spellbook-web", path: "--output=/tmp/rr", pr: 42 });
    await m.until(() => after(m, fm, "error").length > 0, 3000, "invalid payload");
    expect(after(m, fm, "error")[0]!.code).toBe("invalid_payload");
  });

  it("closes when the opener closes it or walks out of the Room, not when someone else asks", async () => {
    const d = await open();
    await t.until(() => t.last("diff")?.diff?.id === d.id, 3000, "tobias sees it");
    let ft = t.notes.length;
    t.act({ type: "diff:close" });
    await sleep(200);
    expect(diffsAfter(t, ft)).toEqual([]);
    expect(host.runtime.sim.diffs.viewIn(WEB, rooms[0]!)?.id).toBe(d.id);

    m.act({ type: "diff:close" });
    await t.until(() => diffsAfter(t, ft).includes(null), 3000, "closed by opener");

    const d2 = await open();
    await t.until(() => t.last("diff")?.diff?.id === d2.id, 3000, "tobias sees the new one");
    ft = t.notes.length;
    await toRoom(m, rooms[1]!);
    await t.until(() => diffsAfter(t, ft).includes(null), 3000, "closed when the opener walked out");
    await toRoom(m, rooms[0]!);
  });

  it("survives a reconnect inside the grace period, and closes when the opener leaves the world", async () => {
    const d = await open();
    await t.until(() => t.last("diff")?.diff?.id === d.id, 3000, "tobias sees it");
    const ft = t.notes.length;
    m.close();
    await sleep(300);
    expect(diffsAfter(t, ft)).toEqual([]);
    m = h.client(miraSession);
    await m.open();
    await m.until(() => m.last("diff")?.diff?.id === d.id, 3000, "reconnect gets it again");

    // Past the grace period the Player leaves the world (kick does the same without waiting).
    host.runtime.kick(idOf(m), "test");
    await t.until(() => diffsAfter(t, ft).includes(null), 3000, "closed when the opener left");
    expect(host.runtime.sim.diffs.size).toBe(0);
  });
});
