import { describe, expect, it } from "vitest";
import { DeviceFlow, LoginCodes, normalize } from "../src/auth/device.ts";
import { hashToken, looksLikeRepoToken, newToken } from "../src/auth/repoTokens.ts";
import { TokenService } from "../src/auth/tokens.ts";
import { loadEnv } from "../src/env.ts";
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
    expect(d.lookup(s.userCode.toLowerCase().replace("-", ""))).toEqual({ label: "rr on laptop" });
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
    const full = loadEnv({ GITHUB_APP_ID: "1", GITHUB_APP_SLUG: "rr", GITHUB_APP_CLIENT_ID: "c", GITHUB_APP_CLIENT_SECRET: "s", GITHUB_APP_PRIVATE_KEY: "-----BEGIN-----\\nabc\\n-----END-----", GITHUB_WEBHOOK_SECRET: "w" });
    expect(full.github?.privateKey).toBe("-----BEGIN-----\nabc\n-----END-----");
    expect(() => loadEnv({ NODE_ENV: "production", JWT_SECRET: "x".repeat(40), GITHUB_FIXTURE: "1" })).toThrow(/production/);
  });
});
