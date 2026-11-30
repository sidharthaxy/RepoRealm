import { randomBytes } from "node:crypto";
import express, { type Router } from "express";
import { rateLimit } from "express-rate-limit";
import type { Logger } from "pino";
import { z } from "zod";
import type { DeviceFlow, LoginCodes } from "../auth/device.ts";
import { createRepoToken, listRepoTokens, revokeRepoToken, verifyRepoToken } from "../auth/repoTokens.ts";
import type { TokenService } from "../auth/tokens.ts";
import type { Db } from "../db.ts";
import type { Env } from "../env.ts";
import type { GitHubApi } from "../github/api.ts";
import { realmIdFor, upsertPlayer } from "../github/sync.ts";
import type { Realms } from "../realms/Realms.ts";
import { bearer, cookie, handleError, parseBody, requireSession, sendError, type SessionRequest } from "./util.ts";

const NONCE_COOKIE = "rr_oauth";
/** Skip re-syncing a Realm at sign-in if it was synced this recently (webhooks keep it fresh). */
const RESYNC_AFTER_MS = 5 * 60_000;

const DeviceStartSchema = z.object({ label: z.string().max(80).optional() });
const DevicePollSchema = z.object({ deviceCode: z.string().min(10).max(200) });
const UserCodeSchema = z.object({ userCode: z.string().min(4).max(20) });
const ApproveSchema = z.object({ userCode: z.string().min(4).max(20), realmId: z.string().min(1).max(100) });
const LoginCodeSchema = z.object({ code: z.string().min(10).max(200) });

export interface AuthDeps {
  env: Env;
  tokens: TokenService;
  db: Db;
  gh: GitHubApi;
  realms: Realms;
  device: DeviceFlow;
  loginCodes: LoginCodes;
  log: Logger;
}

/** GitHub sign-in, sessions, `GET /api/me`, the device flow for `rr login`, and Repo_Token management. */
export function authRoutes(deps: AuthDeps): Router {
  const { env, tokens, db, gh, realms, device, loginCodes, log } = deps;
  const r = express.Router();
  const callbackUrl = `${env.SERVER_URL.replace(/\/$/, "")}/auth/github/callback`;
  const authLimit = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false });
  const session = requireSession(tokens);
  // Looking up, approving, and denying user codes share one budget per address and one per
  // signed-in Player, so codes can't be guessed at speed.
  const deviceIp = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false, identifier: "device-ip" });
  const deviceSession = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: "draft-8", legacyHeaders: false, identifier: "device-session", keyGenerator: (req) => `s:${(req as SessionRequest).session.sub}` });
  const deviceCodes = [deviceIp, session, deviceSession];
  const back = (query: Record<string, string>) => `${env.clientUrl}/?${new URLSearchParams(query).toString()}`;

  /* ---------------- GitHub sign-in (Requirement 1) ---------------- */

  r.get("/auth/github/login", authLimit, async (_req, res) => {
    const nonce = randomBytes(18).toString("base64url");
    const state = await tokens.issueState(nonce);
    res.cookie(NONCE_COOKIE, nonce, { httpOnly: true, sameSite: "lax", secure: env.NODE_ENV === "production", maxAge: 10 * 60_000, path: "/auth/github" });
    res.redirect(302, gh.authorizeUrl(state, callbackUrl));
  });

  r.get("/auth/github/callback", authLimit, async (req, res) => {
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const state = typeof req.query.state === "string" ? req.query.state : "";
    const nonce = cookie(req, NONCE_COOKIE) ?? "";
    res.clearCookie(NONCE_COOKIE, { path: "/auth/github" });
    if (!code || !(await tokens.verifyState(state, nonce))) return res.redirect(302, back({ login_error: "state" }));
    try {
      // The user-to-server token is used for these three reads and then dropped (Requirement 1.5).
      const userToken = await gh.exchangeCode(code, callbackUrl);
      const user = await gh.user(userToken);
      const installs = await gh.userInstallations(userToken);
      const playerId = await upsertPlayer(db, user);
      for (const i of installs) {
        const realm = await db.realm.findUnique({ where: { id: realmIdFor(i.account.id) } });
        const fresh = realm?.installationId === i.id && realm.syncedAt && Date.now() - realm.syncedAt.getTime() < RESYNC_AFTER_MS;
        if (!fresh) await realms.syncInstallation(i.id, i.account.id).catch((err) => log.error({ err, installation: i.id }, "sync at sign-in failed"));
      }
      const token = await tokens.issueSession({ id: playerId, login: user.login, name: user.name || user.login });
      res.redirect(302, back({ login: loginCodes.issue(token) }));
    } catch (err) {
      log.warn({ err }, "GitHub sign-in failed");
      res.redirect(302, back({ login_error: "github" }));
    }
  });

  /** The browser trades the one-time code from the redirect for its session token. */
  r.post("/auth/session", authLimit, (req, res) => {
    const body = parseBody(LoginCodeSchema, req, res);
    if (!body) return;
    const token = loginCodes.redeem(body.code);
    if (!token) return sendError(res, 400, "expired_code", "That sign-in link expired. Sign in again.");
    res.json({ token });
  });

  r.get("/api/me", session, async (req, res) => {
    try {
      const me = (req as SessionRequest).session;
      const player = await db.player.findUnique({ where: { id: me.sub } });
      if (!player) return sendError(res, 401, "unauthorized", "Sign in again.");
      const memberships = await db.orgMember.findMany({ where: { playerId: player.id, realm: { installationId: { not: null } } }, include: { realm: true } });
      const realmsOut = [];
      for (const m of memberships) {
        const guilds = await db.guildMember.findMany({ where: { playerId: player.id, guild: { realmId: m.realmId } }, include: { guild: true } });
        realmsOut.push({ id: m.realm.id, name: m.realm.name, login: m.realm.login, kind: m.realm.kind, guilds: guilds.map((g) => ({ id: g.guild.slug, name: g.guild.name, guildmaster: g.role === "maintainer" })) });
      }
      res.json({
        player: { id: player.id, login: player.login, name: player.name ?? player.login, avatarUrl: player.avatarUrl },
        realms: realmsOut.sort((a, b) => a.name.localeCompare(b.name)),
        installUrl: gh.installUrl(),
      });
    } catch (err) {
      handleError(res, err, log);
    }
  });

  /* ---------------- Device flow for `rr login` (Requirement 17.1) ---------------- */

  r.post("/auth/device/start", authLimit, (req, res) => {
    const body = parseBody(DeviceStartSchema, req, res);
    if (!body) return;
    const d = device.start(body.label ?? "rr CLI");
    res.json({ ...d, verificationUri: `${env.clientUrl}/device` });
  });

  r.post("/auth/device/poll", rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false }), (req, res) => {
    const body = parseBody(DevicePollSchema, req, res);
    if (!body) return;
    res.json(device.poll(body.deviceCode));
  });

  /** What the browser shows before approving: the terminal's label and when it asked (`DeviceInfo` in the client). */
  r.post("/api/device/lookup", ...deviceCodes, (req, res) => {
    const body = parseBody(UserCodeSchema, req, res);
    if (!body) return;
    const p = device.lookup(body.userCode);
    if (!p) return sendError(res, 404, "unknown_code", "That code is wrong or expired. Run `rr login` again.");
    res.json({ label: p.label, createdAt: p.createdAt });
  });

  r.post("/api/device/approve", ...deviceCodes, async (req, res) => {
    const body = parseBody(ApproveSchema, req, res);
    if (!body) return;
    try {
      const me = (req as SessionRequest).session;
      const member = await db.orgMember.findUnique({ where: { realmId_playerId: { realmId: body.realmId, playerId: me.sub } }, include: { realm: true } });
      if (!member?.realm.installationId) return sendError(res, 403, "no_access", "You aren't a member of that Realm.");
      const pending = device.lookup(body.userCode);
      if (!pending) return sendError(res, 404, "unknown_code", "That code is wrong or expired. Run `rr login` again.");
      const { token } = await createRepoToken(db, body.realmId, me.sub, pending.label);
      if (!device.approve(body.userCode, { token, realmId: body.realmId, realmName: member.realm.name })) return sendError(res, 404, "unknown_code", "That code expired. Run `rr login` again.");
      res.json({ ok: true, realmName: member.realm.name });
    } catch (err) {
      handleError(res, err, log);
    }
  });

  r.post("/api/device/deny", ...deviceCodes, (req, res) => {
    const body = parseBody(UserCodeSchema, req, res);
    if (!body) return;
    res.json({ ok: device.deny(body.userCode) });
  });

  /* ---------------- Repo_Tokens (revocable, Requirement 26.2) ---------------- */

  r.get("/api/tokens", session, async (req, res) => {
    try {
      res.json({ tokens: await listRepoTokens(db, (req as SessionRequest).session.sub) });
    } catch (err) {
      handleError(res, err, log);
    }
  });

  /** `rr logout`: the CLI revokes its own token. */
  r.delete("/api/tokens/current", authLimit, async (req, res) => {
    try {
      const t = bearer(req);
      const info = t ? await verifyRepoToken(db, t) : null;
      if (!info) return sendError(res, 401, "unauthorized", "Unknown or revoked token.");
      await revokeRepoToken(db, info.id, info.playerId);
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err, log);
    }
  });

  r.delete("/api/tokens/:id", session, async (req, res) => {
    try {
      const ok = await revokeRepoToken(db, String(req.params.id), (req as SessionRequest).session.sub);
      if (!ok) return sendError(res, 404, "not_found", "No such token.");
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err, log);
    }
  });

  return r;
}
