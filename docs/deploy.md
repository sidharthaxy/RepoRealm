# Deploying RepoRealm (web only)

RepoRealm is a website. You set it up once in four web dashboards; after that, people only open a
link and sign in. Nobody installs anything or runs a script, except **Kiro CLI** for those who want
their agent in the world (step 6).

| Piece | Where | Cost |
|---|---|---|
| Website (the game in the browser) | Vercel | free |
| Game server (live world, sign-in, webhooks) | Render | free plan |
| Database | Neon | free |
| Reading your repositories | a read-only GitHub App you create from the server's setup page | free |

Vercel can't run the game server itself: the world needs connections that stay open, which Vercel's
functions don't keep. That's why the server is on Render.

## 1. Database (Neon), 5 minutes

Create a Neon project. Copy two connection strings: the **pooled** one (`DATABASE_URL`) and the
**direct** one (`DIRECT_URL`).

## 2. Game server (Render), 10 minutes

1. Render → **New** → **Blueprint** → pick this GitHub repository. It reads `render.yaml`.
2. Fill in when asked:
   - `DATABASE_URL`, `DIRECT_URL`: from Neon.
   - `CLIENT_ORIGIN`: your Vercel address (step 3), e.g. `https://reporealm.vercel.app`. You can come back and set it.
   - `SERVER_URL`: this service's own address, e.g. `https://reporealm-server.onrender.com`.
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`: your Google OAuth client (optional; Sign in with Google).
   - Leave the `GITHUB_APP_*` values empty: step 4 makes them.
3. Deploy. The database tables are created on the first deploy. Open `SERVER_URL/healthz`: it says ok.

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
