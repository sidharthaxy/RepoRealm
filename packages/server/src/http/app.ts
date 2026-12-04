import type { GoogleApi } from "../auth/google.ts";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import type { Logger } from "pino";
import { canEnter, type AreaRef } from "@reporealm/shared";
import type { DeviceFlow, LoginCodes } from "../auth/device.ts";
import type { TokenService } from "../auth/tokens.ts";
import type { Db } from "../db.ts";
import type { Env } from "../env.ts";
import type { GitHubApi } from "../github/api.ts";
import { webhookRoutes } from "../github/webhooks.ts";
import type { Realms } from "../realms/Realms.ts";
import { authRoutes } from "./auth.ts";
import { calendarRoutes } from "./calendar.ts";
import { companyRoutes } from "./company.ts";
import { guildRoutes } from "./guilds.ts";
import { mcpRoutes } from "../mcp/routes.ts";
import { setupRoutes } from "./setup.ts";
import { ingestRoutes } from "./ingest.ts";
import { bearer, sendError } from "./util.ts";
import { voiceRoutes } from "./voice.ts";

export { bearer } from "./util.ts";

/** Area ids: kind, then a Guild slug, a repository name, or a Realm id. */
const AREA_ID = /^(hall|crypt|tavern|forest|warroom):[A-Za-z0-9._-]{1,100}$/;
const REALM_ID = /^(demo|gh-\d{1,15})$/;

export interface AppDeps {
  env: Env;
  tokens: TokenService;
  realms: Realms;
  log: Logger;
  /** GitHub Realms need both; without them the Server runs the Demo_Realm only. */
  db?: Db | null;
  gh?: GitHubApi | null;
  /** Sign in with Google (Requirement 56), when configured. */
  google?: GoogleApi | null;
  device: DeviceFlow;
  loginCodes: LoginCodes;
}

export function createApp(deps: AppDeps) {
  const { env, tokens, realms, log, db, gh } = deps;
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(helmet());
  app.use(cors({ origin: env.origins, methods: ["GET", "POST", "PUT", "PATCH", "DELETE"], maxAge: 600 }));

  // Webhooks verify the raw body, so they come before the JSON parser.
  if (db) app.use(webhookRoutes({ db, realms, secret: env.webhookSecret, log }));
  // Repo_Token routes check the token before reading a body, so they parse their own (test runs can be large).
  if (db) app.use(ingestRoutes({ db, realms, log }));
  if (db && gh) app.use(mcpRoutes({ db, realms, log }));
  app.use(express.json({ limit: "64kb" }));

  app.get("/healthz", (_req, res) => {
    res.json({ ok: true, players: realms.demo.playerCount() });
  });

  // Guests get a token for the Demo Realm only. Limited per IP so it can't be farmed.
  const guestLimit = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false });
  app.post("/auth/guest", guestLimit, async (_req, res) => {
    const { token, claims } = await tokens.issueGuest();
    res.json({ token, name: claims.name, guild: claims.guildId });
  });

  // Connect GitHub from the browser (Requirement 64.2).
  app.use(setupRoutes({ env, log }));
  if (db && gh) app.use(authRoutes({ env, tokens, db, gh, google: deps.google, realms, device: deps.device, loginCodes: deps.loginCodes, log }));
  if (db && gh) app.use(calendarRoutes({ tokens, db, realms, log }));
  if (db && gh) app.use(companyRoutes({ tokens, db, realms, log }));
  if (db && gh) app.use(guildRoutes({ tokens, realms, log }));
  else {
    app.get("/auth/github/login", (_req, res) => {
      res.redirect(302, `${env.clientUrl}/?login_error=not_configured`);
    });
  }

  // Proximity voice ICE servers (Requirement 25.2): signed-in Players only.
  app.use(voiceRoutes({ env, tokens }));

  const apiLimit = rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: "draft-8", legacyHeaders: false });
  app.get("/api/areas/:id/layout", apiLimit, async (req, res, next) => {
    try {
      const token = bearer(req);
      const claims = token ? await tokens.verify(token) : null;
      if (!claims) return sendError(res, 401, "unauthorized", "Sign in or enter as a guest.");
      const id = String(req.params.id);
      const realmId = typeof req.query.realm === "string" ? req.query.realm : "demo";
      if (!AREA_ID.test(id) || !REALM_ID.test(realmId)) return sendError(res, 404, "not_found", "No such Area.");
      if (claims.role === "guest" && realmId !== "demo") return sendError(res, 403, "guest_forbidden", "Guests can only visit the Demo Realm.");
      // A GitHub Realm is loaded only for one of its members (never just because someone asked).
      const sim = realmId === "demo" ? realms.demo.sim : (await realms.hostForMember(realmId, claims.sub))?.runtime.sim;
      if (!sim || !sim.hasArea(id)) return sendError(res, 404, "not_found", "No such Area.");
      if (realmId !== "demo") {
        // A layout shows a repository's folders: only for Players who may be there (rule 5).
        const p = sim.players.get(claims.sub);
        const [kind, key] = id.split(":") as [AreaRef["kind"], string];
        const allowed = !!p && (p.areaId === id || canEnter(sim.facts(p), { kind, id: key, foyer: kind === "hall" && !p.guilds.includes(key) }));
        if (!allowed) return sendError(res, 404, "not_found", "No such Area.");
      }
      res.setHeader("Cache-Control", "private, max-age=300");
      // The answer depends on the token, so caches must not reuse it for other credentials.
      res.setHeader("Vary", "Authorization, Origin");
      // A Hall's Portals name only repositories this Player can read (Requirement 50.5).
      const viewer = sim.players.get(claims.sub);
      res.json(viewer ? sim.layoutFor(sim.facts(viewer), id) : sim.layout(id));
    } catch (err) {
      next(err);
    }
  });

  app.use((_req, res) => {
    res.status(404).json({ error: { code: "not_found", message: "Not found." } });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if ((err as { type?: string }).type === "entity.too.large") return sendError(res, 413, "too_large", "The request body is too large.");
    if ((err as { type?: string }).type === "entity.parse.failed") return sendError(res, 400, "invalid_payload", "The request body is not valid JSON.");
    log.error({ err }, "request failed");
    sendError(res, 500, "internal", "Something went wrong.");
  });

  return app;
}
