import express, { type Router } from "express";
import { LintRunSchema, TestRunSchema } from "@reporealm/shared/schemas";
import type { Logger } from "pino";
import type { Db } from "../db.ts";
import type { Realms } from "../realms/Realms.ts";
import { handleError, parseBody, repoTokenGate, sendError, type TokenRequest } from "./util.ts";

/** Ingestion from the CLI: `POST /api/test-runs` and `POST /api/lint-runs` (Requirements 6.1, 9.1). */
export function ingestRoutes(deps: { db: Db; realms: Realms; log: Logger }): Router {
  const { db, realms, log } = deps;
  const r = express.Router();
  const big = express.json({ limit: "8mb" });
  // 120 runs a minute per token, so one noisy machine can't starve a Realm (Requirement 26.4).
  const gate = repoTokenGate({ db, log, prefix: "ingest", perIp: 600, perToken: 120 });

  r.post("/api/test-runs", ...gate, big, async (req, res) => {
    const run = parseBody(TestRunSchema, req, res);
    if (!run) return;
    try {
      const { realmId, playerId } = (req as TokenRequest).repoToken;
      const host = await realms.hostForMember(realmId, playerId);
      if (!host) return sendError(res, 404, "unknown_realm", "That Realm isn't available.");
      const { skippedFiles } = await host.submitTestRun(playerId, run);
      res.status(202).json({ accepted: true, skippedFiles });
    } catch (err) {
      handleError(res, err, log);
    }
  });

  r.post("/api/lint-runs", ...gate, big, async (req, res) => {
    const run = parseBody(LintRunSchema, req, res);
    if (!run) return;
    try {
      const { realmId, playerId } = (req as TokenRequest).repoToken;
      const host = await realms.hostForMember(realmId, playerId);
      if (!host) return sendError(res, 404, "unknown_realm", "That Realm isn't available.");
      const { skippedFiles } = await host.submitLintRun(playerId, run);
      res.status(202).json({ accepted: true, skippedFiles });
    } catch (err) {
      handleError(res, err, log);
    }
  });

  return r;
}
