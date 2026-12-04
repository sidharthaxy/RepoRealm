import type { AllianceProposal, Directory, Notify, PoolItem } from "@reporealm/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Harness, type Client, slow } from "./harness.ts";

/**
 * Manual Alliances and War_Rooms end to end (task 45, Requirement 31), on a real database with
 * the fixture organization: Mira leads Web, Wren leads API, Tobias is in both without leading
 * either, Oskar leads the secret Night Watch. A proposal is accepted by the other Guild's
 * Guildmaster only; both Guilds enter the War_Room and nobody else does; its board follows the
 * label and each viewer's read access; dissolving it sends everyone home.
 */

const DB_URL = process.env.TEST_DATABASE_URL;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const toasted = (c: Client, text: string) => c.notes.some((n) => n.kind === "toast" && n.text.includes(text));
const keys = (items: PoolItem[]) => items.map((x) => x.itemKey).sort();

async function poll<T>(load: () => Promise<T>, ok: (v: T) => boolean, what: string): Promise<T> {
  const end = Date.now() + 5000;
  for (;;) {
    const v = await load();
    if (ok(v)) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}: ${JSON.stringify(v)}`);
    await sleep(100);
  }
}

describe.skipIf(!DB_URL)("War_Rooms: manual Alliances between Guilds (database)", () => {
  const h = new Harness();
  let m: Client;
  let w: Client;
  let t: Client;
  let o: Client;
  let allianceId = "";
  let miraId = "";

  beforeAll(async () => {
    // Issues for the War_Room's board, labelled and not, across both Guilds' repositories.
    const repo = (id: number) => h.gh.org.repos.find((r) => r.id === id)!;
    const issue = (repoName: string, number: number, labels: string[]) => ({ number, title: `Issue ${number}`, state: "open" as const, labels, body: "", url: `https://github.com/crypt-keepers/${repoName}/issues/${number}`, updatedAt: Date.UTC(2026, 10, 20) + number, assignees: [], milestone: null });
    repo(7001).issues.push(issue("spellbook-web", 30, ["war-room", "size:M"]), issue("spellbook-web", 31, ["bug"]));
    repo(7002).issues.push(issue("grimoire-api", 9, ["War-Room"]));
    repo(7003).issues.push(issue("shared-runes", 3, ["war-room"]));
    repo(7004).issues.push(issue("warden", 2, ["war-room"]));
    await h.start(DB_URL!);
    const [mira, wren, tobias, oskar] = [await h.signIn("mira"), await h.signIn("wren"), await h.signIn("tobias"), await h.signIn("oskar")];
    m = h.client(mira);
    w = h.client(wren);
    t = h.client(tobias);
    o = h.client(oskar);
    for (const c of [m, w, t, o]) await c.open();
    miraId = m.snapshot!.self.id;
  }, slow(30_000));

  afterAll(async () => {
    for (const c of [m, w, t, o]) c?.close();
    await h.stop();
  });

  it("only a Guildmaster may propose, to a Guild they can see", async () => {
    t.act({ type: "alliance:propose", guildId: "web", name: "Sneaky" });
    await t.until(() => toasted(t, "Only a Guildmaster can propose an Alliance."), 3000, "refusal");
    m.act({ type: "alliance:propose", guildId: "night-watch", name: "Hidden" });
    await m.until(() => toasted(m, "There's no such Guild to ally with."), 3000, "hidden Guild refusal");
    expect(await h.db.alliance.count()).toBe(0);
    // Invalid input changes nothing.
    m.act({ type: "alliance:propose", guildId: "api", name: "" });
    await sleep(200);
    expect(await h.db.alliance.count()).toBe(0);
  });

  it("a proposal reaches the other Guild's Guildmasters; a member or the proposer can't accept it", async () => {
    const dir = await m.req<Directory>({ kind: "directory" });
    expect(dir.guilds.find((g) => g.id === "api")).toMatchObject({ canPropose: true });
    expect((await t.req<Directory>({ kind: "directory" })).guilds.every((g) => !g.canPropose)).toBe(true);
    m.act({ type: "alliance:propose", guildId: "api", name: "Rune Raid", label: "war-room" });
    await w.until(() => !!(w.last("alliance") as { proposal: AllianceProposal | null } | undefined)?.proposal, 3000, "proposal prompt");
    const proposal = (w.last("alliance") as Extract<Notify, { kind: "alliance" }>).proposal!;
    expect(proposal).toMatchObject({ fromGuild: { id: "web", name: "Web" }, toGuild: { id: "api", name: "API" }, fromId: miraId, name: "Rune Raid", label: "war-room" });
    expect(proposal.expiresAt! - Date.now()).toBeGreaterThan(6.9 * 24 * 3600_000);
    allianceId = proposal.id;
    const row = await h.db.alliance.findUniqueOrThrow({ where: { id: allianceId } });
    expect(row).toMatchObject({ realmId: Harness.REALM, guildA: "web", guildB: "api", status: "proposed", proposedBy: miraId, label: "war-room" });
    // Tobias is in API but doesn't lead it; Mira proposed it. Neither may answer.
    expect(t.notes.some((n) => n.kind === "alliance")).toBe(false);
    t.act({ type: "alliance:answer", allianceId, accept: true });
    m.act({ type: "alliance:answer", allianceId, accept: true });
    await t.until(() => toasted(t, "Only a Guildmaster of the API Guild can answer this proposal."), 3000, "member refusal");
    await m.until(() => toasted(m, "Only a Guildmaster of the API Guild can answer this proposal."), 3000, "proposer refusal");
    expect((await h.db.alliance.findUniqueOrThrow({ where: { id: allianceId } })).status).toBe("proposed");
    // The same pair can't be proposed twice.
    w.act({ type: "alliance:propose", guildId: "web", name: "Again" });
    await w.until(() => toasted(w, "already has an Alliance, or an open proposal"), 3000, "duplicate refusal");
  });

  it("the other Guild's Guildmaster accepts: both Guilds get a War_Room door and a Directory entry", async () => {
    w.act({ type: "alliance:answer", allianceId, accept: true });
    await m.until(() => toasted(m, 'formed the Alliance "Rune Raid"'), 3000, "acceptance news");
    const row = await h.db.alliance.findUniqueOrThrow({ where: { id: allianceId } });
    expect(row.status).toBe("active");
    expect(row.decidedAt).not.toBeNull();
    await w.until(() => (w.last("alliance") as Extract<Notify, { kind: "alliance" }> | undefined)?.proposal === null, 3000, "prompt cleared");
    for (const c of [m, w, t]) {
      const dir = await poll(() => c.req<Directory>({ kind: "directory" }), (d) => d.warRooms.length === 1, "War_Room in the Directory");
      expect(dir.warRooms[0]).toMatchObject({ id: allianceId, name: "Rune Raid", label: "war-room", guilds: [{ id: "web", name: "Web" }, { id: "api", name: "API" }] });
    }
    expect((await o.req<Directory>({ kind: "directory" })).warRooms).toEqual([]);
    expect((await m.req<Directory>({ kind: "directory" })).warRooms[0]!.canDissolve).toBe(true);
    expect((await t.req<Directory>({ kind: "directory" })).warRooms[0]!.canDissolve).toBe(false);
  });

  it("members of both Guilds enter; anyone else is refused; Crypt access doesn't change", async () => {
    const area = `warroom:${allianceId}`;
    await m.goto(area, { type: "travel", to: { kind: "warroom", id: allianceId } });
    await w.goto(area, { type: "travel", to: { kind: "warroom", id: allianceId } });
    expect(m.snapshot).toMatchObject({ areaKind: "warroom", areaName: "Rune Raid War Room", channel: `#war-${allianceId}`, warRoom: { id: allianceId, label: "war-room" } });
    await m.until(() => !!m.entity(w.snapshot!.self.id), 3000, "Wren in Mira's view");
    o.act({ type: "travel", to: { kind: "warroom", id: allianceId } });
    await o.until(() => toasted(o, "Only members of the two allied Guilds can enter this War Room."), 3000, "refusal");
    expect(o.area).toBe("hall:night-watch");
    // An Alliance never opens a Crypt (Requirement 31.4): Mira still can't read grimoire-api.
    m.act({ type: "travel", to: { kind: "crypt", id: "grimoire-api" } });
    await m.until(() => toasted(m, "you don't have access"), 3000, "Crypt refusal");
    expect(m.area).toBe(area);
  });

  it("the board lists open issues with the label in either Guild's repositories, per viewer's read access; the dice pick from it", async () => {
    const mine = await poll(() => m.req<PoolItem[]>({ kind: "board" }), (b) => b.length >= 2, "Mira's board");
    const wrens = await poll(() => w.req<PoolItem[]>({ kind: "board" }), (b) => b.length >= 2, "Wren's board");
    expect(keys(mine)).toEqual(["issue:shared-runes#3", "issue:spellbook-web#30"]);
    expect(keys(wrens)).toEqual(["issue:grimoire-api#9", "issue:shared-runes#3"]);
    for (let k = 0; k < 5; k++) expect(keys(mine)).toContain((await m.req<PoolItem>({ kind: "dice" })).itemKey);
    expect(await m.req<PoolItem | null>({ kind: "dice", size: "L" })).toBeNull();
  });

  it("has its own chat channel, kept for the War_Room", async () => {
    m.act({ type: "chat", body: "Runes at dawn" });
    await w.until(() => w.notes.some((n) => n.kind === "chat" && n.channel === `#war-${allianceId}` && n.body === "Runes at dawn"), 3000, "chat");
    expect(t.notes.some((n) => n.kind === "chat" && n.body === "Runes at dawn")).toBe(false);
    expect(await h.db.chatMessage.count({ where: { channel: `#war-${allianceId}` } })).toBe(1);
  });

  it("a member can't dissolve it; a Guildmaster of either Guild does, and everyone inside goes to their own Guild_Hall", async () => {
    t.act({ type: "alliance:dissolve", allianceId });
    await t.until(() => toasted(t, "Only a Guildmaster of one of its two Guilds can dissolve an Alliance."), 3000, "member refusal");
    expect((await h.db.alliance.findUniqueOrThrow({ where: { id: allianceId } })).status).toBe("active");
    w.act({ type: "alliance:dissolve", allianceId });
    await m.until(() => m.area === "hall:web", 5000, "Mira home");
    await w.until(() => w.area === "hall:api", 5000, "Wren home");
    expect(toasted(m, "The Alliance was dissolved")).toBe(true);
    expect((await h.db.alliance.findUniqueOrThrow({ where: { id: allianceId } })).status).toBe("dissolved");
    expect((await m.req<Directory>({ kind: "directory" })).warRooms).toEqual([]);
    m.act({ type: "travel", to: { kind: "warroom", id: allianceId } });
    await m.until(() => toasted(m, "Only members of the two allied Guilds can enter this War Room."), 3000, "closed");
  });

  it("a proposal lapses after 7 days", async () => {
    const old = await h.db.alliance.create({ data: { realmId: Harness.REALM, guildA: "web", guildB: "api", name: "Old News", proposedBy: miraId, createdAt: new Date(Date.now() - 8 * 24 * 3600_000) } });
    w.act({ type: "alliance:answer", allianceId: old.id, accept: true });
    await w.until(() => toasted(w, "That proposal lapsed"), 3000, "lapsed");
    expect((await h.db.alliance.findUniqueOrThrow({ where: { id: old.id } })).status).toBe("proposed");
    expect((await w.req<Directory>({ kind: "directory" })).warRooms).toEqual([]);
  });
});
