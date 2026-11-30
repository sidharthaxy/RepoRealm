import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Db } from "../db.ts";

/**
 * Repo_Tokens: Realm-scoped secrets for the CLI (and later the Familiar_Bridge and MCP
 * server). Only a SHA-256 hash is stored; the plain token is shown once (Requirement 26.2).
 */

const PREFIX = "rr_";

export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function newToken(): string {
  return PREFIX + randomBytes(32).toString("base64url");
}

export function looksLikeRepoToken(s: string): boolean {
  return s.startsWith(PREFIX) && s.length >= PREFIX.length + 40 && s.length <= 100;
}

export interface RepoTokenInfo {
  id: string;
  realmId: string;
  playerId: string;
}

export async function createRepoToken(db: Db, realmId: string, playerId: string, label: string): Promise<{ token: string; id: string }> {
  const token = newToken();
  const row = await db.repoToken.create({ data: { realmId, playerId, tokenHash: hashToken(token), label: label.slice(0, 80) } });
  return { token, id: row.id };
}

/** The token's Realm and Player, or null if it is unknown or revoked. */
export async function verifyRepoToken(db: Db, token: string): Promise<RepoTokenInfo | null> {
  if (!looksLikeRepoToken(token)) return null;
  const tokenHash = hashToken(token);
  const row = await db.repoToken.findUnique({ where: { tokenHash } });
  if (!row || row.revokedAt) return null;
  // The lookup is by hash; compare again in constant time for good measure.
  const a = Buffer.from(row.tokenHash, "hex");
  const b = Buffer.from(tokenHash, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return { id: row.id, realmId: row.realmId, playerId: row.playerId };
}

export async function revokeRepoToken(db: Db, id: string, playerId: string): Promise<boolean> {
  const r = await db.repoToken.updateMany({ where: { id, playerId, revokedAt: null }, data: { revokedAt: new Date() } });
  return r.count > 0;
}

export async function listRepoTokens(db: Db, playerId: string) {
  const rows = await db.repoToken.findMany({ where: { playerId }, orderBy: { createdAt: "desc" }, include: { realm: { select: { name: true } } } });
  return rows.map((r) => ({ id: r.id, realmId: r.realmId, realmName: r.realm.name, label: r.label, createdAt: r.createdAt.toISOString(), revoked: !!r.revokedAt }));
}
