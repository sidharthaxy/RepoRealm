# Deploying RepoRealm (web only)

RepoRealm is a website. You set it up once in four web dashboards; after that, people only open a
link and sign in. Nobody installs anything or runs a script, except **Kiro CLI** for those who want
their agent in the world (step 6).

| Piece | Where | Cost |
|---|---|---|
| Website (the game in the browser) | Vercel | free |
| Game server (live world, sign-in, webhooks) | a Hugging Face Space (Docker), or Render | free, no card (Render may ask for one) |
| Database | Neon | free |
| Reading your repositories | a read-only GitHub App you create from the server's setup page | free |

Vercel can't run the game server itself: the world needs connections that stay open, which Vercel's
functions don't keep. That's why the server runs on its own: on a Hugging Face Space (step 2a, free,
no card) or on Render (step 2).

## 1. Database (Neon), 5 minutes

Create a Neon project. Copy two connection strings: the **pooled** one (`DATABASE_URL`) and the
**direct** one (`DIRECT_URL`).

## 2a. Game server on a Hugging Face Space (free, no card), 10 minutes

The two files are in `deploy/huggingface/`. The Space downloads this (public) repository from GitHub
and builds it on Hugging Face's machines; nothing is installed on your computer.

1. huggingface.co → **New Space** → name `reporealm-server` · SDK **Docker** · template **Blank** ·
   hardware **CPU basic (free)** · visibility **Public** (GitHub's webhooks and the website must reach it).
2. **Files** → **+ Add file → Create a new file**: `Dockerfile`, paste `deploy/huggingface/Dockerfile`,
   commit. Then open `README.md` in the Space, replace it with `deploy/huggingface/README.md`, commit.
3. **Settings → Variables and secrets** → **New secret** for each (same names as in step 2 below):
   `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET` (run `openssl rand -hex 32`), `SERVER_URL` =
   `https://<user>-reporealm-server.hf.space` (the address under **⋮ → Embed this Space → Direct URL**),
   `CLIENT_ORIGIN` = your Vercel address, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
4. The Space builds (5–10 minutes; **Logs** shows it) and starts. Open `SERVER_URL/healthz`: it says ok.
   Changing a secret restarts the Space. New code on GitHub `main`: **Settings → Factory rebuild**.
5. Free Spaces sleep after about two days without visitors; the first visit wakes them.

Then continue with step 3. In step 4, paste the six GitHub values as six **secrets** in the Space
(the private key as one line with `\n`, exactly as shown).

## 2. Game server (Render), 10 minutes

Use **New → Web Service** (free, no card). (A Blueprint from `render.yaml` sets the same things but
Render asks for a card for Blueprints.)

1. Render → **New** → **Web Service** → this GitHub repository, branch `main`.
2. Settings:
   - **Name** `reporealm-server` · **Region** the one nearest your Neon database (Ohio for us-east-2) · **Language** Node · **Root Directory** empty · **Instance type** Free
   - **Build Command** `corepack enable && pnpm install --frozen-lockfile --filter @reporealm/server... && pnpm --filter @reporealm/server db:generate`
   - **Start Command** `pnpm --filter @reporealm/server db:deploy && pnpm --filter @reporealm/server start` (creates or updates the database tables, then starts)
3. **Environment Variables:**
   - `NODE_VERSION` `24` · `NODE_ENV` `production` · `COREPACK_ENABLE_DOWNLOAD_PROMPT` `0` · `LOG_LEVEL` `info`
   - `JWT_SECRET`: click **Generate** (or any random 64 characters).
   - `DATABASE_URL` (Neon, pooled), `DIRECT_URL` (Neon, direct).
   - `SERVER_URL`: this service's address, e.g. `https://reporealm-server.onrender.com`.
   - `CLIENT_ORIGIN`: your Vercel address (step 3); set a placeholder and come back.
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`: your Google OAuth client (optional; Sign in with Google).
   - Leave the `GITHUB_APP_*` values out: step 4 makes them.
4. **Advanced → Health Check Path** `/healthz`. Create the service. Open `SERVER_URL/healthz`: it says ok.

## 3. Website (Vercel), 5 minutes

1. Vercel → **Add New Project** → this repository → **Root Directory** `packages/client`.
2. Environment variable `VITE_SERVER_URL` = your Render address.
3. Deploy, then put the Vercel address in Render's `CLIENT_ORIGIN` if you haven't.

The guest Demo Realm already works: open the Vercel link and click **Enter as Guest**.

## 4. Connect GitHub, 5 minutes, all in the browser

1. Open **`SERVER_URL/setup`**.
2. Type your organization's GitHub name and press **Continue**, then **Continue to GitHub**, then
   **Create GitHub App** on GitHub. The App asks only for read permissions.
3. GitHub sends you back to a page with six settings. Copy them all, then in Render → this service →
   **Environment** → **Add from .env**, paste, and save. Render redeploys by itself.
4. Open `SERVER_URL/setup` again and click **Install it on your organization**. Choose
   **Only select repositories** and tick the ones RepoRealm may read.

You create the App **once** for the whole deployment. It is public and read-only, so any other
company (or a reviewer) connects their own organization from the Portal with **Install it**: no
keys, no Render changes. (An App made by an earlier version of `/setup` is private: on GitHub, open the App →
**Advanced** → **Make public**.)

## 5. Sign in and set up the company, 10 minutes

1. Open the Vercel link and **Sign in with GitHub** as an organization owner: you are the first admin.
2. Open the **Portal** (the HUD button). In **Admin**: create a project, found a team, add repositories to
   the project, and choose project managers.
3. Let people in: in **Who may sign in with Google**, add their emails or your company's domain, or send
   them an invite link (a Raven) from a team. GitHub accounts can use invite links too.

Optional, **Sign in with Google**: in Google Cloud Console make an OAuth client (Web application) with the
redirect URI `SERVER_URL/auth/google/callback`, then put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in
Render's Environment.

### Where the monsters come from

| Monster | Comes from | Anyone runs anything? |
|---|---|---|
| Ghosts | failing GitHub Actions checks on the main branch (each failure GitHub reports, in its file's Room) | no |
| Merge Lich | a pull request whose checks fail | no |
| Gremlins | open issues | no |
| Headless Horsemen, Mummies, the Banshee | pull requests waiting for review, dependency updates, red main | no |

## 6. Kiro (each developer who wants it), 2 minutes

1. Install Kiro CLI (the only thing on a computer).
2. In RepoRealm, open the **Portal** → **Me** → **Connect Kiro** → **Make a key for Kiro**, then **Copy config**.
3. Paste it into `~/.kiro/settings/mcp.json` (or `.kiro/settings/mcp.json` in a project).
4. In a project folder, start Kiro and ask it to use the reporealm tools: it reads the Crypt, fixes a
   Ghost, and your Familiar shows what it's doing in the world. The key can be revoked in the same place.

## Afterwards

- Each push to `main` redeploys Render and Vercel by themselves.
- Rotate the Neon password if it was ever shared in a chat or a document.
