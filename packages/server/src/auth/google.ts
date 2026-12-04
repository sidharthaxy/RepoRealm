import { decodeJwt } from "jose";

/**
 * Sign in with Google (Requirement 56): OpenID Connect's code flow on the Server, with the
 * `openid email profile` scopes only. The ID token comes straight from Google's token endpoint
 * over TLS, so its issuer, audience, and expiry are checked and its signature need not be
 * (OpenID Connect Core 3.1.3.7). No Google token is kept; only the account id, name, picture, and
 * verified email (to match allowed sign-ins, Requirement 57).
 */

export interface GoogleUser {
  /** Google's stable account id. */
  sub: string;
  name: string;
  picture: string | null;
  /** The account's email, lowercased, only when Google says it is verified. */
  email: string | null;
}

export interface GoogleApi {
  readonly kind: "google" | "fixture";
  authorizeUrl(state: string, redirectUri: string): string;
  /** Trade a code for the signed-in account. Throws when Google refuses or the token doesn't check out. */
  exchangeCode(code: string, redirectUri: string): Promise<GoogleUser>;
}

const AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
const ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

/** What an ID token says about its account, once its issuer, audience, and time are right. */
export function userFromIdToken(idToken: string, clientId: string, nowS = Math.floor(Date.now() / 1000)): GoogleUser {
  const p = decodeJwt(idToken);
  const aud = Array.isArray(p.aud) ? p.aud : [p.aud];
  if (!ISSUERS.has(String(p.iss)) || !aud.includes(clientId) || typeof p.exp !== "number" || p.exp < nowS - 60 || typeof p.sub !== "string" || !p.sub) throw new Error("bad id token");
  const str = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
  const picture = str(p.picture, 500);
  const email = p.email_verified === true || p.email_verified === "true" ? str(p.email, 254).trim().toLowerCase() : "";
  return { sub: p.sub.slice(0, 255), name: str(p.name, 80) || str(p.given_name, 80) || "Adventurer", picture: picture.startsWith("https://") ? picture : null, email: /^[^@\s]+@[^@\s]+$/.test(email) ? email : null };
}

export class RealGoogle implements GoogleApi {
  readonly kind = "google" as const;
  constructor(private cfg: { clientId: string; clientSecret: string }) {}

  authorizeUrl(state: string, redirectUri: string): string {
    const q = new URLSearchParams({ client_id: this.cfg.clientId, redirect_uri: redirectUri, response_type: "code", scope: "openid email profile", state, prompt: "select_account" });
    return `${AUTH}?${q}`;
  }

  async exchangeCode(code: string, redirectUri: string): Promise<GoogleUser> {
    const res = await fetch(TOKEN, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }),
      signal: AbortSignal.timeout(10_000),
    });
    const json = (await res.json().catch(() => ({}))) as { id_token?: string };
    if (!res.ok || !json.id_token) throw new Error(`google token exchange failed (${res.status})`);
    return userFromIdToken(json.id_token, this.cfg.clientId);
  }
}

/** A pretend Google for local tests (`GOOGLE_FIXTURE=1`): one account, no network. */
export class FixtureGoogle implements GoogleApi {
  readonly kind = "fixture" as const;
  user: GoogleUser = { sub: "fixture-rosa", name: "Rosa Vale", picture: null, email: "rosa@hollowmere.test" };

  constructor(private serverUrl = "http://localhost:8787") {}

  authorizeUrl(state: string, redirectUri: string): string {
    const u = new URL(redirectUri, this.serverUrl);
    u.searchParams.set("code", `fixture:${this.user.sub}`);
    u.searchParams.set("state", state);
    return u.toString();
  }

  async exchangeCode(code: string): Promise<GoogleUser> {
    if (code !== `fixture:${this.user.sub}`) throw new Error("invalid_grant");
    return { ...this.user };
  }
}
