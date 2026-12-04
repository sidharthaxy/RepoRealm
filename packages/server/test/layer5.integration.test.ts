import type { Entity, Leaderboard } from "@reporealm/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Harness, type Client, slow } from "./harness.ts";

/**
 * Layer 5 end to end (task 44), on a real database with the fixture organization: a green
 * `check_suite` on the default branch gives its author a Loot_Buff and leaves a Loot_Chest
 * (once per commit, however often the webhook arrives); chests pay XP once per Player; the
 * Guild leaderboard is opt-in, counts offline members, and a Guildmaster can turn it off.
 */

const DB_URL = process.env.TEST_DATABASE_URL;
const WEB = "crypt:spellbook-web";
const repo = { id: 7001, owner: { id: 9001 } };
const installation = { id: 4242, account: { id: 9001 } };
const GREEN = "1a2b3c4d".repeat(5);
const RED = "9f8e7d6c".repeat(5);
const CHEST = `chest:spellbook-web:${GREEN.slice(0, 7)}`;
let delivery = 0;
const d = () => `l5-${++delivery}`;
const suite = (sha: string, branch = "main", conclusion = "success") => ({ action: "completed", check_suite: { id: 990 + delivery, status: "completed", conclusion, head_branch: branch, head_sha: sha, pull_requests: [] }, repository: repo, installation });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function board(c: Client, guildId: string, ok: (b: Leaderboard | null) => boolean, what: string): Promise<Leaderboard | null> {
  const end = Date.now() + 5000;
  for (;;) {
    const b = await c.req<Leaderboard | null>({ kind: "leaderboard", guildId });
    if (ok(b)) return b;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}: ${JSON.stringify(b)}`);
    await sleep(100);
  }
}

describe.skipIf(!DB_URL)("Layer 5: Loot_Buffs, Loot_Chests, and Guild leaderboards (database)", () => {
  const h = new Harness();
  let mira = "";
  let wren = "";
  let m: Client;
  let w: Client;
  let miraId = "";

  beforeAll(async () => {
    await h.start(DB_URL!);
    mira = await h.signIn("mira");
    wren = await h.signIn("wren");
    const web = h.gh.org.repos.find((r) => r.id === 7001)!;
    web.commits[GREEN] = { author: "mira", files: ["src/routes/checkout.tsx", "src/routes/home.tsx", "src/lib/brew.ts"], green: true };
    web.commits[RED] = { author: "mira", files: ["src/lib/brew.ts"], green: false };
    m = h.client(mira);
    await m.open();
    miraId = m.snapshot!.self.id;
    await m.goto(WEB, { type: "travel", to: { kind: "crypt", id: "spellbook-web" } });
  }, slow(30_000));

  afterAll(async () => {
    m?.close();
    w?.close();
    await h.stop();
  });

  it("a green default-branch commit buffs its author and leaves a chest in the Room it changed most", async () => {
    expect((await h.webhook("check_suite", suite(GREEN), d())).status).toBe(202);
    await m.until(() => (m.entity(miraId) as { buff?: string } | undefined)?.buff === "loot", 3000, "Loot_Buff");
    await m.until(() => !!m.entity(CHEST), 3000, "Loot_Chest");
    expect(m.entity(CHEST)).toMatchObject({ kind: "chest", loot: true });
    const row = await h.db.lootGrant.findFirstOrThrow();
    expect(row).toMatchObject({ repoId: 7001, commitSha: GREEN, playerId: miraId, room: "src/routes", chestId: CHEST });
    expect(row.buffUntil.getTime() - row.createdAt.getTime()).toBeGreaterThan(29 * 60_000);
    const card = await m.req<{ buff?: { kind: string; minutesLeft: number } }>({ kind: "card", id: miraId });
    expect(card.buff).toMatchObject({ kind: "loot", minutesLeft: 30 });
    // The buff itself pays nothing (Requirement 30.4).
    expect(await h.db.xpEvent.count()).toBe(0);
  });

  it("the same commit again, as a repeat or a new delivery, grants nothing more; red, failed, and other-branch suites grant nothing", async () => {
    const id = d();
    await h.webhook("check_suite", suite(GREEN), id);
    await h.webhook("check_suite", suite(GREEN), id);
    await h.webhook("check_suite", suite(GREEN), d());
    await h.webhook("check_suite", suite(RED), d());
    await h.webhook("check_suite", suite("5".repeat(40), "feature/x"), d());
    await h.webhook("check_suite", suite("6".repeat(40), "main", "failure"), d());
    await sleep(500);
    expect(await h.db.lootGrant.count()).toBe(1);
    expect(m.notes.filter((n) => n.kind === "toast" && n.text.startsWith("Loot Buff!")).length).toBe(1);
    expect(m.entities().filter((e) => e.kind === "chest" && (e as Entity & { loot?: boolean }).loot).length).toBe(1);
  });

  it("opting in puts a Player on their Guild's board; opening the chest updates it, once per Player", async () => {
    const before = await board(m, "web", (b) => !!b, "web board");
    expect(before).toMatchObject({ enabled: true, entries: [] });
    m.act({ type: "settings", leaderboard: true });
    await board(m, "web", (b) => !!b?.entries.some((e) => e.id === miraId && e.xp === 0), "Mira on the board");
    const settings = (await h.db.player.findUniqueOrThrow({ where: { id: miraId } })).settings as { leaderboard?: boolean };
    expect(settings.leaderboard).toBe(true);

    const chest = m.entity(CHEST)!;
    m.act({ type: "debug:teleport", x: chest.x, y: chest.y });
    await sleep(200);
    m.act({ type: "chest", id: CHEST });
    await board(m, "web", (b) => b?.entries.find((e) => e.id === miraId)?.xp === 5, "chest XP on the board");
    m.act({ type: "chest", id: CHEST });
    await m.until(() => m.notes.some((n) => n.kind === "toast" && /already opened this Loot Chest/.test(n.text)), 3000, "second open refused");
    const keys = (await h.db.xpEvent.findMany()).map((x) => x.eventKey);
    expect(keys).toEqual([`${CHEST}:${miraId}`]);
  });

  it("offline members who opted in stay on the board, and visitors read it in an open Foyer", async () => {
    w = h.client(wren);
    await w.open();
    w.act({ type: "settings", leaderboard: true });
    await board(w, "api", (b) => !!b?.entries.some((e) => e.name === "Wren Okoro"), "Wren on the API board");
    w.close();
    await sleep(200);
    // Mira is not in API: from the web Crypt she can't read it, from the API Foyer she can.
    expect(await m.req<Leaderboard | null>({ kind: "leaderboard", guildId: "api" })).toBeNull();
    await m.goto("hall:api", { type: "travel", to: { kind: "hall", id: "api" }, visitor: true });
    const api = await board(m, "api", (b) => !!b, "API board from the Foyer");
    expect(api!.entries.map((e) => e.name)).toEqual(["Wren Okoro"]);
    expect(Object.keys(api!.entries[0]!).sort()).toEqual(["id", "name", "rank", "xp"]);
  });

  it("a Guildmaster turns the Guild's leaderboard off and no ranking is shown", async () => {
    expect((await h.post("/api/guilds/web/settings", mira, { realm: Harness.REALM, leaderboard: false }, "PATCH")).status).toBe(200);
    expect((await h.post("/api/guilds/web/settings", mira, { realm: Harness.REALM, leaderboard: "nope" }, "PATCH")).status).toBe(400);
    await m.goto("hall:web", { type: "travel", to: { kind: "hall", id: "home" } });
    const off = await board(m, "web", (b) => b?.enabled === false, "board off");
    expect(off!.entries).toEqual([]);
    expect((await h.db.guild.findFirstOrThrow({ where: { slug: "web" } })).leaderboard).toBe(false);
  });

  it("after a restart the chest is still there, the buff comes back with its time left, and the commit stays granted", async () => {
    m.close();
    await h.shutdown();
    await h.boot();
    m = h.client(mira);
    await m.open();
    expect(m.snapshot!.self.leaderboard).toBe(true);
    await m.goto(WEB, { type: "travel", to: { kind: "crypt", id: "spellbook-web" } });
    await m.until(() => !!m.entity(CHEST), 3000, "chest after restart");
    await m.until(() => (m.entity(miraId) as { buff?: string } | undefined)?.buff === "loot", 3000, "buff after restart");
    await h.webhook("check_suite", suite(GREEN), d());
    await sleep(400);
    expect(await h.db.lootGrant.count()).toBe(1);
  });
});
