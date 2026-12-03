/**
 * Creates the RepoRealm GitHub App for local development in one click, using GitHub's
 * "app manifest" flow, and writes its settings to packages/server/.env:
 *
 *   pnpm --filter @reporealm/server setup:github-app [--org <organization>] [--name <app name>]
 *
 * 1. Opens a page on http://localhost:3456 that sends the manifest to GitHub.
 * 2. You confirm on GitHub; GitHub sends you back here with a one-time code.
 * 3. The code is exchanged for the App's id, keys, and webhook secret, saved to .env (mode 600).
 *
 * The App asks only for read permissions (architecture rule 6). Webhooks go to a new
 * smee.io channel, forwarded to your server by `pnpm --filter @reporealm/server webhooks`.
 */
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import SmeeClient from "smee-client";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const k = args.indexOf(`--${name}`);
  return k >= 0 ? args[k + 1] : undefined;
};
const org = flag("org");
const name = flag("name") ?? `RepoRealm dev ${randomBytes(2).toString("hex")}`;
const PORT = 3456;
const ENV_PATH = fileURLToPath(new URL("../.env", import.meta.url));

function readEnv(): Map<string, string> {
  const m = new Map<string, string>();
  if (!existsSync(ENV_PATH)) return m;
  for (const line of readFileSync(ENV_PATH, "utf8").split("\n")) {
    const k = line.indexOf("=");
    if (k > 0 && !line.trimStart().startsWith("#")) m.set(line.slice(0, k).trim(), line.slice(k + 1));
  }
  return m;
}

function writeEnv(updates: Record<string, string>): void {
  const lines = existsSync(ENV_PATH) ? readFileSync(ENV_PATH, "utf8").split("\n") : [];
  const seen = new Set<string>();
  const out = lines.map((line) => {
    const k = line.indexOf("=");
    const key = k > 0 ? line.slice(0, k).trim() : "";
    if (key in updates) {
      seen.add(key);
      return `${key}=${updates[key]}`;
    }
    return line;
  });
  for (const [k, v] of Object.entries(updates)) if (!seen.has(k)) out.push(`${k}=${v}`);
  writeFileSync(ENV_PATH, out.join("\n").replace(/\n*$/, "\n"), { mode: 0o600 });
  chmodSync(ENV_PATH, 0o600);
}

const env = readEnv();
const serverUrl = (env.get("SERVER_URL") ?? "http://localhost:8787").replace(/\/$/, "");
const smee = env.get("SMEE_URL") || (await SmeeClient.createChannel());
const state = randomBytes(16).toString("hex");

const manifest = {
  name,
  url: "https://github.com/sidharthaxy/RepoRealm",
  description: "RepoRealm: your organization as a shared Halloween world. Read-only.",
  hook_attributes: { url: smee, active: true },
  redirect_url: `http://localhost:${PORT}/done`,
  callback_urls: [`${serverUrl}/auth/github/callback`],
  // Public so it can be installed on an organization other than the one that owns it.
  public: true,
  request_oauth_on_install: false,
  default_permissions: { contents: "read", metadata: "read", issues: "read", pull_requests: "read", checks: "read", members: "read" },
  default_events: ["push", "issues", "pull_request", "pull_request_review", "check_suite", "member", "membership", "organization", "team", "team_add"],
};

const target = org ? `https://github.com/organizations/${encodeURIComponent(org)}/settings/apps/new?state=${state}` : `https://github.com/settings/apps/new?state=${state}`;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  if (url.pathname === "/") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><meta charset="utf-8"><title>Create the RepoRealm GitHub App</title>
<body style="font-family:system-ui;background:#120e18;color:#f4ead5;display:grid;place-items:center;height:100vh">
<form method="post" action="${esc(target)}" style="max-width:520px">
<h1>Create the RepoRealm GitHub App</h1>
<p>This creates <b>${esc(name)}</b> ${org ? `under the <b>${esc(org)}</b> organization` : "under your personal account"} with read-only permissions. GitHub will ask you to confirm.</p>
<input type="hidden" name="manifest" value="${esc(JSON.stringify(manifest))}">
<button style="font-size:20px;padding:10px 18px">Continue to GitHub</button>
</form></body>`);
    return;
  }
  if (url.pathname === "/done") {
    const code = url.searchParams.get("code") ?? "";
    if (url.searchParams.get("state") !== state || !/^[A-Za-z0-9_-]{8,100}$/.test(code)) {
      res.writeHead(400).end("State mismatch or missing code. Run the setup again.");
      return;
    }
    try {
      const r = await fetch(`https://api.github.com/app-manifests/${code}/conversions`, { method: "POST", headers: { accept: "application/vnd.github+json" } });
      if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
      const app = (await r.json()) as { id: number; slug: string; client_id: string; client_secret: string; webhook_secret: string; pem: string; html_url: string };
      writeEnv({
        GITHUB_APP_ID: String(app.id),
        GITHUB_APP_SLUG: app.slug,
        GITHUB_APP_CLIENT_ID: app.client_id,
        GITHUB_APP_CLIENT_SECRET: app.client_secret,
        GITHUB_WEBHOOK_SECRET: app.webhook_secret,
        GITHUB_APP_PRIVATE_KEY: app.pem.trim().replace(/\r?\n/g, "\\n"),
        SMEE_URL: smee,
        GITHUB_FIXTURE: "0",
      });
      const install = `https://github.com/apps/${app.slug}/installations/new`;
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(`<!doctype html><meta charset="utf-8"><body style="font-family:system-ui;background:#120e18;color:#f4ead5;padding:40px">
<h1>Done: ${esc(app.slug)} is ready</h1><p>Its settings are saved in packages/server/.env.</p>
<p>Next: <a style="color:#ffb444" href="${esc(install)}">install it on your test organization</a>, then restart the server.</p></body>`);
      console.log(`\nCreated GitHub App "${app.slug}" (id ${app.id}). Settings written to packages/server/.env.`);
      console.log(`Install it on your test organization: ${install}`);
      console.log("Then run, in separate terminals: pnpm dev:server · pnpm --filter @reporealm/server webhooks · pnpm dev\n");
      setTimeout(() => process.exit(0), 300);
    } catch (err) {
      res.writeHead(500).end(`Couldn't finish: ${(err as Error).message}. Run the setup again.`);
      console.error(err);
    }
    return;
  }
  res.writeHead(404).end();
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Open http://localhost:${PORT} in your browser to create the GitHub App${org ? ` for ${org}` : ""}.`);
  console.log(`Webhooks will arrive through ${smee}`);
});
