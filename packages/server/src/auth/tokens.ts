import { jwtVerify, SignJWT } from "jose";
import { CONFIG } from "@reporealm/shared";

export interface GuestClaims {
  sub: string;
  role: "guest";
  realmId: "demo";
  guildId: string;
  name: string;
}

/** A Player signed in with GitHub. Which Realms they may enter is checked against the database on use. */
export interface SessionClaims {
  sub: string;
  role: "player";
  login: string;
  name: string;
}

export type Claims = GuestClaims | SessionClaims;

const enc = new TextEncoder();
const SESSION_MS = 7 * 24 * 3600_000;
const STATE_MS = 10 * 60_000;

export class TokenService {
  private key: Uint8Array;
  private guestCounter = 0;

  constructor(secret: string) {
    this.key = enc.encode(secret);
  }

  /** A guest token for the Demo Realm only, valid for two hours. */
  async issueGuest(): Promise<{ token: string; claims: GuestClaims }> {
    const n = ++this.guestCounter;
    const claims: GuestClaims = {
      sub: `guest-${crypto.randomUUID()}`,
      role: "guest",
      realmId: "demo",
      // Every guest joins the Frontend Guild so the demo guide works for each of them.
      guildId: "frontend",
      name: `Wandering Soul #${n}`,
    };
    const token = await new SignJWT({ role: claims.role, realmId: claims.realmId, guildId: claims.guildId, name: claims.name })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(claims.sub)
      .setIssuedAt()
      .setExpirationTime(Math.floor((Date.now() + CONFIG.guestTokenMs) / 1000))
      .sign(this.key);
    return { token, claims };
  }

  /** A session for a Player who signed in with GitHub, valid for 7 days. */
  async issueSession(player: { id: string; login: string; name: string }): Promise<string> {
    return new SignJWT({ role: "player", login: player.login, name: player.name })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(player.id)
      .setIssuedAt()
      .setExpirationTime(Math.floor((Date.now() + SESSION_MS) / 1000))
      .sign(this.key);
  }

  /** Verify a guest or session token; null for anything invalid, expired, or of another kind. */
  async verify(token: string): Promise<Claims | null> {
    try {
      const { payload } = await jwtVerify(token, this.key, { algorithms: ["HS256"] });
      if (typeof payload.sub !== "string") return null;
      if (payload.role === "guest") {
        if (payload.realmId !== "demo" || typeof payload.guildId !== "string" || typeof payload.name !== "string") return null;
        return { sub: payload.sub, role: "guest", realmId: "demo", guildId: payload.guildId, name: payload.name.slice(0, 60) };
      }
      if (payload.role === "player") {
        if (typeof payload.login !== "string" || typeof payload.name !== "string") return null;
        return { sub: payload.sub, role: "player", login: payload.login, name: payload.name.slice(0, 80) };
      }
      return null;
    } catch {
      return null;
    }
  }

  /** The OAuth `state`: a short-lived signed value tied to a browser nonce cookie (CSRF). */
  async issueState(nonce: string): Promise<string> {
    return new SignJWT({ role: "oauth-state", nonce })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime(Math.floor((Date.now() + STATE_MS) / 1000))
      .sign(this.key);
  }

  async verifyState(state: string, nonce: string): Promise<boolean> {
    try {
      const { payload } = await jwtVerify(state, this.key, { algorithms: ["HS256"] });
      return payload.role === "oauth-state" && typeof payload.nonce === "string" && payload.nonce.length > 0 && payload.nonce === nonce;
    } catch {
      return false;
    }
  }
}
