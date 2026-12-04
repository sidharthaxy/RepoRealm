import { serverUrl } from "./connect.ts";

/**
 * The signed-in Player: the session token from GitHub sign-in, and what `GET /api/me`
 * says about them. The token is kept in localStorage so a reload stays signed in.
 */

const SESSION_KEY = "reporealm.session";

export interface MeRealm {
  id: string;
  name: string;
  login: string;
  kind: string;
  guilds: { id: string; name: string; guildmaster: boolean }[];
}

export interface Me {
  /** `login` is empty for a Google account; `via` says how they signed in (older Servers leave it out). */
  player: { id: string; login: string; name: string; avatarUrl: string | null; via?: "github" | "google" };
  realms: MeRealm[];
  installUrl: string;
}

export function sessionToken(): string | null {
  try {
    return localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

export function signOut(): void {
  localStorage.removeItem(SESSION_KEY);
}

/** Where sign-in starts. A Google sign-in carries an open invite's code, so the Server lets that account in (Requirement 57.3). */
export function signInUrl(via: "github" | "google" = "github", invite?: string | null): string | null {
  const url = serverUrl();
  if (!url) return null;
  return via === "google" && invite ? `${url}/auth/google/login?invite=${encodeURIComponent(invite)}` : `${url}/auth/${via}/login`;
}

/** Which sign-ins the Server offers (Requirement 56.3): Google only when it is set up. */
export async function signInOptions(): Promise<{ github: boolean; google: boolean }> {
  const r = await api<{ github: boolean; google: boolean }>("GET", "/auth/providers");
  return r.ok ? { github: !!r.data.github, google: !!r.data.google } : { github: true, google: false };
}

async function api<T>(method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<{ ok: true; data: T } | { ok: false; status: number; message: string }> {
  const url = serverUrl();
  if (!url) return { ok: false, status: 0, message: "No RepoRealm server is configured." };
  const token = sessionToken();
  try {
    const res = await fetch(`${url}${path}`, {
      method,
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(method === "POST" ? { body: JSON.stringify(body ?? {}) } : {}),
    });
    const json = (await res.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
    if (!res.ok) return { ok: false, status: res.status, message: json?.error?.message ?? `The server answered ${res.status}.` };
    return { ok: true, data: json as T };
  } catch {
    return { ok: false, status: 0, message: "The RepoRealm server isn't reachable." };
  }
}

/** Trade the one-time code from the sign-in redirect for a session token. */
export async function redeemLogin(code: string): Promise<string | null> {
  const r = await api<{ token: string }>("POST", "/auth/session", { code });
  if (!r.ok) return r.message;
  localStorage.setItem(SESSION_KEY, r.data.token);
  return null;
}

/** The signed-in Player, or null (and the stale session forgotten) when not signed in. */
export async function fetchMe(): Promise<Me | null> {
  if (!sessionToken()) return null;
  const r = await api<Me>("GET", "/api/me");
  if (r.ok) return r.data;
  if (r.status === 401) signOut();
  return null;
}

/** What the server says about the terminal that asked for a code (fields may be missing on older servers). */
export interface DeviceInfo {
  /** e.g. "rr on <hostname>". */
  label?: string;
  /** When `rr login` asked for the code (ISO string or epoch ms). */
  createdAt?: string | number;
}

/** Open an invite (Requirement 52.2): joined at once, or waiting for a confirmation. */
export async function acceptInvite(code: string) {
  return api<{ outcome: "joined" | "waiting"; guildName: string; realmName: string }>("POST", "/api/invites/accept", { code });
}

export async function deviceLookup(userCode: string) {
  return api<DeviceInfo>("POST", "/api/device/lookup", { userCode });
}

export async function deviceApprove(userCode: string, realmId: string) {
  return api<{ ok: true; realmName: string }>("POST", "/api/device/approve", { userCode, realmId });
}

export async function deviceDeny(userCode: string) {
  return api<{ ok: boolean }>("POST", "/api/device/deny", { userCode });
}

export const LOGIN_ERRORS: Record<string, string> = {
  state: "Sign-in took too long or came from another tab. Try again.",
  github: "GitHub didn't complete the sign-in. Try again.",
  google: "Google didn't complete the sign-in. Try again.",
  not_allowed: "That Google account isn't on your company's list. Ask your company admin or project manager to add your email, or open the invite link they sent you.",
  not_configured: "This RepoRealm server isn't connected to a GitHub App yet. Guest mode still works.",
};

/* ---------------- Connect Kiro (Requirement 64.3) ---------------- */

export interface KiroKey {
  id: string;
  realmId: string;
  realmName: string;
  label: string;
  createdAt: string;
  revoked: boolean;
}

/** A new key for Kiro in one Realm, shown once. */
export const newKiroKey = (realmId: string, label = "Kiro") => api<{ id: string; token: string; realmName: string }>("POST", "/api/tokens", { realmId, label });
export const listKiroKeys = () => api<{ tokens: KiroKey[] }>("GET", "/api/tokens");
export const revokeKiroKey = (id: string) => api<{ ok: boolean }>("DELETE", `/api/tokens/${encodeURIComponent(id)}`);
