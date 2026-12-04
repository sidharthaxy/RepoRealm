import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { pino } from "pino";
import { afterEach, describe, expect, it } from "vitest";
import { loadEnv } from "../src/env.ts";
import { appManifest, envFromApp, setupRoutes } from "../src/http/setup.ts";

/** Requirement 64.2: connecting GitHub from the browser, without a script. */

const base = { NODE_ENV: "test", CLIENT_ORIGIN: "https://realm.example", SERVER_URL: "https://api.example", JWT_SECRET: "test-secret-test-secret-test-secret-00" };
let http: Server | undefined;
async function start(extra: Record<string, string> = {}): Promise<string> {
  const app = express();
  app.use(setupRoutes({ env: loadEnv({ ...base, ...extra }), log: pino({ level: "silent" }) }));
  const srv = createServer(app);
  http = srv;
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
}
afterEach(
  () =>
    new Promise<void>((r) => {
      if (!http) return r();
      http.close(() => r());
      http = undefined;
    }),
);

describe("the GitHub App the setup makes", () => {
  it("asks for read permissions only, and sends everything back to this Server", () => {
    const m = appManifest("https://api.example/", "https://realm.example", "RepoRealm 1a2b");
    expect(Object.values(m.default_permissions).every((p) => p === "read")).toBe(true);
    expect(m.hook_attributes.url).toBe("https://api.example/webhooks/github");
    expect(m.redirect_url).toBe("https://api.example/setup/done");
    expect(m.callback_urls).toEqual(["https://api.example/auth/github/callback"]);
    expect(m.default_events).toContain("check_suite");
  });

  it("is public, so any organization can install it (still read-only)", () => {
    expect(appManifest("https://api.example", "https://realm.example", "RepoRealm").public).toBe(true);
  });

  it("turns GitHub's answer into the variables the Server reads, the key on one line", () => {
    const vars = Object.fromEntries(envFromApp({ id: 7, slug: "rr", client_id: "Iv1", client_secret: "s", webhook_secret: "w", pem: "-----BEGIN-----\nabc\n-----END-----\n" }));
    expect(vars).toEqual({ GITHUB_APP_ID: "7", GITHUB_APP_SLUG: "rr", GITHUB_APP_CLIENT_ID: "Iv1", GITHUB_APP_CLIENT_SECRET: "s", GITHUB_WEBHOOK_SECRET: "w", GITHUB_APP_PRIVATE_KEY: "-----BEGIN-----\\nabc\\n-----END-----" });
  });
});

describe("the setup pages", () => {
  it("offer the form, then a page that posts the manifest to the organization on GitHub, with a state cookie", async () => {
    const url = await start();
    expect(await (await fetch(`${url}/setup`)).text()).toContain('action="/setup/start"');
    const r = await fetch(`${url}/setup/start?org=my-company&name=RepoRealm%20test`, { redirect: "manual" });
    const html = await r.text();
    expect(html).toContain("https://github.com/organizations/my-company/settings/apps/new?state=");
    expect(html).toContain("&quot;contents&quot;:&quot;read&quot;");
    expect(r.headers.get("set-cookie")).toMatch(/^rr_setup=/);
    expect(r.headers.get("content-security-policy")).toContain("form-action https://github.com");
    // A bad organization name goes back to the form.
    expect((await fetch(`${url}/setup/start?org=../evil`, { redirect: "manual" })).status).toBe(302);
  });

  it("refuse a return that didn't start here", async () => {
    const url = await start();
    expect((await fetch(`${url}/setup/done?code=abcdefgh123&state=forged`)).status).toBe(400);
  });

  it("only say how to install, once the Server has an App", async () => {
    const url = await start({ GITHUB_APP_ID: "1", GITHUB_APP_SLUG: "reporealm-co", GITHUB_APP_CLIENT_ID: "c", GITHUB_APP_CLIENT_SECRET: "s", GITHUB_APP_PRIVATE_KEY: "k", GITHUB_WEBHOOK_SECRET: "w" });
    expect(await (await fetch(`${url}/setup`)).text()).toContain("https://github.com/apps/reporealm-co/installations/new");
    expect((await fetch(`${url}/setup/start?org=x`, { redirect: "manual" })).headers.get("location")).toBe("/setup");
    expect((await fetch(`${url}/setup/done?code=abcdefgh123&state=x`, { redirect: "manual" })).headers.get("location")).toBe("/setup");
  });
});
