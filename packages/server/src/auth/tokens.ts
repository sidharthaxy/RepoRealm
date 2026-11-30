import { jwtVerify, SignJWT } from "jose";
import { CONFIG } from "@reporealm/shared";

export interface GuestClaims {
  sub: string;
  role: "guest";
  realmId: "demo";
  guildId: string;
  name: string;
}

const enc = new TextEncoder();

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

  /** Verify a token; returns null for anything invalid, expired, or not a demo guest. */
  async verify(token: string): Promise<GuestClaims | null> {
    try {
      const { payload } = await jwtVerify(token, this.key, { algorithms: ["HS256"] });
      if (payload.role !== "guest" || payload.realmId !== "demo" || typeof payload.sub !== "string") return null;
      if (typeof payload.guildId !== "string" || typeof payload.name !== "string") return null;
      return { sub: payload.sub, role: "guest", realmId: "demo", guildId: payload.guildId, name: payload.name.slice(0, 60) };
    } catch {
      return null;
    }
  }
}
