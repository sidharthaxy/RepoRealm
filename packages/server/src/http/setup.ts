import { randomBytes } from "node:crypto";
import express, { type Response, type Router } from "express";
import { rateLimit } from "express-rate-limit";
import type { Logger } from "pino";
import type { Env } from "../env.ts";
import { cookie } from "./util.ts";

/**
 * Connect GitHub from the browser (Requirement 64.2): the deployed Server walks its owner through
 * GitHub's app-manifest flow and shows, once, the settings to paste into the host's environment
 * (Render). It replaces `setup:github-app`, so nobody runs a script. Once the Server has a GitHub
 * App, this page only says how to install it. The App asks only for read permissions (rule 6).
 */

const STATE_COOKIE = "rr_setup";

export const appPermissions = { contents: "read", metadata: "read", issues: "read", pull_requests: "read", checks: "read", members: "read" } as const;
export const appEvents = ["push", "issues", "pull_request", "pull_request_review", "check_suite", "member", "membership", "organization", "team", "team_add"] as const;

/** The manifest GitHub turns into the App: webhooks, sign-in, and setup all come back to this Server. */
export function appManifest(serverUrl: string, clientUrl: string, name: string) {
  const base = serverUrl.replace(/\/+$/, "");
  return {
    name,
    url: clientUrl,
    description: "RepoRealm: your company's repositories as a shared world. Read-only.",
    hook_attributes: { url: `${base}/webhooks/github`, active: true },
    redirect_url: `${base}/setup/done`,
    callback_urls: [`${base}/auth/github/callback`],
    setup_url: clientUrl,
    // Public, so any company (and any reviewer) can install it on their own organization. It stays read-only.
    public: true,
    request_oauth_on_install: false,
    default_permissions: appPermissions,
    default_events: [...appEvents],
  };
}

/** What GitHub hands back, as the environment variables the Server reads (the key on one line). */
export function envFromApp(app: { id: number; slug: string; client_id: string; client_secret: string; webhook_secret: string; pem: string }): [string, string][] {
  return [
    ["GITHUB_APP_ID", String(app.id)],
    ["GITHUB_APP_SLUG", app.slug],
    ["GITHUB_APP_CLIENT_ID", app.client_id],
    ["GITHUB_APP_CLIENT_SECRET", app.client_secret],
    ["GITHUB_WEBHOOK_SECRET", app.webhook_secret],
    ["GITHUB_APP_PRIVATE_KEY", app.pem.trim().replace(/\r?\n/g, "\\n")],
  ];
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function page(res: Response, title: string, body: string, status = 200): void {
  // No scripts at all; the one form goes to GitHub.
  res.setHeader("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; form-action https://github.com; base-uri 'none'; frame-ancestors 'none'");
  res.setHeader("cache-control", "no-store");
  res.status(status).type("html").send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font-family:system-ui,sans-serif;background:#120e18;color:#f4ead5;margin:0;padding:32px 16px;line-height:1.5}main{max-width:720px;margin:0 auto}a{color:#ffb444}h1{font-size:26px}
input,button{font:inherit;padding:8px 12px;border-radius:0;border:3px solid #1a1220}input{background:#f4ead5;color:#1a1220;width:min(320px,100%)}button{background:#3f7a3a;color:#fff;cursor:pointer}
textarea{width:100%;height:230px;font:12px ui-monospace,monospace;background:#f4ead5;color:#1a1220}ol li{margin:6px 0}.note{color:#c9b991;font-size:14px}</style><main>${body}</main></html>`);
}

export function setupRoutes(deps: { env: Env; log: Logger }): Router {
  const { env, log } = deps;
  const r = express.Router();
  const limit = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: "draft-8", legacyHeaders: false, identifier: "setup" });
  const serverUrl = env.SERVER_URL.replace(/\/+$/, "");
  const secure = env.NODE_ENV === "production";

  r.get("/setup", limit, (_req, res) => {
    if (env.github) {
      const install = `https://github.com/apps/${encodeURIComponent(env.github.slug)}/installations/new`;
      return page(
        res,
        "RepoRealm is connected to GitHub",
        `<h1>RepoRealm is connected to GitHub</h1><p>This server uses the GitHub App <b>${esc(env.github.slug)}</b>.</p>
<ol><li><a href="${esc(install)}">Install it on your organization</a> and choose <b>Only select repositories</b>: RepoRealm reads only those, and only reads.</li>
<li>Open <a href="${esc(env.clientUrl)}">RepoRealm</a> and sign in with GitHub as an organization owner: you are the first admin.</li>
<li>In the Portal, make projects, put repositories in them, and add people.</li></ol>`,
      );
    }
    page(
      res,
      "Connect RepoRealm to GitHub",
      `<h1>Connect RepoRealm to GitHub</h1>
<p>This makes RepoRealm's own GitHub App for your organization, with read-only permissions. GitHub asks you to confirm, then sends you back here with its settings.</p>
<form method="get" action="/setup/start"><p><label>Organization (its GitHub name)<br><input name="org" required pattern="[A-Za-z0-9][A-Za-z0-9-]{0,38}" autocomplete="off" placeholder="my-company"></label></p>
<p><label>App name<br><input name="name" maxlength="34" value="RepoRealm ${randomBytes(2).toString("hex")}"></label></p><button>Continue</button></form>
<p class="note">You need to be an owner of the organization. Nothing here is stored on this server.</p>`,
    );
  });

  r.get("/setup/start", limit, (req, res) => {
    if (env.github) return res.redirect(302, "/setup");
    const org = typeof req.query.org === "string" && /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(req.query.org) ? req.query.org : null;
    const name = (typeof req.query.name === "string" ? req.query.name : "").replace(/[^\w .-]/g, "").trim().slice(0, 34) || `RepoRealm ${randomBytes(2).toString("hex")}`;
    if (!org) return res.redirect(302, "/setup");
    const state = randomBytes(18).toString("base64url");
    res.cookie(STATE_COOKIE, state, { httpOnly: true, sameSite: "lax", secure, maxAge: 15 * 60_000, path: "/setup" });
    const target = `https://github.com/organizations/${encodeURIComponent(org)}/settings/apps/new?state=${state}`;
    page(
      res,
      "Continue to GitHub",
      `<h1>Create ${esc(name)} for ${esc(org)}</h1><p>Read-only permissions: code, issues, pull requests, checks, and members. Webhooks go to <code>${esc(serverUrl)}/webhooks/github</code>.</p>
<form method="post" action="${esc(target)}"><input type="hidden" name="manifest" value="${esc(JSON.stringify(appManifest(serverUrl, env.clientUrl, name)))}"><button>Continue to GitHub</button></form>`,
    );
  });

  r.get("/setup/done", limit, async (req, res) => {
    if (env.github) return res.redirect(302, "/setup");
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const state = typeof req.query.state === "string" ? req.query.state : "";
    const expected = cookie(req, STATE_COOKIE) ?? "";
    res.clearCookie(STATE_COOKIE, { path: "/setup" });
    if (!expected || state !== expected || !/^[A-Za-z0-9_-]{8,100}$/.test(code)) return page(res, "Start again", `<h1>That didn't come from this setup</h1><p><a href="/setup">Start again</a>.</p>`, 400);
    try {
      const g = await fetch(`https://api.github.com/app-manifests/${code}/conversions`, { method: "POST", headers: { accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(15_000) });
      if (!g.ok) throw new Error(`GitHub answered ${g.status}`);
      const app = (await g.json()) as { id: number; slug: string; client_id: string; client_secret: string; webhook_secret: string; pem: string };
      const vars = envFromApp(app);
      const install = `https://github.com/apps/${encodeURIComponent(app.slug)}/installations/new`;
      page(
        res,
        "Almost done",
        `<h1>${esc(app.slug)} is ready</h1>
<p><b>These settings are shown only now</b> (GitHub won't show the private key again). Copy them all:</p>
<textarea readonly>${esc(vars.map(([k, v]) => `${k}=${v}`).join("\n"))}</textarea>
<ol><li>In Render, open this service → <b>Environment</b> → <b>Add from .env</b>, paste, and save. Render redeploys by itself.</li>
<li>When it's live, <a href="${esc(install)}">install the App on your organization</a> and choose <b>Only select repositories</b>.</li>
<li>Open <a href="${esc(env.clientUrl)}">RepoRealm</a> and sign in with GitHub as an organization owner.</li></ol>
<p class="note">Lost them? Make a new private key in the App's settings on GitHub, or delete the App and start again.</p>`,
      );
    } catch (err) {
      log.warn({ err }, "GitHub App setup failed");
      page(res, "Couldn't finish", `<h1>Couldn't finish</h1><p>GitHub didn't hand over the App's settings. <a href="/setup">Start again</a>.</p>`, 502);
    }
  });
  return r;
}
