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

Open http://localhost:5173/?guest=1 and play the ten **Demo guide** steps in order. Then check:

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

**Sign in with GitHub** signs you in as `mira`. Add `GOOGLE_FIXTURE=1` to `.env` and **Sign in with Google** appears; it signs
you in as Rosa Vale (`rosa@hollowmere.test`), a Google account that isn't on GitHub. She is turned away until someone lets her in:
an admin or a project manager adds her email in the **Portal**, or she opens an invite link. To be someone else, set `GITHUB_FIXTURE_LOGIN` in `.env`, restart the server, and
sign in from another browser profile: `tobias` (organization owner), `wren`, `oskar`, `pip`, or `nia` (not in the organization).

| Check | Expected |
|---|---|
| As `mira`, open the map | Her Guild and Crypts; unreadable ones say "Private repository" |
| Open the **Portal** (HUD button, or the Realm Map's Portal tab) as each person | `tobias`: Admin and Me; `mira` after the next step: Projects and Me; a Guildmaster: Team and Me; everyone else: Me only |
| As `tobias`, Portal → Admin: create project **Beacon**, make Mira its manager | Mira sees it without reloading |
| As `mira`, found a team and send a Raven for `nia` | A link, shown once |
| Open that link in a new profile with `GITHUB_FIXTURE_LOGIN=nia`, sign in | "Welcome! You joined…", and Nia lands in the team's Hall |
| As Nia, walk into a Crypt | Refused: being in a project doesn't open code |
| Open the same link again | "This invite isn't valid any more" |
| Send a Raven with no username; open it as `pip` | Mira is told, and must press **Let in** |
| As `tobias`, remove Nia from the company while she is online | She is out at once, and can't come back with the old link or a new one from Mira |
| As `mira`, try to make herself manager of another project, or change the GitHub team "Web" | Not offered |
| Sign in with Google (Rosa) before anyone has added her | "That Google account isn't on your company's list…"; no Player is made |
| As `tobias`, Portal → Admin → Who may sign in: add `@gmail.com` | Refused: anyone can get an address there |
| As `mira`, Portal → Projects: add `@hollowmere.test` | Refused: only an admin can allow a whole domain |
| As `mira`, add `rosa@hollowmere.test` for her Beacon team; sign in with Google as Rosa | Rosa lands in Mira's team's Hall; the entry says "let in 1"; every Crypt says "Private repository" |
| As `mira`, take Rosa out of the team; Rosa signs in again | She stays in the company but isn't put back in the team (an entry works once per person) |
| As Rosa (Google), open a Raven Mira sent with no username | Mira confirms her; Rosa gets the Hall, Tavern, and chat |
| Restart the server | Projects, teams, and members are still there |

## 4. Real GitHub (60 minutes)

1. A free GitHub organization with 3 teams, 3 repositories (one shared by two teams), and a CODEOWNERS file with `* @someone`.
2. Remove `GITHUB_FIXTURE=1` and create the read-only App:

```bash
pnpm --filter @reporealm/server setup:github-app --org <your-org>
```

3. Install the App on the organization, then run `pnpm --filter @reporealm/server webhooks` in a third terminal.

- [ ] Sign in; your teams are Guilds, and the CODEOWNERS user is the Keeper.
- [ ] Open an issue: a Gremlin. Open a pull request with a failing check: the Merge Lich.
- [ ] Remove someone from a team on GitHub: within about 10 seconds they leave its Hall.
- [ ] Invite a GitHub account that isn't in the organization. They join the team, and can't enter a private Crypt until you
      give them read access **on GitHub**.
- [ ] Add a repository to a project: only people with **maintain** or **admin** on GitHub may.
- [ ] `pnpm rr login`, then `pnpm rr test` with a failing test: a Ghost rises. Fix it: the Ghost goes.

The App must only ask for **read** permissions. If GitHub shows any write permission, stop and tell us.

### Real Google sign-in (15 minutes)

In Google Cloud Console make an OAuth client of type **Web application** with the redirect URI
`http://localhost:8787/auth/google/callback` (and later the Render URL plus `/auth/google/callback`). Put `GOOGLE_CLIENT_ID` and
`GOOGLE_CLIENT_SECRET` in `.env` and remove `GOOGLE_FIXTURE`. The consent screen may stay in **Testing** with your test users
added. Check: sign in with a Gmail account that isn't on the list (turned away), add its address in the Portal, sign in again
(let in, into the team you picked), and confirm no Crypt opens. Google must say the email is verified; an unverified one is never matched.

## 5. Kiro (45 minutes, about 60 credits)

We wrote these from Kiro's documentation and have not seen them run. Note exactly what happens; `docs/kiro.md` depends on it.

- [ ] Kiro IDE lists `ghost-hunter`, `lich-raider`, and `realm-oracle`. Ask `realm-oracle` to change a file: it can't.
- [ ] Ask `ghost-hunter` to edit `package.json`: refused.
- [ ] Hooks: after editing a file in `packages/shared/src/domain`, the rule 8 reminder appears, and not for other files. After a spec
      task, the property tests run. When Kiro stops, the Familiar says "Done".
- [ ] Powers → Add Custom Power → Import power from a folder → `powers/reporealm`. It installs, and `get_dungeon_state` answers.
- [ ] `pnpm rr familiar`, then **F** on a Ghost in the world. Answer its raised hand with **Y**. Does the terminal say
      "Using the ghost-hunter agent"? **Record this run for the video.**
- [ ] `docs/crew/town-crier.md`: make the Crew job and run it once. The notice appears in the Tavern.
- [ ] One small real task in Kiro Web.

## 6. Deploy (60 minutes, with the owner)

Render (Blueprint in `render.yaml`), Vercel (`packages/client`), and Neon branch `main`. Values are in the env checklist in
`progress/PROGRESS.md`. Check that the guest link works on a phone and in a private window.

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
