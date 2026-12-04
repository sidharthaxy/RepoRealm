import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { SignJWT } from "jose";
import express from "express";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FixtureGoogle, RealGoogle, userFromIdToken } from "../src/auth/google.ts";
import { LoginCodes, DeviceFlow } from "../src/auth/device.ts";
import { TokenService } from "../src/auth/tokens.ts";
import type { Db } from "../src/db.ts";
import { loadEnv } from "../src/env.ts";
import type { GitHubApi } from "../src/github/api.ts";
import { authRoutes } from "../src/http/auth.ts";
import type { Realms } from "../src/realms/Realms.ts";
import { inviteHash } from "../src/realms/company.ts";
import { isGoogleLogin, readPermission } from "../src/realms/world.ts";

/** Task 4.16: Sign in with Google (Requirement 56), without a database or Google. */

const CLIENT = "client-123.apps.googleusercontent.com";
const NOW = Math.floor(Date.now() / 1000);
const idToken = (claims: Record<string, unknown>) => new SignJWT({ iss: "https://accounts.google.com", aud: CLIENT, sub: "1234567890", name: "Rosa Vale", picture: "https://lh3.example/p.png", exp: NOW + 3600, ...claims }).setProtectedHeader({ alg: "HS256" }).sign(new TextEncoder().encode("x".repeat(32)));

describe("the ID token", () => {
  it("gives the account id, name, and picture, and nothing else", async () => {
    expect(userFromIdToken(await idToken({ email: "Rosa@Example.com", email_verified: true }), CLIENT, NOW)).toEqual({ sub: "1234567890", name: "Rosa Vale", picture: "https://lh3.example/p.png", email: "rosa@example.com" });
    // An email Google hasn't verified is never used to match an allowed sign-in (Requirement 57.6).
    expect(userFromIdToken(await idToken({ email: "rosa@example.com" }), CLIENT, NOW).email).toBeNull();
    expect(userFromIdToken(await idToken({ email: "rosa@example.com", email_verified: false }), CLIENT, NOW).email).toBeNull();
    expect(userFromIdToken(await idToken({ name: undefined, given_name: "Rosa", picture: "http://insecure/p.png" }), CLIENT, NOW)).toMatchObject({ name: "Rosa", picture: null });
  });

  it("is refused from another issuer, for another app, expired, or without an account id", async () => {
    for (const bad of [{ iss: "https://evil.example" }, { aud: "someone-else" }, { exp: NOW - 3600 }, { sub: "" }]) {
      const t = await idToken(bad);
      expect(() => userFromIdToken(t, CLIENT, NOW), JSON.stringify(bad)).toThrow();
    }
  });

  it("is asked for with the openid, email, and profile scopes only", () => {
    const u = new URL(new RealGoogle({ clientId: CLIENT, clientSecret: "s" }).authorizeUrl("st", "https://api.example/auth/google/callback"));
    expect([u.origin, u.searchParams.get("scope"), u.searchParams.get("response_type"), u.searchParams.get("state")]).toEqual(["https://accounts.google.com", "openid email profile", "code", "st"]);
  });
});

describe("a Google account and GitHub", () => {
  it("is never asked about on GitHub, so it can read nothing", async () => {
    let asked = 0;
    const gh = { permission: async () => (asked++, "admin") } as unknown as GitHubApi;
    const db = { repoAccess: { upsert: async () => ({}) } } as unknown as Db;
    const repo = { id: 1, name: "altar", fullName: "o/altar", defaultBranch: "main", private: true };
    expect(await readPermission(db, gh, { installationId: 42, accessMode: "github" }, repo, { id: "p", login: "google:1234567890" })).toBe("none");
    expect(asked).toBe(0);
    expect(await readPermission(db, gh, { installationId: 42, accessMode: "github" }, repo, { id: "p", login: "mira" })).toBe("admin");
    // Company mode (Requirement 60): nobody's own GitHub access is asked; the Project decides.
    const before = asked;
    expect(await readPermission(db, gh, { installationId: 42, accessMode: "company" }, repo, { id: "p", login: "google:1234567890" })).toBe("read");
    expect(asked).toBe(before);
    // A GitHub username can't contain a colon, so no GitHub account looks like a Google one.
    expect([isGoogleLogin("google:1"), isGoogleLogin("google-fan"), isGoogleLogin("googleuser")]).toEqual([true, false, false]);
  });
});

describe("the sign-in routes", () => {
  const env = loadEnv({ NODE_ENV: "test", GITHUB_FIXTURE: "1", CLIENT_ORIGIN: "http://client.test", SERVER_URL: "http://api.test", JWT_SECRET: "test-secret-test-secret-test-secret-00" });
  const tokens = new TokenService(env.JWT_SECRET);
  const rows = new Map<string, { id: string; login: string; name: string; email?: string | null }>();
  /** What the pretend database holds: members, allowed sign-ins, open invites (by code hash). */
  const data = { members: new Set<string>(), allowed: [] as { realmId: string; pattern: string }[], invites: new Set<string>() };
  const admitted: { realmId: string; email: string }[] = [];
  const db = {
    player: {
      findUnique: async ({ where }: { where: { googleSub: string } }) => rows.get(where.googleSub) ?? null,
      upsert: async ({ where, create, update }: { where: { googleSub: string }; create: { login: string; name: string }; update: { name: string } }) => {
        const old = rows.get(where.googleSub);
        const row = old ? { ...old, ...update } : { id: `p${rows.size + 1}`, ...create };
        rows.set(where.googleSub, row);
        return row;
      },
    },
    orgMember: { count: async ({ where }: { where: { playerId: string } }) => (data.members.has(where.playerId) ? 1 : 0) },
    allowedEmail: { findMany: async ({ where }: { where: { pattern: { in: string[] } } }) => data.allowed.filter((a) => where.pattern.in.includes(a.pattern)) },
    invite: { findFirst: async ({ where }: { where: { codeHash: string } }) => (data.invites.has(where.codeHash) ? { id: "i1" } : null) },
  } as unknown as Db;
  const realms = { host: async (realmId: string) => ({ admitSignIn: async (_who: unknown, email: string) => (admitted.push({ realmId, email }), { guilds: [], joined: true }) }) } as unknown as Realms;
  const codes = new LoginCodes();
  let base = "";
  let http: Server;
  const start = async (google: FixtureGoogle | null) => {
    const app = express();
    app.use(express.json());
    app.use(authRoutes({ env, tokens, db, gh: {} as GitHubApi, google, realms, device: new DeviceFlow(), loginCodes: codes, log: pino({ level: "silent" }) }));
    http = createServer(app);
    await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  };
  const stop = () => new Promise<void>((r) => http.close(() => r()));
  beforeAll(() => start(new FixtureGoogle("http://api.test")));
  afterAll(stop);

  /** Go through Google's pretend sign-in; the redirect back to the client. */
  const signIn = async (query = "") => {
    const go = await fetch(`${base}/auth/google/login${query}`, { redirect: "manual" });
    const cookie = go.headers.getSetCookie().map((c) => c.split(";")[0]!).filter((c) => !c.endsWith("=")).join("; ");
    const back = new URL(go.headers.get("location")!);
    const cb = await fetch(`${base}/auth/google/callback${back.search}`, { redirect: "manual", headers: { cookie } });
    return new URL(cb.headers.get("location")!).searchParams;
  };

  it("refuse a Google account that isn't a member, allowed, or invited, and make no Player", async () => {
    expect((await signIn()).get("login_error")).toBe("not_allowed");
    expect(rows.size).toBe(0);
    // A domain that only looks like an allowed one isn't enough.
    data.allowed.push({ realmId: "gh-1", pattern: "@hollowmere.testing" });
    expect((await signIn()).get("login_error")).toBe("not_allowed");
  });

  it("let in a Google account whose email is allowed, and admit it in that Realm", async () => {
    data.allowed.push({ realmId: "gh-1", pattern: "@hollowmere.test" });
    const back = await signIn();
    const claims = await tokens.verify(codes.redeem(back.get("login")!)!);
    expect(claims).toMatchObject({ role: "player", login: "google:fixture-rosa", name: "Rosa Vale" });
    expect(admitted).toEqual([{ realmId: "gh-1", email: "rosa@hollowmere.test" }]);
    expect(rows.get("fixture-rosa")!.email).toBe("rosa@hollowmere.test");
    data.allowed.length = 0;
  });

  it("let in a member, and someone holding an open invite", async () => {
    data.members.add(rows.get("fixture-rosa")!.id);
    expect((await signIn()).get("login")).toBeTruthy();
    data.members.clear();
    expect((await signIn()).get("login_error")).toBe("not_allowed");
    const code = "c".repeat(43);
    data.invites.add(inviteHash(code));
    expect((await signIn(`?invite=${code}`)).get("login")).toBeTruthy();
    // A made-up code is no way in.
    expect((await signIn(`?invite=${"d".repeat(43)}`)).get("login_error")).toBe("not_allowed");
    // Signing in again is the same Player.
    expect(rows.size).toBe(1);
  });

  it("say Google is offered", async () => {
    expect(await (await fetch(`${base}/auth/providers`)).json()).toEqual({ github: true, google: true });
  });

  it("refuse a callback that didn't start here, and a wrong code", async () => {
    const forged = await fetch(`${base}/auth/google/callback?code=fixture:fixture-rosa&state=x`, { redirect: "manual" });
    expect(new URL(forged.headers.get("location")!).searchParams.get("login_error")).toBe("state");
    const go = await fetch(`${base}/auth/google/login`, { redirect: "manual" });
    const cookie = go.headers.get("set-cookie")!.split(";")[0]!;
    const state = new URL(go.headers.get("location")!).searchParams.get("state")!;
    const bad = await fetch(`${base}/auth/google/callback?code=fixture:someone-else&state=${state}`, { redirect: "manual", headers: { cookie } });
    expect(new URL(bad.headers.get("location")!).searchParams.get("login_error")).toBe("google");
  });

  it("hide Google when it isn't set up", async () => {
    await stop();
    await start(null);
    expect(await (await fetch(`${base}/auth/providers`)).json()).toEqual({ github: true, google: false });
    expect(new URL((await fetch(`${base}/auth/google/login`, { redirect: "manual" })).headers.get("location")!).searchParams.get("login_error")).toBe("not_configured");
  });
});
