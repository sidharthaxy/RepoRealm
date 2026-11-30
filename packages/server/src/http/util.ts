import type { NextFunction, Request, Response } from "express";
import type { z } from "zod";
import { issuesOf } from "@reporealm/shared/schemas";
import type { SessionClaims, TokenService } from "../auth/tokens.ts";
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
