import { describe, expect, it } from "vitest";
import { DeviceFlow, LoginCodes, normalize } from "../src/auth/device.ts";
import { hashToken, looksLikeRepoToken, newToken } from "../src/auth/repoTokens.ts";
import { TokenService } from "../src/auth/tokens.ts";
import { isLocalDatabase, loadEnv } from "../src/env.ts";
import { validSignature } from "../src/github/webhooks.ts";

const SECRET = "unit-secret-unit-secret-unit-secret-00";

describe("tokens", () => {
  const t = new TokenService(SECRET);

  it("guests are Demo_Realm only; sessions are Players; nothing else verifies", async () => {
    const g = await t.issueGuest();
    expect(await t.verify(g.token)).toMatchObject({ role: "guest", realmId: "demo" });
    const s = await t.issueSession({ id: "p1", login: "mira", name: "Mira" });
    expect(await t.verify(s)).toEqual({ sub: "p1", role: "player", login: "mira", name: "Mira" });
    // An OAuth state token is not a session.
    expect(await t.verify(await t.issueState("n"))).toBeNull();
    // Another server's secret doesn't verify.
    expect(await new TokenService("x".repeat(40)).verify(s)).toBeNull();
    expect(await t.verify("garbage")).toBeNull();
  });

  it("OAuth state is bound to the browser's nonce", async () => {
    const state = await t.issueState("nonce-1");
    expect(await t.verifyState(state, "nonce-1")).toBe(true);
    expect(await t.verifyState(state, "nonce-2")).toBe(false);
    expect(await t.verifyState(state, "")).toBe(false);
  });

  it("Repo_Tokens are random, recognisable, and stored only as SHA-256", () => {
    const a = newToken();
    expect(looksLikeRepoToken(a)).toBe(true);
    expect(newToken()).not.toBe(a);
    expect(hashToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(a)).not.toContain(a);
    expect(looksLikeRepoToken("rr_short")).toBe(false);
  });
});

describe("device flow", () => {
  it("hands out the token once, after approval, and refuses polling too fast", () => {
    let now = 0;
    const d = new DeviceFlow(() => now);
    const s = d.start("rr on laptop");
    expect(s.userCode).toMatch(/^[B-DF-HJ-NP-TV-XZ]{4}-[B-DF-HJ-NP-TV-XZ]{4}$/);
    now += 10_000;
    expect(d.poll(s.deviceCode)).toEqual({ status: "pending" });
    now += 100;
    expect(d.poll(s.deviceCode)).toEqual({ status: "slow_down" });
    // The browser is told which terminal asked, and when, before approving.
    expect(d.lookup(s.userCode.toLowerCase().replace("-", ""))).toEqual({ label: "rr on laptop", createdAt: new Date(0).toISOString() });
    expect(d.approve(s.userCode, { token: "rr_t", realmId: "gh-1", realmName: "R" })).toBe(true);
    expect(d.approve(s.userCode, { token: "rr_u", realmId: "gh-1", realmName: "R" })).toBe(false);
    now += 10_000;
    expect(d.poll(s.deviceCode)).toEqual({ status: "approved", token: "rr_t", realmId: "gh-1", realmName: "R" });
    expect(d.poll(s.deviceCode)).toEqual({ status: "expired" });
  });

  it("codes expire after 10 minutes and can be denied", () => {
    let now = 0;
    const d = new DeviceFlow(() => now);
    const a = d.start("a");
    const b = d.start("b");
    expect(d.deny(b.userCode)).toBe(true);
    now += 5_000;
    expect(d.poll(b.deviceCode)).toEqual({ status: "denied" });
    now += 10 * 60_000;
    expect(d.lookup(a.userCode)).toBeNull();
    expect(d.poll(a.deviceCode)).toEqual({ status: "expired" });
    expect(normalize("abcd efgh")).toBe("ABCD-EFGH");
  });

  it("sign-in codes are single use and short-lived", () => {
    let now = 0;
    const c = new LoginCodes(() => now);
    const code = c.issue("session-token");
    expect(c.redeem(code)).toBe("session-token");
    expect(c.redeem(code)).toBeNull();
    const late = c.issue("s2");
    now += 61_000;
    expect(c.redeem(late)).toBeNull();
  });
});

describe("webhook signatures", () => {
  it("accept only the HMAC of the exact body", async () => {
    const { createHmac } = await import("node:crypto");
    const body = Buffer.from('{"zen":"Keep it logically awesome."}');
    const sig = `sha256=${createHmac("sha256", "s3cret").update(body).digest("hex")}`;
    expect(validSignature("s3cret", body, sig)).toBe(true);
    expect(validSignature("other", body, sig)).toBe(false);
    expect(validSignature("s3cret", Buffer.from(body.toString() + " "), sig)).toBe(false);
    expect(validSignature("s3cret", body, undefined)).toBe(false);
    expect(validSignature("s3cret", body, "sha1=abc")).toBe(false);
  });
});

describe("environment", () => {
  it("needs every GitHub App setting or none", () => {
    expect(loadEnv({}).github).toBeNull();
    expect(() => loadEnv({ GITHUB_APP_ID: "1" })).toThrow(/GITHUB_APP_SLUG/);
    const app = { GITHUB_APP_ID: "1", GITHUB_APP_SLUG: "rr", GITHUB_APP_CLIENT_ID: "c", GITHUB_APP_CLIENT_SECRET: "s", GITHUB_APP_PRIVATE_KEY: "-----BEGIN-----\\nabc\\n-----END-----", GITHUB_WEBHOOK_SECRET: "w" };
    const full = loadEnv({ ...app, JWT_SECRET: "k".repeat(32) });
    expect(full.github?.privateKey).toBe("-----BEGIN-----\nabc\n-----END-----");
    expect(() => loadEnv({ NODE_ENV: "production", JWT_SECRET: "x".repeat(40), GITHUB_FIXTURE: "1" })).toThrow(/production/);
  });

  it("refuses to start without a real JWT_SECRET in production, with a GitHub App, or with a database elsewhere", () => {
    const app = { GITHUB_APP_ID: "1", GITHUB_APP_SLUG: "rr", GITHUB_APP_CLIENT_ID: "c", GITHUB_APP_CLIENT_SECRET: "s", GITHUB_APP_PRIVATE_KEY: "k", GITHUB_WEBHOOK_SECRET: "w" };
    expect(() => loadEnv({ NODE_ENV: "production" })).toThrow(/JWT_SECRET must be set in production/);
    expect(() => loadEnv(app)).toThrow(/JWT_SECRET must be set when a GitHub App is configured/);
    expect(() => loadEnv({ DATABASE_URL: "postgresql://rr@db.example.com:5432/rr?sslmode=require" })).toThrow(/JWT_SECRET must be set when DATABASE_URL isn't on this machine/);
    expect(() => loadEnv({ ...app, JWT_SECRET: "too-short" })).toThrow(/JWT_SECRET/);
    expect(loadEnv({ ...app, JWT_SECRET: "s".repeat(32) }).JWT_SECRET).toBe("s".repeat(32));
    // Local development and tests keep working without one: fixture GitHub, a database on this machine.
    for (const url of ["postgresql://reporealm@localhost:5433/reporealm", "postgresql://reporealm@127.0.0.1:5433/reporealm_test", "postgresql://u@[::1]/db", "postgresql:///reporealm?host=/tmp"])
      expect(loadEnv({ GITHUB_FIXTURE: "1", DATABASE_URL: url }).JWT_SECRET).toMatch(/^dev-only-/);
    expect(loadEnv({ NODE_ENV: "test" }).JWT_SECRET).toMatch(/^dev-only-/);
    expect(isLocalDatabase("postgresql://u@localhost.evil.example/db")).toBe(false);
    expect(isLocalDatabase("not a url")).toBe(false);
  });
});
