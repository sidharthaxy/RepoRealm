import express, { type Request, type Response, type Router } from "express";
import { rateLimit } from "express-rate-limit";
import type { Logger } from "pino";
import { z } from "zod";
import {
  CALENDAR_LIMITS,
  CalendarEventInputSchema,
  CalendarRangeSchema,
  canAddCalendarEvent,
  canEditCalendarEvent,
  canSeeCalendarEvent,
  GoogleCalendarIdSchema,
  type AccessFacts,
  type CalendarAccessTarget,
  type CalendarEvent,
  type CalendarEventInput,
  type CalendarFeed,
  type CalendarKind,
} from "@reporealm/shared";
import { issuesOf } from "@reporealm/shared/schemas";
import type { TokenService } from "../auth/tokens.ts";
import type { Db } from "../db.ts";
import { HttpError, type Tx } from "../realms/RealmHost.ts";
import type { Realms } from "../realms/Realms.ts";
import { handleError, parseBody, requireSession, sendError, type SessionRequest } from "./util.ts";

/**
 * The Almanac's REST API (Requirement 36): a Player's calendar feed, their personal and Guild
 * events, and the ID of the Google calendar RepoRealm syncs to. Session auth, never Guests,
 * rate-limited. Who sees and changes what is decided by access.ts from GitHub team membership.
 * The Realm is `?realm=` (or the Player's only Realm); an event's own Realm for edits. Calendar
 * writes don't touch enemies, so they run here in one transaction, then tell the Guild's online
 * members through the Realm's runtime.
 */

const RealmQuerySchema = z.object({ realm: z.string().regex(/^gh-\d{1,15}$/).optional() });
/** Event ids are cuids; any other id is simply not found. */
const EVENT_ID = /^[a-z0-9]{1,64}$/;
const KINDS: ReadonlySet<string> = new Set(["event", "deadline", "reminder"]);
const OWNER = { owner: { select: { name: true, login: true } } } as const;

/** Who is asking, in one Realm: their Guilds (GitHub teams) as access facts. */
interface Viewer {
  playerId: string;
  realmId: string;
  name: string;
  login: string;
  settings: unknown;
  facts: AccessFacts;
  /** Guilds whose GitHub team they maintain. */
  guildmasterOf: ReadonlySet<string>;
  guildNames: ReadonlyMap<string, string>;
}

type EventRow = {
  id: string;
  realmId: string;
  scope: string;
  guildSlug: string | null;
  ownerId: string;
  kind: string;
  title: string;
  notes: string | null;
  start: bigint;
  end: bigint | null;
  allDay: boolean;
  link: string | null;
  remindMinutes: number | null;
  updatedAt: Date;
  owner: { name: string | null; login: string };
};

const notFound = () => new HttpError(404, "not_found", "No such event.");

/** The Player as a member of an installed Realm, or null when they aren't one. */
async function viewerIn(db: Db, playerId: string, realmId: string, readable: readonly string[] = []): Promise<Viewer | null> {
  const [member, player, guilds] = await Promise.all([
    db.orgMember.findUnique({ where: { realmId_playerId: { realmId, playerId } }, select: { realm: { select: { installationId: true } } } }),
    db.player.findUnique({ where: { id: playerId }, select: { name: true, login: true, settings: true } }),
    db.guildMember.findMany({ where: { playerId, guild: { realmId } }, select: { role: true, guild: { select: { slug: true, name: true } } } }),
  ]);
  if (!member?.realm.installationId || !player) return null;
  return {
    playerId,
    realmId,
    name: player.name || player.login,
    login: player.login,
    settings: player.settings,
    facts: { isGuest: false, realmIsDemo: false, realmMember: true, guildsOf: new Set(guilds.map((g) => g.guild.slug)), readableRepos: new Set(readable), foyer: {}, admittedByKnock: new Set() },
    guildmasterOf: new Set(guilds.filter((g) => g.role === "maintainer").map((g) => g.guild.slug)),
    guildNames: new Map(guilds.map((g) => [g.guild.slug, g.guild.name])),
  };
}

/** The Realm a feed or a new event is for: `?realm=`, else the Player's only Realm. */
async function realmFor(db: Db, playerId: string, requested: string | undefined): Promise<string> {
  const rows = await db.orgMember.findMany({ where: { playerId, realm: { installationId: { not: null } }, ...(requested ? { realmId: requested } : {}) }, select: { realmId: true }, take: 2 });
  if (rows.length === 0) throw new HttpError(404, "unknown_realm", "That Realm isn't available.");
  if (rows.length > 1) throw new HttpError(400, "realm_required", "You belong to more than one Realm: name it with ?realm=.");
  return rows[0]!.realmId;
}

/** The viewer in the Realm of event `id`. An event they can't see is 404 like a missing one, so ids reveal nothing. */
async function viewerOfEvent(db: Db, playerId: string, id: string, requested: string | undefined): Promise<Viewer> {
  const row = EVENT_ID.test(id) ? await db.calendarEvent.findUnique({ where: { id }, select: { realmId: true } }) : null;
  const v = row && (!requested || requested === row.realmId) ? await viewerIn(db, playerId, row.realmId) : null;
  if (!v) throw notFound();
  return v;
}

function targetOf(row: Pick<EventRow, "scope" | "guildSlug" | "ownerId">): CalendarAccessTarget {
  return { scope: row.scope === "guild" ? "guild" : "me", guildId: row.guildSlug, ownerId: row.ownerId };
}

/** An event the viewer may change: 404 when they can't see it, 403 when they may only look. */
function editable(row: EventRow | null, v: Viewer): EventRow {
  if (!row || row.realmId !== v.realmId || !canSeeCalendarEvent(v.facts, v.playerId, targetOf(row))) throw notFound();
  if (!canEditCalendarEvent(v.facts, v.playerId, v.guildmasterOf, targetOf(row))) throw new HttpError(403, "not_allowed", "Only the event's creator or a Guildmaster of its Guild can change or delete it.");
  return row;
}

/** An event as this viewer sees it. */
function viewOf(row: EventRow, v: Viewer): CalendarEvent {
  const t = targetOf(row);
  return {
    id: row.id,
    scope: t.scope,
    ...(t.scope === "guild" && row.guildSlug ? { guildId: row.guildSlug } : {}),
    kind: (KINDS.has(row.kind) ? row.kind : "event") as CalendarKind,
    title: row.title,
    ...(row.notes ? { notes: row.notes } : {}),
    start: Number(row.start),
    ...(row.end !== null ? { end: Number(row.end) } : {}),
    allDay: row.allDay,
    ...(row.link ? { link: row.link } : {}),
    remindMinutes: row.remindMinutes,
    createdBy: row.ownerId,
    createdByName: row.owner.name || row.owner.login,
    updatedAt: row.updatedAt.getTime(),
    canEdit: canEditCalendarEvent(v.facts, v.playerId, v.guildmasterOf, t),
  };
}

/** The stored columns of an event input; an edit replaces them all. */
function columnsOf(e: CalendarEventInput) {
  return {
    scope: e.scope,
    guildSlug: e.scope === "guild" ? (e.guildId ?? null) : null,
    kind: e.kind,
    title: e.title,
    notes: e.notes || null,
    start: BigInt(e.start),
    end: e.end !== undefined ? BigInt(e.end) : null,
    allDay: e.allDay,
    link: e.link ?? null,
    remindMinutes: e.remindMinutes,
  };
}

/** Calendar writes in a Realm take turns (until their transaction ends), so two at once can't both pass a cap. */
async function lockCalendars(tx: Tx, realmId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`calendar:${realmId}`}))`;
}

/** Requirement 36.3: at most CALENDAR_LIMITS.perPlayer events per Player and perGuild per Guild. */
async function checkCaps(tx: Tx, v: Viewer, add: { owner: boolean; guildId: string | null }): Promise<void> {
  if (add.owner && (await tx.calendarEvent.count({ where: { realmId: v.realmId, ownerId: v.playerId } })) >= CALENDAR_LIMITS.perPlayer)
    throw new HttpError(409, "calendar_full", `You already have ${CALENDAR_LIMITS.perPlayer} events in the Almanac, the most RepoRealm keeps for one Player. Delete some to add more.`);
  if (add.guildId && (await tx.calendarEvent.count({ where: { realmId: v.realmId, guildSlug: add.guildId } })) >= CALENDAR_LIMITS.perGuild)
    throw new HttpError(409, "calendar_full", `The ${guildName(v, add.guildId)} calendar already has ${CALENDAR_LIMITS.perGuild.toLocaleString("en-US")} events, the most RepoRealm keeps for one Guild. Delete some to add more.`);
}

function guildName(v: Viewer, guildId: string): string {
  return v.guildNames.get(guildId) ?? guildId;
}

/** The Google calendar ID kept in `Player.settings`, if it is a valid one. */
function googleIdOf(settings: unknown): string | null {
  const id = settings && typeof settings === "object" && !Array.isArray(settings) ? (settings as { googleCalendarId?: unknown }).googleCalendarId : undefined;
  return typeof id === "string" && GoogleCalendarIdSchema.safeParse({ calendarId: id }).success ? id : null;
}

export function calendarRoutes(deps: { tokens: TokenService; db: Db; realms: Realms; log: Logger }): Router {
  const { tokens, db, realms, log } = deps;
  const r = express.Router();
  const limited = (_req: Request, res: Response) => sendError(res, 429, "rate_limited", "Too many calendar requests. Try again in a minute.");
  // One budget per address before the session check, then one per Player for reads and for writes.
  const perIp = rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: "draft-8", legacyHeaders: false, identifier: "calendar-ip", handler: limited });
  const perPlayer = (kind: string, limit: number) =>
    rateLimit({ windowMs: 60_000, limit, standardHeaders: "draft-8", legacyHeaders: false, identifier: `calendar-${kind}`, keyGenerator: (req) => `${kind}:${(req as SessionRequest).session.sub}`, handler: limited });
  const session = requireSession(tokens);
  const reads = [perIp, session, perPlayer("read", 240)];
  const writes = [perIp, session, perPlayer("write", 60)];

  const realmParam = (req: Request, res: Response): { realm?: string } | null => {
    const raw = req.query.realm;
    const parsed = RealmQuerySchema.safeParse({ realm: raw === "" ? undefined : raw });
    if (parsed.success) return parsed.data;
    sendError(res, 400, "invalid_payload", "The realm parameter is not valid.", { issues: issuesOf(parsed.error) });
    return null;
  };

  /** Requirement 36.6: a Guild event changed; its online members refetch. Nobody is online in an unloaded Realm. */
  const tellGuild = async (realmId: string, guildId: string, text: string): Promise<void> => {
    const host = await realms.loaded(realmId);
    host?.notifyGuild(guildId, { kind: "calendar", guildId, text });
  };

  /** The feed: the Player's personal events, their Guilds' events, read-only items, and their Google calendar ID. */
  r.get("/api/calendar", ...reads, async (req, res) => {
    const range = CalendarRangeSchema.safeParse({ from: req.query.from, to: req.query.to });
    if (!range.success) return sendError(res, 400, "invalid_payload", "The range is not valid.", { issues: issuesOf(range.error) });
    const q = realmParam(req, res);
    if (!q) return;
    try {
      const me = (req as SessionRequest).session.sub;
      const realmId = await realmFor(db, me, q.realm);
      // Items come from the Realm's state, loaded for members only (rule 5), and GitHub read access.
      const host = await realms.hostForMember(realmId, me);
      const access = host ? await host.access(me) : null;
      const v = access ? await viewerIn(db, me, realmId, access.readable) : null;
      if (!host || !v) return sendError(res, 404, "unknown_realm", "That Realm isn't available.");
      const { from, to } = range.data;
      const rows = await db.calendarEvent.findMany({
        where: {
          realmId,
          OR: [{ scope: "me", ownerId: me }, { scope: "guild", guildSlug: { in: [...v.facts.guildsOf] } }],
          start: { lt: BigInt(to) },
          // Overlapping the range: an event ends after it starts; a deadline or reminder falls in it.
          AND: [{ OR: [{ end: { gt: BigInt(from) } }, { end: null, start: { gte: BigInt(from) } }] }],
        },
        include: OWNER,
        orderBy: [{ start: "asc" }, { id: "asc" }],
      });
      const feed: CalendarFeed = {
        from,
        to,
        events: rows.filter((row) => canSeeCalendarEvent(v.facts, me, targetOf(row))).map((row) => viewOf(row, v)),
        items: host.calendarItems({ playerId: me, login: v.login, facts: v.facts }, { from, to }),
        googleCalendarId: googleIdOf(v.settings),
      };
      res.setHeader("Cache-Control", "private, no-store");
      res.json(feed);
    } catch (err) {
      handleError(res, err, log);
    }
  });

  r.post("/api/calendar/events", ...writes, async (req, res) => {
    const body = parseBody(CalendarEventInputSchema, req, res);
    if (!body) return;
    const q = realmParam(req, res);
    if (!q) return;
    try {
      const me = (req as SessionRequest).session.sub;
      const v = await viewerIn(db, me, await realmFor(db, me, q.realm));
      if (!v) throw new HttpError(404, "unknown_realm", "That Realm isn't available.");
      // A Guild's calendar is its members' (a Guild that doesn't exist gets the same answer).
      if (!canAddCalendarEvent(v.facts, body)) throw new HttpError(403, "not_member", "Only members of that Guild can add events to its calendar.");
      const data = columnsOf(body);
      const row = await db.$transaction(async (tx) => {
        await lockCalendars(tx, v.realmId);
        await checkCaps(tx, v, { owner: true, guildId: data.guildSlug });
        return tx.calendarEvent.create({ data: { realmId: v.realmId, ownerId: me, ...data }, include: OWNER });
      });
      if (row.guildSlug) await tellGuild(v.realmId, row.guildSlug, `${v.name} added “${row.title}” to the ${guildName(v, row.guildSlug)} calendar`);
      res.status(201).json(viewOf(row, v));
    } catch (err) {
      handleError(res, err, log);
    }
  });

  /** A full replacement. Only the creator moves an event to another calendar, and only to a Guild they are in. */
  r.patch("/api/calendar/events/:id", ...writes, async (req, res) => {
    const body = parseBody(CalendarEventInputSchema, req, res);
    if (!body) return;
    const q = realmParam(req, res);
    if (!q) return;
    try {
      const id = String(req.params.id);
      const v = await viewerOfEvent(db, (req as SessionRequest).session.sub, id, q.realm);
      const data = columnsOf(body);
      const { before, after } = await db.$transaction(async (tx) => {
        await lockCalendars(tx, v.realmId);
        const before = editable(await tx.calendarEvent.findUnique({ where: { id }, include: OWNER }), v);
        if (before.scope !== data.scope || before.guildSlug !== data.guildSlug) {
          if (before.ownerId !== v.playerId) throw new HttpError(403, "not_creator", "Only the event's creator can move it to another calendar.");
          if (!canAddCalendarEvent(v.facts, body)) throw new HttpError(403, "not_member", "Only members of that Guild can add events to its calendar.");
          await checkCaps(tx, v, { owner: false, guildId: data.guildSlug });
        }
        return { before, after: await tx.calendarEvent.update({ where: { id }, data, include: OWNER }) };
      });
      const was = before.scope === "guild" ? before.guildSlug : null;
      const is = after.scope === "guild" ? after.guildSlug : null;
      if (was && was === is) await tellGuild(v.realmId, was, `${v.name} changed “${after.title}” on the ${guildName(v, was)} calendar`);
      else {
        if (was) await tellGuild(v.realmId, was, `${v.name} removed “${before.title}” from the ${guildName(v, was)} calendar`);
        if (is) await tellGuild(v.realmId, is, `${v.name} added “${after.title}” to the ${guildName(v, is)} calendar`);
      }
      res.json(viewOf(after, v));
    } catch (err) {
      handleError(res, err, log);
    }
  });

  r.delete("/api/calendar/events/:id", ...writes, async (req, res) => {
    const q = realmParam(req, res);
    if (!q) return;
    try {
      const id = String(req.params.id);
      const v = await viewerOfEvent(db, (req as SessionRequest).session.sub, id, q.realm);
      const gone = await db.$transaction(async (tx) => {
        await lockCalendars(tx, v.realmId);
        const row = editable(await tx.calendarEvent.findUnique({ where: { id }, include: OWNER }), v);
        await tx.calendarEvent.delete({ where: { id } });
        return row;
      });
      if (gone.scope === "guild" && gone.guildSlug) await tellGuild(v.realmId, gone.guildSlug, `${v.name} removed “${gone.title}” from the ${guildName(v, gone.guildSlug)} calendar`);
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err, log);
    }
  });

  /** The ID of the "RepoRealm" calendar the Client created in the Player's Google account (null forgets it). Nothing else of Google reaches the Server. */
  r.put("/api/calendar/google", ...writes, async (req, res) => {
    const body = parseBody(GoogleCalendarIdSchema, req, res);
    if (!body) return;
    try {
      const me = (req as SessionRequest).session.sub;
      // One statement each, so a setting changed at the same moment isn't lost.
      const n =
        body.calendarId === null
          ? await db.$executeRaw`UPDATE "Player" SET "settings" = (CASE WHEN jsonb_typeof("settings") = 'object' THEN "settings" ELSE '{}'::jsonb END) - 'googleCalendarId' WHERE "id" = ${me}`
          : await db.$executeRaw`UPDATE "Player" SET "settings" = (CASE WHEN jsonb_typeof("settings") = 'object' THEN "settings" ELSE '{}'::jsonb END) || jsonb_build_object('googleCalendarId', ${body.calendarId}::text) WHERE "id" = ${me}`;
      if (n === 0) return sendError(res, 401, "unauthorized", "Sign in again.");
      res.json({ ok: true, googleCalendarId: body.calendarId });
    } catch (err) {
      handleError(res, err, log);
    }
  });

  return r;
}
