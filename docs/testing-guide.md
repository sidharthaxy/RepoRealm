# Testing guide for the teammate

You test; you don't build. Work top to bottom, use free tiers only, and report every problem in the format at the end.
**Never put keys in chat, issues, screenshots, or commits.** They go only into files that git ignores and into dashboards.

Time: about 3 hours. If you have less, do 1, 2, 3, 5, and 7.

## 0. Get the code

You need Node 20 or newer, git, and pnpm (`corepack enable pnpm` on your own laptop is fine).

```bash
git clone https://github.com/sidharthaxy/RepoRealm.git && cd RepoRealm && git checkout feat/realm-map
```

```bash
pnpm install
```

```bash
pnpm typecheck && pnpm lint && pnpm test
```

Expected: 808 tests pass and 100 are skipped (they need a database).

## 1. Offline demo, no keys (20 minutes)

```bash
pnpm dev
```

Open http://localhost:5173/?guest=1 and follow the **guided tour** that starts by itself (Settings → **Take the tour** to see it again), pressing **Show me** on each step that has it. Click a door's name board: you go straight through it. Then check:

- [ ] **Tab** opens the Realm Map; every place travels; **Esc** closes it.
- [ ] **Company** tab: create a project, make a manager, found a team, send a Raven, remove someone, archive and reopen.
- [ ] Settings → **Spookiness** Low, Normal, Max: fog, bats, and flicker change.
- [ ] **Town Crier** in the Tavern, and the **Bestiary** tab.
- [ ] Around each place there's ground, not black: grass, cobbles, lava rubble. In a Crypt's Lobby, creatures carry signs; in the Hall, walking up to a Portal says what waits inside.
- [ ] It stays smooth, and the browser console has no errors.

## 2. Database tests (30 minutes) — most important

These 100 tests and five migrations have **never run**. Expect some to fail; that is what we need to know.

1. Make a free project at [neon.tech](https://neon.tech) with branches `dev` and `test`.
2. Copy the **direct** URL of branch `test` (not the `-pooler` one). The tests empty every table in it, so never use `dev` or a real database.
3. In your terminal, with your own URL in place of the dots:

```bash
export TEST_DATABASE_URL="postgresql://..."
```

```bash
pnpm test 2>&1 | tee test-output.txt
```

Send the failing test names and messages. Remove the database URL from anything you send.

**Without Neon:** when the owner opens a pull request, GitHub Actions runs the same tests on its own Postgres for free. The
"CI" check shows the result.

## 3. Full stack with the pretend GitHub (40 minutes)

1. `cp packages/server/.env.example packages/server/.env`, then set `DATABASE_URL` (Neon `dev`, pooled), `DIRECT_URL` (Neon
   `dev`, direct), and `JWT_SECRET` (the output of `openssl rand -hex 32`). Keep `GITHUB_FIXTURE=1`.
2. Create the tables:

```bash
pnpm --filter @reporealm/server db:deploy
```

3. In two terminals:

```bash
pnpm dev:server
```

```bash
pnpm dev
```

New Realms are in **company mode** (Requirement 60): RepoRealm's GitHub App reads the code, and the Portal decides who is in
which project. Only the organization's owners come from GitHub; everyone else is let in from the Portal. (`ACCESS_MODE=github`
in `.env` brings back the v1 behaviour, where GitHub teams and each person's GitHub access decide.)

**Sign in with GitHub** signs you in as whoever `GITHUB_FIXTURE_LOGIN` names (default `mira`). Set it to `tobias` first (the
organization owner, so the first admin), restart the server, and sign in. To be someone else, change it, restart, and sign in
from another browser profile: `mira`, `wren`, `oskar`, `pip`, or `nia` (not in the organization). Add `GOOGLE_FIXTURE=1` and
**Sign in with Google** appears; it signs you in as Rosa Vale (`rosa@hollowmere.test`), who is turned away until someone lets
her in.

| Check | Expected |
|---|---|
| As `tobias`, open the **Portal** (HUD button, or the Realm Map's Portal tab) | Admin and Me tabs; Admin says which repositories are in no project yet |
| As `mira` (before anyone adds her) | Signed in, but "You aren't in a company here yet" |
| As `tobias`, Admin: create project **Beacon**, found a team **Beacon Crew**, add `spellbook-web` to Beacon | No GitHub permission asked; the repository leaves the "not in a project" list |
| As `tobias`, send a Raven for `mira` to Beacon Crew; open it as `mira` | She joins at once and lands in the Beacon Crew Hall; she can enter `spellbook-web` and no other Crypt |
| As `tobias`, make Mira Beacon's manager | Mira's Portal now has Projects and Me; she can add any repository to Beacon |
| As `tobias`, Admin → Who may sign in: add `@gmail.com` | Refused: anyone can get an address there |
| As `mira`, Projects: add `@hollowmere.test` | Refused: only an admin can allow a whole domain |
| Sign in with Google (Rosa) before she is on the list | "That Google account isn't on your company's list…"; no Player is made |
| As `mira`, add `rosa@hollowmere.test` for Beacon Crew; sign in as Rosa | Rosa lands in the Beacon Crew Hall and can enter `spellbook-web` (in company mode the project decides); the entry says "let in 1" |
| As `mira`, take Rosa out of Beacon Crew | Rosa's Crypt door closes at once; her next sign-in doesn't put her back in the team |
| As `tobias`, remove Mira from the company while she is online | She is out at once, and can't come back with an old link or one from a manager |
| Make someone a Guildmaster of Beacon Crew | Their Portal has Team and Me; they can invite and remove members |
| Restart the server | Projects, teams, members, and the sign-in list are still there |

## 4. Deploy and real GitHub, all in the browser (60 minutes, with the owner)

RepoRealm is web only: nobody runs a script to set it up or use it. Follow [docs/deploy.md](deploy.md) step by step:
Neon, Render (Blueprint), Vercel, then **`<Render URL>/setup`** to create the read-only GitHub App and paste its six
settings into Render. Use a free test organization with 2 or 3 repositories that have a GitHub Actions workflow running
tests, and a CODEOWNERS file with `* @someone`.

- [ ] `/setup` creates the App; GitHub shows **read** permissions only. If it shows any write permission, stop and tell us.
- [ ] After Render redeploys, `/setup` only says how to install it. Install it with **Only select repositories**.
- [ ] Sign in on the Vercel link as an organization owner: you are the admin. Your repositories are listed as "not in a project yet".
- [ ] Create a project and a team, add a repository: its Crypt appears, and the CODEOWNERS user (once in the project) is its Keeper.
- [ ] Invite a GitHub account (in the organization or not) and a Google account (by email): both land in the team and can
      enter only that project's Crypts.
- [ ] Push a failing test to `main`: when Actions finishes, a Ghost rises in that test file's Room (or in `.github/workflows`
      when the check names no file). Push the fix: it's banished. Nobody ran anything locally.
- [ ] Open an issue: a Gremlin. Open a pull request with a failing check: the Merge Lich.
- [ ] Add a repository to the App on GitHub (App settings → Repository access): it shows up in the Portal within seconds.
- [ ] On a phone and in a private window, the guest link works and the guided tour starts.

### Real Google sign-in (15 minutes)

In Google Cloud Console make an OAuth client of type **Web application** with the redirect URI
`<Render URL>/auth/google/callback`. Put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in Render's Environment. The consent screen may stay in **Testing** with your test users
added. Check: sign in with a Gmail account that isn't on the list (turned away), add its address in the Portal, sign in again
(let in, into the team you picked), and confirm no Crypt opens. Google must say the email is verified; an unverified one is never matched.

## 5. Kiro (45 minutes, about 60 credits)

We wrote these from Kiro's documentation and have not seen them run. Note exactly what happens; `docs/kiro.md` depends on it.

- [ ] Kiro IDE lists `ghost-hunter`, `lich-raider`, and `realm-oracle`. Ask `realm-oracle` to change a file: it can't.
- [ ] Ask `ghost-hunter` to edit `package.json`: refused.
- [ ] Hooks: after editing a file in `packages/shared/src/domain`, the rule 8 reminder appears, and not for other files. After a spec
      task, the property tests run. When Kiro stops, the Familiar says "Done".
- [ ] **Connect Kiro (the web-only way):** on the deployed site, Portal → Me → **Connect Kiro** → **Make a key for Kiro** →
      **Copy config**, paste into `~/.kiro/settings/mcp.json`. In a clone of a test repository, run Kiro CLI and ask it to
      "use the reporealm tools: get_dungeon_state for this repository, then fix a Ghost and report_progress as you go".
      With RepoRealm open in the browser in that Crypt, the Familiar appears and shows its progress. **Record this for the video.**
- [ ] Revoke the key in the Portal: Kiro's next call is refused.
- [ ] Powers → Add Custom Power → Import power from a folder → `powers/reporealm`, with `RR_SERVER_URL` and `RR_TOKEN` set. It installs, and `get_dungeon_state` answers.
- [ ] Optional, the local bridge: `pnpm rr familiar`, then **F** on a Ghost in the world. Answer its raised hand with **Y**.
- [ ] `docs/crew/town-crier.md`: make the Crew job and run it once. The notice appears in the Tavern.
- [ ] One small real task in Kiro Web.

## 6. Deploy

Done in section 4: Render, Vercel, and Neon from their dashboards ([docs/deploy.md](deploy.md)).

## 7. Report

One entry per problem:

```text
Where: (section and step)
What I did:
What I expected:
What happened: (message or screenshot, no keys)
Every time? yes / sometimes
```

List what passed too: an empty report looks the same as an untested one.
