import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import type { Logger } from "pino";
import type { TokenService } from "../auth/tokens.ts";
import type { Env } from "../env.ts";
import type { RealmRuntime } from "../runtime/RealmRuntime.ts";

const AREA_ID = /^(hall|crypt|tavern|forest):[a-z0-9-]{1,60}$/;

export function bearer(req: Request): string | null {
  const h = req.headers.authorization;
  return h?.startsWith("Bearer ") ? h.slice(7) : null;
}

export function createApp(deps: { env: Env; tokens: TokenService; runtime: RealmRuntime; log: Logger }) {
  const { env, tokens, runtime, log } = deps;
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(helmet());
  app.use(cors({ origin: env.origins, methods: ["GET", "POST"], maxAge: 600 }));
  app.use(express.json({ limit: "64kb" }));

  app.get("/healthz", (_req, res) => {
    res.json({ ok: true, players: runtime.playerCount() });
  });

  // Guests get a token for the Demo Realm only. Limited per IP so it can't be farmed.
  const guestLimit = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false });
  app.post("/auth/guest", guestLimit, async (_req, res) => {
    const { token, claims } = await tokens.issueGuest();
    res.json({ token, name: claims.name, guild: claims.guildId });
  });

  const apiLimit = rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: "draft-8", legacyHeaders: false });
  app.get("/api/areas/:id/layout", apiLimit, async (req, res) => {
    const token = bearer(req);
    const claims = token ? await tokens.verify(token) : null;
    if (!claims) {
      res.status(401).json({ error: { code: "unauthorized", message: "Sign in or enter as a guest." } });
      return;
    }
    const id = String(req.params.id);
    if (!AREA_ID.test(id) || !runtime.sim.hasArea(id)) {
      res.status(404).json({ error: { code: "not_found", message: "No such Area." } });
      return;
    }
    res.setHeader("Cache-Control", "private, max-age=300");
    // The answer depends on the token, so caches must not reuse it for other credentials.
    res.setHeader("Vary", "Authorization, Origin");
    res.json(runtime.sim.layout(id));
  });

  app.use((_req, res) => {
    res.status(404).json({ error: { code: "not_found", message: "Not found." } });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    log.error({ err }, "request failed");
    res.status(500).json({ error: { code: "internal", message: "Something went wrong." } });
  });

  return app;
}
