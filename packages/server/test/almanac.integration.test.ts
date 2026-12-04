import { CONFIG, type CalendarEvent, type CalendarFeed, type Notify } from "@reporealm/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Harness, type Client, slow } from "./harness.ts";

/**
 * Task 53.4 end to end, on a real database with the fixture organization (Requirement 36.2–36.4
 * and 36.6): personal and Guild events with access from GitHub teams, caps, validation, Guests
 * refused, Guild members notified of changes, read-only items from Claims, milestones, and
 * Blood Moon Hunts, issue webhooks keeping assignees and milestones, and the Google calendar ID.
 */

const DB_URL = process.env.TEST_DATABASE_URL;
const REALM = Harness.REALM;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Where the test's events sit: Monday 7 December 2026, 09:00 UTC. */
const T0 = Date.UTC(2026, 11, 7, 9);
const ISSUE_URL = (n: number) => `https://github.com/crypt-keepers/spellbook-web/issues/${n}`;
const repository = { id: 7001, owner: { id: 9001 } };
const installation = { id: 4242, account: { id: 9001 } };
let delivery = 0;
const d = () => `alm-${++delivery}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function eventually(ok: () => Promise<boolean>, what: string, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await ok())) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(50);
  }
}
/** An event input: one hour from T0 unless overridden. */
const ev = (over: Record<string, unknown> = {}) => ({ scope: "me", kind: "event", title: "Pairing", start: T0, end: T0 + HOUR, allDay: false, remindMinutes: 10, ...over });
const errorOf = async (res: Response) => ((await res.json()) as { error: { code: string; message: string } }).error;
const calendarNotes = (c: Client, from: number) => c.notes.slice(from).filter((n): n is Extract<Notify, { kind: "calendar" }> => n.kind === "calendar");

describe.skipIf(!DB_URL)("The Almanac on the Server (database)", () => {
  const h = new Harness();
  let mira = "";
  let tobias = "";
  let wren = "";
  let pip = "";
  let m: Client;
  let t: Client;
  let w: Client;
  let miraId = "";
  let tobiasId = "";

  const api = (path: string, token: string, method = "GET", body?: unknown) =>
    fetch(`${h.base}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  const feed = async (token: string, from = T0 - DAY, to = T0 + DAY): Promise<CalendarFeed> => {
    const res = await api(`/api/calendar?from=${from}&to=${to}&realm=${REALM}`, token);
    expect(res.status).toBe(200);
    return (await res.json()) as CalendarFeed;
  };
  const create = (token: string, body: unknown) => api(`/api/calendar/events?realm=${REALM}`, token, "POST", body);
  const edit = (token: string, id: string, body: unknown) => api(`/api/calendar/events/${id}?realm=${REALM}`, token, "PATCH", body);
  const remove = (token: string, id: string) => api(`/api/calendar/events/${id}?realm=${REALM}`, token, "DELETE");
  const created = async (token: string, body: unknown): Promise<CalendarEvent> => {
    const res = await create(token, body);
    expect(res.status).toBe(201);
    return (await res.json()) as CalendarEvent;
  };

  beforeAll(async () => {
    await h.start(DB_URL!);
    mira = await h.signIn("mira");
    tobias = await h.signIn("tobias");
    wren = await h.signIn("wren");
    pip = await h.signIn("pip");
    m = h.client(mira);
    t = h.client(tobias);
    w = h.client(wren);
    await m.open();
    await t.open();
    await w.open();
    miraId = m.snapshot!.self.id;
    tobiasId = t.snapshot!.self.id;
  }, slow(30_000));

  afterAll(async () => {
    m?.close();
    t?.close();
    w?.close();
    await h.stop();
  });

  it("personal events: add, list, edit, and delete; only their owner sees them, and nobody is notified", async () => {
    const e = await created(mira, ev({ notes: "Bring tea", link: "https://github.com/crypt-keepers/spellbook-web/pull/7" }));
    expect(e).toMatchObject({ scope: "me", kind: "event", title: "Pairing", notes: "Bring tea", start: T0, end: T0 + HOUR, allDay: false, link: "https://github.com/crypt-keepers/spellbook-web/pull/7", remindMinutes: 10, createdBy: miraId, createdByName: "Mira Vance", canEdit: true });
    expect(e.guildId).toBeUndefined();
    expect((await feed(mira)).events.map((x) => x.id)).toEqual([e.id]);
    // An event overlapping the range's start is in it; one ending as the range starts isn't.
    expect((await feed(mira, T0 + HOUR / 2, T0 + DAY)).events).toHaveLength(1);
    expect((await feed(mira, T0 + HOUR, T0 + DAY)).events).toHaveLength(0);
    // Nobody else sees it, and to them its id is "no such event".
    expect((await feed(tobias)).events).toEqual([]);
    for (const res of [await edit(tobias, e.id, ev({ title: "Mine now" })), await remove(tobias, e.id), await remove(mira, "not-an-id!"), await remove(mira, "c0000000000000000000000000")]) {
      expect(res.status).toBe(404);
      expect((await errorOf(res)).code).toBe("not_found");
    }
    // An edit replaces everything: a deadline has no end, and the notes and link go.
    const changed = await edit(mira, e.id, ev({ kind: "deadline", title: "Ship the lantern fix", end: undefined, remindMinutes: null }));
    expect(changed.status).toBe(200);
    expect(await changed.json()).toMatchObject({ id: e.id, kind: "deadline", title: "Ship the lantern fix", remindMinutes: null, canEdit: true });
    expect(await h.db.calendarEvent.findUniqueOrThrow({ where: { id: e.id } })).toMatchObject({ realmId: REALM, scope: "me", guildSlug: null, ownerId: miraId, kind: "deadline", start: BigInt(T0), end: null, notes: null, link: null, remindMinutes: null });
    expect((await remove(mira, e.id)).status).toBe(200);
    expect((await feed(mira)).events).toEqual([]);
    expect(await h.db.calendarEvent.count()).toBe(0);
    await sleep(200);
    expect([m, t, w].flatMap((c) => calendarNotes(c, 0))).toEqual([]);
  });

  it("a Guild's events are seen by its members only; others can't add to its calendar, see it, or change it", async () => {
    const retro = await created(mira, ev({ scope: "guild", guildId: "web", title: "Retro" }));
    expect(retro).toMatchObject({ scope: "guild", guildId: "web", canEdit: true });
    // Tobias is in Web: he sees it but may not change it.
    expect((await feed(tobias)).events.find((x) => x.id === retro.id)).toMatchObject({ title: "Retro", createdBy: miraId, createdByName: "Mira Vance", canEdit: false });
    // Wren (API) and Pip (no Guild) don't see it; to them it doesn't exist.
    expect((await feed(wren)).events).toEqual([]);
    expect((await feed(pip)).events).toEqual([]);
    for (const res of [await edit(wren, retro.id, ev({ scope: "guild", guildId: "web", title: "Gone" })), await remove(wren, retro.id), await remove(pip, retro.id)]) expect(res.status).toBe(404);
    // Only members add to a Guild's calendar; a secret or unknown Guild gets the same answer.
    for (const [who, guildId] of [
      [wren, "web"],
      [pip, "web"],
      [mira, "night-watch"],
      [mira, "nope"],
    ] as const) {
      const res = await create(who, ev({ scope: "guild", guildId }));
      expect(res.status).toBe(403);
      expect((await errorOf(res)).code).toBe("not_member");
    }
    // Pip has no Guild but keeps a personal calendar.
    await created(pip, ev({ title: "Dentist" }));
    expect((await feed(pip)).events.map((x) => x.title)).toEqual(["Dentist"]);
    expect(await h.db.calendarEvent.count()).toBe(2);
  });

  it("a Guildmaster changes or deletes a member's Guild event; a plain member can't change someone else's", async () => {
    const at = { start: T0 + 2 * HOUR, end: T0 + 2 * HOUR + 15 * 60_000 };
    const standup = await created(tobias, ev({ scope: "guild", guildId: "web", title: "Standup", ...at }));
    expect(standup.canEdit).toBe(true);
    const retro = (await feed(mira)).events.find((x) => x.title === "Retro")!;
    // Mira leads Web.
    expect((await feed(mira)).events.find((x) => x.id === standup.id)?.canEdit).toBe(true);
    const moved = await edit(mira, standup.id, ev({ scope: "guild", guildId: "web", title: "Standup at 11:30", ...at }));
    expect(moved.status).toBe(200);
    expect(await moved.json()).toMatchObject({ title: "Standup at 11:30", createdBy: tobiasId, createdByName: "Tobias Hale", canEdit: true });
    // Only its creator takes it off the Web calendar.
    const off = await edit(mira, standup.id, ev({ title: "Standup", ...at }));
    expect(off.status).toBe(403);
    expect((await errorOf(off)).code).toBe("not_creator");
    // Tobias may look at Mira's event but not change or delete it.
    for (const res of [await edit(tobias, retro.id, ev({ scope: "guild", guildId: "web", title: "Retro?" })), await remove(tobias, retro.id)]) {
      expect(res.status).toBe(403);
      expect((await errorOf(res)).code).toBe("not_allowed");
    }
    expect((await h.db.calendarEvent.findUniqueOrThrow({ where: { id: retro.id } })).title).toBe("Retro");
    // Tobias moves his own event to API, where he is a member: Wren sees it now, Mira doesn't.
    expect((await edit(tobias, standup.id, ev({ scope: "guild", guildId: "api", title: "Standup", ...at }))).status).toBe(200);
    expect((await feed(wren)).events.find((x) => x.id === standup.id)).toMatchObject({ guildId: "api", canEdit: true });
    expect((await feed(mira)).events.map((x) => x.id)).not.toContain(standup.id);
    // Never to a Guild he isn't in.
    expect((await edit(tobias, standup.id, ev({ scope: "guild", guildId: "night-watch", ...at }))).status).toBe(403);
    // Wren leads API: she deletes it.
    expect((await remove(wren, standup.id)).status).toBe(200);
    expect(await h.db.calendarEvent.findUnique({ where: { id: standup.id } })).toBeNull();
  });

  it("a Guild event added, changed, moved, or removed notifies that Guild's online members, and only them", async () => {
    // Let notifications from the previous test arrive first.
    await sleep(300);
    const from = { m: m.notes.length, t: t.notes.length, w: w.notes.length };
    const demo = await created(mira, ev({ scope: "guild", guildId: "web", title: "Demo day" }));
    await t.until(() => calendarNotes(t, from.t).length === 1, 3000, "Tobias told");
    expect(calendarNotes(t, from.t)[0]).toEqual({ kind: "calendar", guildId: "web", text: "Mira Vance added “Demo day” to the Web calendar" });
    // Mira's own other tabs refetch too.
    await m.until(() => calendarNotes(m, from.m).length === 1, 3000, "Mira told");
    await edit(mira, demo.id, ev({ scope: "guild", guildId: "web", title: "Demo day!" }));
    await t.until(() => calendarNotes(t, from.t).length === 2, 3000, "changed");
    expect(calendarNotes(t, from.t)[1]!.text).toBe("Mira Vance changed “Demo day!” on the Web calendar");
    await remove(mira, demo.id);
    await t.until(() => calendarNotes(t, from.t).length === 3, 3000, "removed");
    expect(calendarNotes(t, from.t)[2]!.text).toBe("Mira Vance removed “Demo day!” from the Web calendar");
    // Moving an event tells the Guild it left and the Guild it joined.
    const sync = await created(tobias, ev({ scope: "guild", guildId: "web", title: "Sync" }));
    await edit(tobias, sync.id, ev({ scope: "guild", guildId: "api", title: "Sync" }));
    await w.until(() => calendarNotes(w, from.w).length === 1, 3000, "Wren told");
    expect(calendarNotes(w, from.w)[0]).toEqual({ kind: "calendar", guildId: "api", text: "Tobias Hale added “Sync” to the API calendar" });
    await m.until(() => calendarNotes(m, from.m).some((n) => n.text === "Tobias Hale removed “Sync” from the Web calendar"), 3000, "Web told");
    await remove(tobias, sync.id);
    // Personal events tell nobody; Wren heard nothing of Web's calendar.
    const mine = await created(mira, ev({ title: "Personal" }));
    await remove(mira, mine.id);
    await sleep(300);
    expect(calendarNotes(w, from.w).map((n) => n.guildId)).toEqual(["api", "api"]);
    expect(calendarNotes(t, from.t)).toHaveLength(7);
    expect(calendarNotes(m, from.m).every((n) => n.guildId === "web")).toBe(true);
  });

  it("refuses invalid bodies, ranges, and parameters with 400 and changes nothing", async () => {
    const before = await h.db.calendarEvent.count();
    const bad = [
      ev({ link: "http://example.com/doc" }),
      ev({ link: "javascript:alert(1)" }),
      ev({ end: T0 - HOUR }),
      ev({ end: T0 + 15 * DAY }),
      ev({ kind: "deadline" }),
      ev({ scope: "guild" }),
      ev({ guildId: "web" }),
      ev({ title: "   " }),
      ev({ title: "x".repeat(121) }),
      ev({ notes: "n".repeat(1001) }),
      ev({ start: 1 }),
      ev({ start: "tomorrow" }),
      ev({ remindMinutes: -5 }),
      ev({ ownerId: tobiasId }),
    ];
    for (const body of bad) {
      const res = await create(mira, body);
      expect(res.status, JSON.stringify(body).slice(0, 120)).toBe(400);
      expect((await errorOf(res)).code).toBe("invalid_payload");
    }
    const keep = await created(mira, ev({ title: "Keep" }));
    expect((await edit(mira, keep.id, ev({ title: "Keep", link: "http://x.test" }))).status).toBe(400);
    expect((await h.db.calendarEvent.findUniqueOrThrow({ where: { id: keep.id } })).link).toBeNull();
    for (const q of [`from=${T0}&to=${T0 + 63 * DAY}`, `from=${T0}&to=${T0}`, `from=${T0 + DAY}&to=${T0}`, `from=soon&to=${T0}`, `to=${T0}`, `from=${T0}&to=${T0 + DAY}&realm=demo`, `from=${T0}&from=${T0 + 1}&to=${T0 + DAY}`]) {
      const res = await api(`/api/calendar?${q}${q.includes("realm=") ? "" : `&realm=${REALM}`}`, mira);
      expect(res.status, q).toBe(400);
      expect((await errorOf(res)).code).toBe("invalid_payload");
    }
    expect((await api(`/api/calendar/events?realm=bogus`, mira, "POST", ev())).status).toBe(400);
    expect((await remove(mira, keep.id)).status).toBe(200);
    expect(await h.db.calendarEvent.count()).toBe(before);
  });

  it("refuses Guests (403) and requests without a session (401); a Realm the Player isn't in is 404", async () => {
    const guest = ((await (await fetch(`${h.base}/auth/guest`, { method: "POST" })).json()) as { token: string }).token;
    for (const res of [await api(`/api/calendar?from=${T0}&to=${T0 + DAY}`, guest), await create(guest, ev()), await remove(guest, "c0000000000000000000000000"), await api("/api/calendar/google", guest, "PUT", { calendarId: null })]) {
      expect(res.status).toBe(403);
      expect((await errorOf(res)).code).toBe("guest_forbidden");
    }
    expect((await fetch(`${h.base}/api/calendar?from=${T0}&to=${T0 + DAY}`)).status).toBe(401);
    for (const res of [await api(`/api/calendar?from=${T0}&to=${T0 + DAY}&realm=gh-424242`, mira), await api(`/api/calendar/events?realm=gh-424242`, mira, "POST", ev())]) {
      expect(res.status).toBe(404);
      expect((await errorOf(res)).code).toBe("unknown_realm");
    }
    // An event's id with another Realm named is no such event.
    const e = await created(mira, ev({ title: "Here" }));
    expect((await api(`/api/calendar/events/${e.id}?realm=gh-424242`, mira, "DELETE")).status).toBe(404);
    // Without ?realm=, the Player's only Realm.
    expect((await api(`/api/calendar?from=${T0}&to=${T0 + DAY}`, mira)).status).toBe(200);
    expect((await api(`/api/calendar/events/${e.id}`, mira, "DELETE")).status).toBe(200);
    // Browsers may send PUT from the Client's origin.
    const pre = await fetch(`${h.base}/api/calendar/google`, { method: "OPTIONS", headers: { origin: "http://client.test", "access-control-request-method": "PUT", "access-control-request-headers": "authorization,content-type" } });
    expect(pre.headers.get("access-control-allow-methods")).toContain("PUT");
  });

  it("keeps at most 500 events per Player and 2,000 per Guild, with a clear 409", async () => {
    const pipId = (await h.db.player.findFirstOrThrow({ where: { login: "pip" } })).id;
    const wrenId = (await h.db.player.findFirstOrThrow({ where: { login: "wren" } })).id;
    const seed = (n: number, row: { scope: string; ownerId: string; guildSlug?: string }) =>
      h.db.calendarEvent.createMany({ data: Array.from({ length: n }, (_, k) => ({ realmId: REALM, kind: "event", title: `Seed ${k}`, start: BigInt(Date.UTC(2099, 0, 1) + k), allDay: false, ...row })) });
    try {
      await seed(500 - (await h.db.calendarEvent.count({ where: { ownerId: pipId } })), { scope: "me", ownerId: pipId });
      const full = await create(pip, ev({ title: "One too many" }));
      expect(full.status).toBe(409);
      expect(await errorOf(full)).toEqual({ code: "calendar_full", message: "You already have 500 events in the Almanac, the most RepoRealm keeps for one Player. Delete some to add more." });
      expect(await h.db.calendarEvent.count({ where: { ownerId: pipId } })).toBe(500);
      // API's calendar is full: nobody adds to it or moves an event into it; Web still takes events.
      await seed(2000, { scope: "guild", guildSlug: "api", ownerId: wrenId });
      const res = await create(tobias, ev({ scope: "guild", guildId: "api", title: "Planning" }));
      expect(res.status).toBe(409);
      expect((await errorOf(res)).message).toBe("The API calendar already has 2,000 events, the most RepoRealm keeps for one Guild. Delete some to add more.");
      const web = await created(tobias, ev({ scope: "guild", guildId: "web", title: "Planning" }));
      expect((await edit(tobias, web.id, ev({ scope: "guild", guildId: "api", title: "Planning" }))).status).toBe(409);
      expect((await h.db.calendarEvent.findUniqueOrThrow({ where: { id: web.id } })).guildSlug).toBe("web");
      await remove(tobias, web.id);
    } finally {
      await h.db.calendarEvent.deleteMany({ where: { title: { startsWith: "Seed " } } });
    }
  });

  it("items: Mira's milestone deadline, a Claim with its expiry, and her Guild's running hunt, in repositories and Guilds she belongs to", async () => {
    const fixture = (repo: string, n: number) => h.gh.org.repos.find((r) => r.name === repo)!.issues.find((i) => i.number === n)!;
    const due = fixture("spellbook-web", 12).milestone!.dueOn!;
    const around = (token: string, at: number) => feed(token, at - DAY, at + DAY);
    // The issue import runs as the Realm loads.
    await eventually(async () => (await around(mira, due)).items.length > 0, "Mira's milestone");
    expect((await around(mira, due)).items).toEqual([{ id: "milestone:spellbook-web#12", source: "milestone", title: "Kiroween launch due: #12 Lantern flickers in Safari", at: due, repo: "spellbook-web", url: ISSUE_URL(12) }]);
    // Tobias reads spellbook-web but isn't assigned. grimoire-api #4 names Mira too, but she can't read it.
    expect((await around(tobias, due)).items).toEqual([]);
    const apiDue = fixture("grimoire-api", 4).milestone!.dueOn!;
    expect((await around(mira, apiDue)).items).toEqual([]);
    expect((await around(wren, apiDue)).items.map((i) => i.title)).toEqual(["API v2 due: #4 Rate limit returns 500"]);

    // Mira claims Gremlin #15: the Claim expires 30 minutes after its last activity.
    await m.goto("crypt:spellbook-web", { type: "travel", to: { kind: "crypt", id: "spellbook-web" } });
    await m.until(() => !!m.entity("gremlin:spellbook-web#15"), 5000, "Gremlin #15");
    m.act({ type: "claim", id: "gremlin:spellbook-web#15" });
    await eventually(async () => !!(await h.db.issue.findFirst({ where: { repoId: 7001, number: 15, claimantId: miraId } })), "the Claim stored");
    const claimedAt = (await h.db.issue.findFirstOrThrow({ where: { repoId: 7001, number: 15 } })).claimedAt!.getTime();
    const now = Date.now();
    expect((await feed(mira, now - HOUR, now + HOUR)).items).toEqual([{ id: "claim:gremlin:spellbook-web#15", source: "claim", title: "Claim expires: #15 Cauldron button has no focus ring", at: claimedAt + CONFIG.claimTimeoutMs, repo: "spellbook-web", url: ISSUE_URL(15) }]);
    expect((await feed(tobias, now - HOUR, now + HOUR)).items).toEqual([]);

    // Mira calls a 15-minute Blood Moon Hunt for Web: it ends 15 minutes on, for Web's members.
    const t0 = Date.now();
    m.act({ type: "hunt:start", minutes: 15 });
    await m.until(() => !!m.last("hunt")?.hunt, 3000, "hunt");
    const t1 = Date.now();
    const huntOf = async (token: string) => (await feed(token, t0, t0 + HOUR)).items.find((i) => i.source === "hunt");
    const hunt = await huntOf(mira);
    expect(hunt).toEqual({ id: "hunt:web", source: "hunt", title: "Blood Moon Hunt ends", at: expect.any(Number), detail: "Web" });
    expect(hunt!.at).toBeGreaterThanOrEqual(t0 + 15 * 60_000 - 1500);
    expect(hunt!.at).toBeLessThanOrEqual(t1 + 15 * 60_000 + 1500);
    expect(await huntOf(tobias)).toMatchObject({ id: "hunt:web" });
    expect(await huntOf(wren)).toBeUndefined();
    m.act({ type: "hunt:end" });
    await m.until(() => m.last("hunt")?.hunt === null, 3000, "hunt ended");
    expect(await huntOf(mira)).toBeUndefined();
  });

  it("issue webhooks keep assignees and the milestone: a new due date moves the deadline, unassigning removes it", async () => {
    const issue = (second: number, extra: Record<string, unknown>) => ({
      action: "edited",
      issue: { number: 12, title: "Lantern flickers in Safari", state: "open", labels: [{ name: "bug" }, { name: "area:src/components" }], body: "", html_url: ISSUE_URL(12), updated_at: new Date(Date.UTC(2026, 10, 28, 0, 0, second)).toISOString(), ...extra },
      repository,
      installation,
      sender: { login: "mira" },
    });
    const due = Date.UTC(2026, 11, 11, 8);
    const milestone = (dueOn: number | null) => ({ id: 77, number: 3, title: "Kiroween launch", state: "open", due_on: dueOn === null ? null : new Date(dueOn).toISOString() });
    const deadlines = async () => (await feed(mira, due - DAY, due + DAY)).items.filter((i) => i.source === "milestone");
    expect((await h.webhook("issues", issue(1, { assignees: [{ login: "Mira", id: 101 }], milestone: milestone(due) }), d())).status).toBe(202);
    await eventually(async () => (await deadlines()).length === 1, "the moved deadline");
    expect((await deadlines())[0]).toMatchObject({ id: "milestone:spellbook-web#12", at: due });
    expect(await h.db.issue.findFirstOrThrow({ where: { repoId: 7001, number: 12 } })).toMatchObject({ assignees: ["Mira"], milestoneTitle: "Kiroween launch", milestoneDueOn: BigInt(due) });
    // A milestone without a due date is no deadline.
    expect((await h.webhook("issues", issue(2, { assignees: [{ login: "mira" }], milestone: milestone(null) }), d())).status).toBe(202);
    await eventually(async () => (await h.db.issue.findFirstOrThrow({ where: { repoId: 7001, number: 12 } })).milestoneDueOn === null, "no due date");
    expect(await deadlines()).toEqual([]);
    // Due again, then unassigned: gone, and the Gremlin is still there.
    await h.webhook("issues", issue(3, { assignees: [{ login: "mira" }], milestone: milestone(due) }), d());
    await eventually(async () => (await deadlines()).length === 1, "due again");
    await h.webhook("issues", issue(4, { assignees: [], milestone: milestone(due) }), d());
    await eventually(async () => (await deadlines()).length === 0, "unassigned");
    expect(m.entity("gremlin:spellbook-web#12")).toBeDefined();
    // A malformed milestone is refused like any bad payload.
    expect((await h.webhook("issues", issue(5, { milestone: { due_on: "soon" } }), d())).status).toBe(400);
  });

  it("keeps the ID of the Player's RepoRealm Google calendar in their settings, and only a valid one", async () => {
    m.act({ type: "settings", leaderboard: true });
    await eventually(async () => ((await h.db.player.findUniqueOrThrow({ where: { id: miraId } })).settings as { leaderboard?: boolean }).leaderboard === true, "another setting");
    expect((await feed(mira)).googleCalendarId).toBeNull();
    const calendarId = "c_0123abcd@group.calendar.google.com";
    const res = await api("/api/calendar/google", mira, "PUT", { calendarId });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, googleCalendarId: calendarId });
    expect((await feed(mira)).googleCalendarId).toBe(calendarId);
    expect((await h.db.player.findUniqueOrThrow({ where: { id: miraId } })).settings).toEqual({ leaderboard: true, googleCalendarId: calendarId });
    expect((await feed(tobias)).googleCalendarId).toBeNull();
    for (const body of [{ calendarId: "mira@gmail.com" }, { calendarId: `${"x".repeat(201)}@group.calendar.google.com` }, { calendarId, token: "ya29.secret" }, {}]) {
      expect((await api("/api/calendar/google", mira, "PUT", body)).status).toBe(400);
    }
    expect((await feed(mira)).googleCalendarId).toBe(calendarId);
    expect((await api("/api/calendar/google", mira, "PUT", { calendarId: null })).status).toBe(200);
    expect((await feed(mira)).googleCalendarId).toBeNull();
    expect((await h.db.player.findUniqueOrThrow({ where: { id: miraId } })).settings).toEqual({ leaderboard: true });
  });
});
