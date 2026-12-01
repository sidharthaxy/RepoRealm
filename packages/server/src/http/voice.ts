import { createHmac } from "node:crypto";
import express, { type Router } from "express";
import { rateLimit } from "express-rate-limit";
import type { VoiceIce } from "@reporealm/shared";
import type { TokenService } from "../auth/tokens.ts";
import type { Env } from "../env.ts";
import { requireSession, type SessionRequest } from "./util.ts";

/** Public STUN, enough for two browsers on the same machine or friendly networks. */
export const PUBLIC_STUN = ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"];
/** How long TURN credentials last (and how long the Client may cache the answer). */
export const TURN_TTL_SECONDS = 3600;

const TURN_URL = /^turns?:[^\s,]{1,200}$/;

/**
 * ICE servers for one Player (Requirement 25.2): public STUN, and TURN when the Server has a
 * relay, with credentials in the TURN REST scheme: username `<expiry>:<playerId>` (expiry in
 * Unix seconds), credential base64(HMAC-SHA1(secret, username)). The relay checks both, so a
 * leaked credential stops working within the hour. Nothing is stored.
 */
export function iceServersFor(env: Pick<Env, "TURN_URLS" | "TURN_SECRET">, playerId: string, nowMs: number): VoiceIce {
  const iceServers: VoiceIce["iceServers"] = [{ urls: [...PUBLIC_STUN] }];
  const urls = (env.TURN_URLS ?? "")
    .split(",")
    .map((u) => u.trim())
    .filter((u) => TURN_URL.test(u));
  if (urls.length && env.TURN_SECRET) {
    const username = `${Math.floor(nowMs / 1000) + TURN_TTL_SECONDS}:${playerId}`;
    const credential = createHmac("sha1", env.TURN_SECRET).update(username).digest("base64");
    iceServers.push({ urls, username, credential });
  }
  return { iceServers, ttlSeconds: TURN_TTL_SECONDS };
}

/** `GET /api/voice/ice`: signed-in Players only (Guests get 403), rate-limited per address. */
export function voiceRoutes(deps: { env: Env; tokens: TokenService; now?: () => number }): Router {
  const r = express.Router();
  const now = deps.now ?? Date.now;
  const limit = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false, identifier: "voice-ice" });
  r.get("/api/voice/ice", limit, requireSession(deps.tokens), (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(iceServersFor(deps.env, (req as SessionRequest).session.sub, now()));
  });
  return r;
}
