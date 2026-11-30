import express, { type NextFunction, type Request, type Response, type Router } from "express";
import { rateLimit } from "express-rate-limit";
import { LintRunSchema, TestRunSchema } from "@reporealm/shared/schemas";
import type { Logger } from "pino";
import { hashToken, verifyRepoToken, type RepoTokenInfo } from "../auth/repoTokens.ts";
import type { Db } from "../db.ts";
import type { Realms } from "../realms/Realms.ts";
import { bearer, handleError, parseBody, sendError } from "./util.ts";

type TokenRequest = Request & { repoToken: RepoTokenInfo };

/** Ingestion from the CLI: `POST /api/test-runs` and `POST /api/lint-runs` (Requirements 6.1, 9.1). */
export function ingestRoutes(deps: { db: Db; realms: Realms; log: Logger }): Router {
  const { db, realms, log } = deps;
  const r = express.Router();
  const big = express.json({ limit: "8mb" });
  // Per token, so one noisy machine can't starve a Realm (Requirement 26.4).
  const perToken = rateLimit({
    windowMs: 60_000,
    limit: 120,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: (req) => `t:${hashToken(bearer(req) ?? "")}`,
  });
  const auth = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const t = bearer(req);
      const info = t ? await verifyRepoToken(db, t) : null;
      if (!info) return sendError(res, 401, "unauthorized", "Missing, unknown, or revoked Repo_Token. Run `rr login`.");
      (req as TokenRequest).repoToken = info;
      next();
    } catch (err) {
      handleError(res, err, log);
    }
  };

  r.post("/api/test-runs", perToken, big, auth, async (req, res) => {
    const run = parseBody(TestRunSchema, req, res);
    if (!run) return;
    try {
      const { realmId, playerId } = (req as TokenRequest).repoToken;
      const host = await realms.host(realmId);
      if (!host) return sendError(res, 404, "unknown_realm", "That Realm isn't available.");
      const { skippedFiles } = await host.submitTestRun(playerId, run);
      res.status(202).json({ accepted: true, skippedFiles });
    } catch (err) {
      handleError(res, err, log);
    }
  });

  r.post("/api/lint-runs", perToken, big, auth, async (req, res) => {
    const run = parseBody(LintRunSchema, req, res);
    if (!run) return;
    try {
      const { realmId, playerId } = (req as TokenRequest).repoToken;
      const host = await realms.host(realmId);
      if (!host) return sendError(res, 404, "unknown_realm", "That Realm isn't available.");
      const { skippedFiles } = await host.submitLintRun(playerId, run);
      res.status(202).json({ accepted: true, skippedFiles });
    } catch (err) {
      handleError(res, err, log);
    }
  });

  return r;
}
