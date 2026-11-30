import type { NextFunction, Request, RequestHandler, Response } from "express";
import { rateLimit } from "express-rate-limit";
import type { z } from "zod";
import { issuesOf } from "@reporealm/shared/schemas";
import { verifyRepoToken, type RepoTokenInfo } from "../auth/repoTokens.ts";
import type { SessionClaims, TokenService } from "../auth/tokens.ts";
import type { Db } from "../db.ts";
import { HttpError } from "../realms/RealmHost.ts";
import { QueueFullError } from "../runtime/EventQueue.ts";

export function bearer(req: Request): string | null {
  const h = req.headers.authorization;
  return h?.startsWith("Bearer ") ? h.slice(7).trim() : null;
}

export function sendError(res: Response, status: number, code: string, message: string, extra: Record<string, unknown> = {}): void {
  res.status(status).json({ error: { code, message, ...extra } });
}

/** Parse a body with a shared schema, or answer 400 `invalid_payload` (rule 7). */
export function parseBody<T>(schema: z.ZodType<T>, req: Request, res: Response): T | null {
  const parsed = schema.safeParse(req.body);
  if (parsed.success) return parsed.data;
  sendError(res, 400, "invalid_payload", "The request body is not valid.", { issues: issuesOf(parsed.error) });
  return null;
}

export type SessionRequest = Request & { session: SessionClaims };
export type TokenRequest = Request & { repoToken: RepoTokenInfo };

/**
 * The front of every Repo_Token route, in order: a per-address limit (made-up bearer strings
 * all share it), the token check, then a per-token limit keyed on the verified token. Routes
 * parse their bodies only after these, so an unknown token never gets a body read.
 */
export function repoTokenGate(deps: { db: Db; log: { error: (o: object, m: string) => void }; prefix: string; perIp: number; perToken: number }): RequestHandler[] {
  const { db, log, prefix } = deps;
  const perIp = rateLimit({ windowMs: 60_000, limit: deps.perIp, standardHeaders: "draft-8", legacyHeaders: false, identifier: `${prefix}-ip` });
  const perToken = rateLimit({
    windowMs: 60_000,
    limit: deps.perToken,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    identifier: `${prefix}-token`,
    keyGenerator: (req) => `${prefix}:${(req as TokenRequest).repoToken.id}`,
  });
  const auth: RequestHandler = async (req, res, next) => {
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
  return [perIp, auth, perToken];
}

/** Require a signed-in Player (not a Guest). */
export function requireSession(tokens: TokenService) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const t = bearer(req);
    const claims = t ? await tokens.verify(t) : null;
    if (!claims) return sendError(res, 401, "unauthorized", "Sign in with GitHub first.");
    if (claims.role !== "player") return sendError(res, 403, "guest_forbidden", "Guests can't do this. Sign in with GitHub.");
    (req as SessionRequest).session = claims;
    next();
  };
}

/** Turn handler errors into JSON answers. */
export function handleError(res: Response, err: unknown, log: { error: (o: object, m: string) => void }): void {
  if (err instanceof HttpError) return sendError(res, err.status, err.code, err.message);
  if (err instanceof QueueFullError) {
    res.setHeader("Retry-After", "5");
    return sendError(res, 503, "busy", "The Realm is busy. Try again in a few seconds.");
  }
  log.error({ err }, "request failed");
  sendError(res, 500, "internal", "Something went wrong.");
}

/** A tiny cookie reader (only our own cookies are read). */
export function cookie(req: Request, name: string): string | null {
  const raw = req.headers.cookie ?? "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}
