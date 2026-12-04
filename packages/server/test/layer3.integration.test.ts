import type { Entity } from "@reporealm/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Harness, type Client, slow } from "./harness.ts";

/**
 * Layer 3 end to end (task 26), on a real database with the fixture organization:
 * issue webhooks → Gremlins; PR runs → Merge_Lich damage and defeat → XP and a trophy;
 * check suites as a fallback; two Players from different Guilds meet in the Tavern, swap
 * cards, and high-five together; chat history; invites; a knock at a `knock` Foyer; Roll
 * the Dice; a Blood_Moon_Hunt; and state that survives a restart.
 */

const DB_URL = process.env.TEST_DATABASE_URL;
const WEB = "crypt:spellbook-web";
const ISSUE_URL = (n: number) => `https://github.com/crypt-keepers/spellbook-web/issues/${n}`;
const repo = { id: 7001, owner: { id: 9001 } };
const installation = { id: 4242, account: { id: 9001 } };
let delivery = 0;
const d = () => `d-${++delivery}`;

const issue = (n: number, state: "open" | "closed", updated: number, labels: string[] = []) => ({
  number: n,
  title: `Issue ${n}`,
  state,
  labels: labels.map((name) => ({ name })),
  body: "",
  html_url: ISSUE_URL(n),
  updated_at: new Date(Date.UTC(2026, 10, 25, 0, 0, updated)).toISOString(),
  ...(state === "closed" ? { closed_at: new Date(Date.UTC(2026, 10, 25, 0, 0, updated)).toISOString() } : {}),
});
const pull = (n: number, state: "open" | "closed", updated: number) => ({
  number: n,
  title: `Midnight checkout ${n}`,
  state,
  merged: false,
  base: { ref: "main" },
  head: { sha: "c".repeat(40) },
  html_url: `https://github.com/crypt-keepers/spellbook-web/pull/${n}`,
  updated_at: new Date(Date.UTC(2026, 10, 25, 1, 0, updated)).toISOString(),
});
let runN = 0;
const prRun = (pr: number, failing: string[]) => ({
  repo: "crypt-keepers/spellbook-web",
  runId: `pr-run-${String(++runN).padStart(3, "0")}`,
  commitSha: "d".repeat(40),
  prNumber: pr,
  runAt: 1_800_000_000_000 + runN,
  testFiles: ["src/a.test.ts"],
  results: ["src/a.test.ts > one", "src/a.test.ts > two", "src/a.test.ts > three"].map((testId) => ({ testId, testFile: "src/a.test.ts", status: failing.includes(testId) ? "fail" : "pass" })),
});
const lich = (c: Client) => c.entities().find((e) => e.kind === "lich") as (Entity & { hp: number; maxHp: number; pr: number }) | undefined;

describe.skipIf(!DB_URL)("Layer 3: Gremlins, the Merge Lich, XP, and the social world (database)", () => {
  const h = new Harness();
  let mira = "";
  let wren = "";
  let token = "";
  let m: Client;
  let w: Client;

  beforeAll(async () => {
    await h.start(DB_URL!);
    mira = await h.signIn("mira");
    wren = await h.signIn("wren");
    token = await h.repoToken(mira);
    m = h.client(mira);
    await m.open();
    await m.goto(WEB, { type: "travel", to: { kind: "crypt", id: "spellbook-web" } });
  }, slow(30_000));

  afterAll(async () => {
    m?.close();
    w?.close();
    await h.stop();
  });

  it("imports open issues as Gremlins in the Rooms they name, with links to GitHub", async () => {
    await m.until(() => !!m.entity("gremlin:spellbook-web#12") && !!m.entity("gremlin:spellbook-web#15"), 5000, "imported Gremlins");
    const g12 = m.entity("gremlin:spellbook-web#12") as Entity & { room: string; url: string };
    const g15 = m.entity("gremlin:spellbook-web#15") as Entity & { room: string };
    expect(g12.room).toBe("src/components"); // an `area:` label
    expect(g15.room).toBe("src/components"); // a path in the body
    expect(g12.url).toBe(ISSUE_URL(12));
  });

  it("issue webhooks: opened raises a Gremlin, reordered and repeated events don't change the result", async () => {
    expect((await h.webhook("issues", { action: "opened", issue: issue(20, "open", 10, ["area:src/lib"]), repository: repo, installation, sender: { login: "wren" } }, d())).status).toBe(202);
    await m.until(() => !!m.entity("gremlin:spellbook-web#20"), 3000, "Gremlin #20");
    expect((m.entity("gremlin:spellbook-web#20") as Entity & { room: string }).room).toBe("src/lib");
    // An older "closed" arriving late is ignored (Requirement 7.3).
    await h.webhook("issues", { action: "closed", issue: issue(20, "closed", 5), repository: repo, installation, sender: { login: "wren" } }, d());
    await new Promise((r) => setTimeout(r, 400));
    expect(m.entity("gremlin:spellbook-web#20")).toBeDefined();
  });

  it("closing a claimed issue defeats its Gremlin and pays the closer 40 XP, once", async () => {
    const xp0 = m.snapshot!.self.xp;
    m.act({ type: "claim", id: "gremlin:spellbook-web#20" });
    await m.until(() => (m.entity("gremlin:spellbook-web#20") as { claimant?: string } | undefined)?.claimant !== undefined, 3000, "claim");
    const closed = { action: "closed", issue: issue(20, "closed", 20), repository: repo, installation, sender: { login: "mira" } };
    await h.webhook("issues", closed, d());
    await m.until(() => !m.entity("gremlin:spellbook-web#20"), 3000, "defeat");
    await m.until(() => m.notes.some((n) => n.kind === "self" && n.xp === xp0 + 40), 3000, "XP");
    // The same event again, as a new delivery: no second award (Requirement 10.3).
    await h.webhook("issues", closed, d());
    await new Promise((r) => setTimeout(r, 400));
    expect(await h.db.xpEvent.count({ where: { eventKey: { startsWith: "gremlin:" } } })).toBe(1);
  });

  it("a failing pull request summons the Merge Lich; fixes damage it, pay XP, and open the Vault with a trophy", async () => {
    await h.webhook("pull_request", { action: "opened", pull_request: pull(42, "open", 1), repository: repo, installation }, d());
    expect((await h.post("/api/test-runs", token, prRun(42, ["src/a.test.ts > one", "src/a.test.ts > two", "src/a.test.ts > three"]))).status).toBe(202);
    await m.until(() => lich(m)?.hp === 3, 3000, "Lich summoned");
    expect(m.mirror!.vaultOpen).toBe(false);
    expect(m.entities().some((e) => e.kind === "ghost")).toBe(false); // PR runs never haunt main
    const xp0 = m.notes.filter((n) => n.kind === "self" && n.xp !== undefined).at(-1);
    await h.post("/api/test-runs", token, prRun(42, ["src/a.test.ts > three"]));
    await m.until(() => lich(m)?.hp === 1, 3000, "damage");
    await m.until(() => m.notes.some((n) => n.kind === "toast" && n.text.startsWith("+30 XP")), 3000, "damage XP");
    void xp0;
    await h.post("/api/test-runs", token, prRun(42, []));
    await m.until(() => !lich(m) && m.mirror!.vaultOpen, 3000, "Vault opens");
    expect(await h.db.trophy.count({ where: { guildSlug: "web" } })).toBe(1);
    const notices = await m.req<{ text: string }[]>({ kind: "notices" });
    expect(notices.some((n) => /defeated the Merge Lich of spellbook-web PR #42/.test(n.text))).toBe(true);
  });

  it("without Test_Runs, failed check runs set the Lich's HP; closing the PR dismisses it without a trophy", async () => {
    h.gh.org.repos.find((r) => r.id === 7001)!.checks[901] = 2;
    await h.webhook("pull_request", { action: "opened", pull_request: pull(43, "open", 1), repository: repo, installation }, d());
    await h.webhook("check_suite", { action: "completed", check_suite: { id: 901, pull_requests: [{ number: 43 }] }, repository: repo, installation }, d());
    await m.until(() => lich(m)?.pr === 43 && lich(m)?.hp === 2, 3000, "fallback Lich");
    await h.webhook("pull_request", { action: "closed", pull_request: pull(43, "closed", 9), repository: repo, installation }, d());
    await m.until(() => !lich(m), 3000, "dismissed");
    expect(await h.db.trophy.count()).toBe(1);
  });

  it("two Players from different Guilds meet in the Tavern, see each other's cards, and high-five together", async () => {
    w = h.client(wren);
    await w.open();
    expect(w.area).toBe("hall:api");
    await m.goto("tavern:gh-9001", { type: "travel", to: { kind: "tavern", id: "home" } });
    await w.goto("tavern:gh-9001", { type: "travel", to: { kind: "tavern", id: "home" } });
    m.act({ type: "debug:teleport", x: 4.5, y: 4.5 });
    w.act({ type: "debug:teleport", x: 5.5, y: 4.5 });
    await m.until(() => m.notes.some((n) => n.kind === "encounter" && n.encounter?.name === "Wren Okoro"), 9000, "encounter for Mira");
    await w.until(() => w.notes.some((n) => n.kind === "encounter" && n.encounter?.name === "Mira Vance"), 9000, "encounter for Wren");
    const card = await w.req<{ name: string; guildName: string; guildmaster: boolean; timeZone?: string }>({ kind: "card", id: m.snapshot!.self.id });
    expect(card).toMatchObject({ name: "Mira Vance", guildName: "Web", guildmaster: true });
    m.act({ type: "highfive", id: w.snapshot!.self.id });
    w.act({ type: "highfive", id: m.snapshot!.self.id });
    await m.until(() => m.notes.some((n) => n.kind === "toast" && /Double high-five/.test(n.text)), 3000, "joint high-five");
  });

  it("chat goes to the channel, is stored, and comes back as history", async () => {
    m.act({ type: "chat", body: "Lich watch party at the feast table?" });
    await w.until(() => w.notes.some((n) => n.kind === "chat" && n.body === "Lich watch party at the feast table?"), 3000, "chat");
    expect(await h.db.chatMessage.count({ where: { channel: "#tavern" } })).toBe(1);
    w.close();
    w = h.client(wren);
    await w.open();
    // Reconnecting inside the grace period resumes in the Tavern; leaving and coming back sends the history.
    await w.goto("hall:api", { type: "travel", to: { kind: "hall", id: "home" } });
    await w.goto("tavern:gh-9001", { type: "travel", to: { kind: "tavern", id: "home" } });
    await w.until(() => w.notes.some((n) => n.kind === "history" && n.channel === "#tavern" && n.lines.some((l) => l.body.startsWith("Lich watch party"))), 3000, "history");
    // Rate limit: a burst beyond 5 messages in 10 s is refused.
    for (let k = 0; k < 7; k++) m.act({ type: "chat", body: `spam ${k}` });
    await m.until(() => m.notes.some((n) => n.kind === "toast" && /Slow down/.test(n.text)), 3000, "rate limit");
  });

  it("an invite brings someone beside you; a knock at a `knock` Foyer lets a visitor in when a member accepts", async () => {
    await m.goto("hall:web", { type: "travel", to: { kind: "hall", id: "home" } });
    m.act({ type: "invite", id: w.snapshot!.self.id });
    await w.until(() => w.last("card")?.card?.kind === "invite", 3000, "invite");
    w.act({ type: "card:answer", cardId: w.last("card")!.card!.id, accept: true });
    await w.until(() => w.area === "hall:web", 3000, "joined Mira");
    expect(w.snapshot!.visitor).toBe(true);

    // Wren (Guildmaster of API) sets the API Foyer to knock.
    expect((await h.post("/api/guilds/api/settings", wren, { realm: "gh-9001", foyer: "knock" }, "PATCH")).status).toBe(200);
    expect((await h.post("/api/guilds/api/settings", mira, { realm: "gh-9001", foyer: "open" }, "PATCH")).status).toBe(403);
    m.act({ type: "travel", to: { kind: "hall", id: "api" }, visitor: true });
    await w.until(() => w.last("card")?.card?.kind === "knock", 5000, "knock prompt");
    w.act({ type: "card:answer", cardId: w.last("card")!.card!.id, accept: true });
    await m.until(() => m.area === "hall:api", 3000, "admitted");
    expect(m.snapshot!.visitor).toBe(true);
  });

  it("the Forest offers open work; Roll the Dice and Vanquish claim it for everyone", async () => {
    await m.goto("hall:web", { type: "travel", to: { kind: "hall", id: "home" } });
    await m.goto("forest:web", { type: "travel", to: { kind: "forest", id: "home" } });
    const creatures = m.entities().filter((e) => e.kind === "creature").map((e) => (e as Entity & { itemKey: string }).itemKey);
    expect(creatures).toContain("issue:spellbook-web#15"); // `good first issue`
    expect(creatures).not.toContain("issue:spellbook-web#12"); // no open label
    const pick = await m.req<{ itemKey: string } | null>({ kind: "dice" });
    expect(pick?.itemKey).toBe("issue:spellbook-web#15");
    m.act({ type: "vanquish", itemKey: "issue:spellbook-web#15" });
    await m.until(() => !m.entity("creature:issue:spellbook-web#15"), 3000, "creature claimed");
    const row = await h.db.issue.findFirstOrThrow({ where: { number: 15 } });
    expect(row.claimantId).toBeTruthy();
  });

  it("a Guildmaster starts and ends a Blood Moon Hunt, and its result goes on the notice board", async () => {
    m.act({ type: "hunt:start", minutes: 15 });
    await m.until(() => !!m.last("hunt")?.hunt, 3000, "hunt");
    m.act({ type: "hunt:end" });
    await m.until(() => m.last("hunt")?.hunt === null, 3000, "hunt ended");
    // The notice is recorded through the Event_Queue first, so poll for it.
    let found = false;
    for (let k = 0; k < 20 && !found; k++) {
      found = (await m.req<{ text: string }[]>({ kind: "notices" })).some((n) => /Blood Moon Hunt/.test(n.text));
      if (!found) await new Promise((r) => setTimeout(r, 100));
    }
    expect(found).toBe(true);
  });

  it("XP, trophies, and chat survive a restart", async () => {
    const xp = Number((await h.db.xpEvent.aggregate({ _sum: { amount: true }, where: { playerId: m.snapshot!.self.id } }))._sum.amount);
    expect(xp).toBe(85); // 40 for the Gremlin + 15 × 3 points of Lich damage (2, then 1)
    m.close();
    w.close();
    await h.shutdown();
    await h.boot();
    m = h.client(mira);
    await m.open();
    await m.goto("hall:web", { type: "travel", to: { kind: "hall", id: "home" } });
    expect(m.snapshot!.self.xp).toBe(85);
    expect(m.snapshot!.trophies).toEqual(["Lich Slayer · spellbook-web #42"]);
  });
});
