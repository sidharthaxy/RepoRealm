# RepoRealm v2: progress

> Update at the end of every task: the status board, "Now", the queues, and one line in the
> session log. The task list is `.kiro/specs/realm-v2/tasks.md`.

**Branch:** `feat/realm-map` (commit only; the owner pushes by hand, now also so the teammate can run the Kiro queue)
**Deadline:** 5 Dec 2026, 3:30 AM IST (4 Dec, 2:00 PM PT). Target submission: 4 Dec, 10 PM IST.
**Phase 5 (keys and launch) starts no later than 4 Dec, 2 PM IST.**

## Status board

| Phase | What | Priority | Status | Target (IST) |
|---|---|---|---|---|
| 0 | Set-up: rules, spec, progress | P0 | ✅ Done | 3 Dec, 3 AM |
| 1 | Realm Map, Room Map, clear navigation, Join_Card, Ask to join, Meet | P0 | ✅ Built (1.2 and 1.10 are in the Kiro queue) | 3 Dec, 6 PM |
| 2 | Keeper, `rr note`; Kiro: agents, Power, hooks, steering | P0 | ✅ Built: 2.1, 2.2, 2.4, 2.9 (2.3, 2.5–2.8 are in the Kiro queue, 2.10 in the owner queue) | 3 Dec, 11 PM |
| 3 | Creatures, wisps, glowing portals, Spookiness, Bestiary, keepers' props | P1 | ✅ Built (3.2 is in the Kiro queue) | 4 Dec, 11 AM |
| 4 | Town Crier, `post_notice`, Crew job | P1 | ✅ Built: 4.1, 4.3 (4.2, 4.4 are in the Kiro queue) | 4 Dec, 2 PM |
| 4b | Company, projects, teams (Req 51–53) | P1 | ✅ Built and unit tested; database parts wait for the teammate | 4 Dec, 11 AM |
| 4c | Themed surroundings, creatures in their Crypt, Google sign-in (Req 54–56) | P1 | ✅ Built; Google sign-in needs a real client to test | 4 Dec, 1 PM |
| 4d | Allowed sign-ins, role portals, name boards, company mode (Req 57–60) | P1 | ✅ Built and tested on Neon | 4 Dec, 3 PM |
| 5 | Keys, live checks, push, deploy, recording, write-up, video, submit | P0 | 🟨 5.1, 5.2, 5.11, 5.12 done: every database test passes on Neon; owner's keys, push, deploy next | 4 Dec, 10 PM |

Legend: ⬜ not started · 🟨 in progress · ✅ done · ⛔ blocked · ✂️ cut

## Now

- **Next `[Claude]` task:** none to build: fix what the teammate reports (5.2). Tasks 5.11–5.12 keep the local-only `CLAUDE.md` and `.claude/` out of tracked branch contents; local copies remain.
- **Working on:** — (waiting for the owner's keys and the teammate's report)
- **Owner's decisions, 3 Dec 23:30:** Claude Code builds everything, including the `[Kiro]` tasks; the teammate brings the keys and tests on their laptop; Phase 4b (company, projects, teams) is approved.
- **Owner's decision, 4 Dec, 2:15 PM (Requirement 64):** web only. Users open a link; the owner deploys from dashboards (docs/deploy.md); Kiro CLI is the only local install.
- **Owner's decision, 4 Dec, 1 PM (Requirement 60):** company mode by default: connect GitHub once with the App; admins and managers place repositories in Projects; Projects open Crypts.
- **Owner's request, 4 Dec noon (done in Phase 4d):** admins and project managers choose who may sign in with Google; a Portal for every role; names on boards above doors.
- **Blocked by:** nothing to build. Next: the owner adds the GitHub App and Google OAuth keys to `packages/server/.env`; the teammate follows `docs/testing-guide.md`.

## Kiro queue (closed: Claude Code builds these from 3 Dec, 23:30)

All built by Claude Code. The teammate checks them in real Kiro (`docs/testing-guide.md`, section 5).

| Task | Ready after | Status |
|---|---|---|
| 1.2 Property 17 (map) | 1.1 | ✅ built by Claude Code |
| 1.10 Property 18 (join and meet) | 1.7, 1.8, 1.9 | ✅ built by Claude Code |
| 2.3 Property 21 (Keepers) | 2.1, 2.2 | ✅ built by Claude Code |
| 2.5 Custom agents | now | ✅ built by Claude Code |
| 2.6 RepoRealm Power | now | ✅ built by Claude Code |
| 2.7 Hooks | 2.4 (`rr note`) | ✅ built by Claude Code |
| 2.8 Scoped steering | now | ✅ built by Claude Code |
| 3.2 Property 19 (creatures) | 3.1 | ✅ built by Claude Code |
| 4.2 Property 20 (digest) | 4.1 | ✅ built by Claude Code |
| 4.4 Crew job doc | 4.1, 4.3 | ✅ built by Claude Code |

## Owner queue (`[You]`)

| Task | When | Status |
|---|---|---|
| Push `feat/realm-map` so the teammate can pull it (branch only, no merge) | now, then after each phase | ⬜ |
| 2.10 One task in Kiro Web with a custom agent as a sub-agent | after 2.5 | ⬜ |
| 5.1 Neon branches and `.env` | start of Phase 5 | ✅ one Neon project: `neondb` (app) and `reporealm_test` (tests) on the same server; `packages/server/.env` filled in |
| 5.3 GitHub test org, dev App, live check | Phase 5 | ⬜ |
| 5.4 Push and merge | Phase 5 | ⬜ |
| 5.5 Deploy (Render, Vercel, variables, secrets) | Phase 5 | ⬜ |
| 5.6 Live Familiar recording; Crew job run | Phase 5 | ⬜ |
| 5.9 Video | Phase 5 | ⬜ |
| Tester report: what passed and what failed (`docs/testing-guide.md`) | 4 Dec, early | ⬜ |
| Replace or delete every `[TO FILL: …]` in `docs/kiro.md` (Kiro work not done yet) | before 5.10 | ⬜ |
| 5.10 Submit | by 4 Dec, 10 PM IST | ⬜ |

## Rules (short; full rules are in the local-only `CLAUDE.md`, not distributed)

1. Work only on `feat/realm-map`. Commit after each task. **Never push.**
2. **Install nothing on the laptop.** Only project dependencies into `node_modules`. If a tool is missing, stop and ask.
3. **No keys or accounts until Phase 5.** Use the offline Demo Realm and the fixture GitHub org; write migrations without a database; database tests skip themselves.
4. Before each commit: `pnpm typecheck && pnpm lint && pnpm test`.
5. Architecture rules in `.kiro/steering/architecture-rules.md` always apply.

## Env checklist (Phase 5; no paid AI keys anywhere)

Put values straight into files and dashboards, never into chat.

| Key | Where | From |
|---|---|---|
| `DATABASE_URL` | `packages/server/.env` | Neon branch `dev`, pooled URL (`-pooler`) |
| `DIRECT_URL` | `packages/server/.env` | Neon branch `dev`, direct URL |
| `TEST_DATABASE_URL` | shell when running tests | Neon branch `test`, direct URL |
| `JWT_SECRET` | `.env` (optional locally) | `openssl rand -hex 32` |
| `GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET`, `SMEE_URL` | `.env` (dev App) | `pnpm --filter @reporealm/server setup:github-app --org <test-org>` writes them; then remove `GITHUB_FIXTURE=1` |
| `DATABASE_URL`, `DIRECT_URL` | Render | Neon branch `main` |
| `CLIENT_ORIGIN`, `SERVER_URL` | Render | Vercel URL, Render URL |
| Production `GITHUB_APP_*`, `GITHUB_WEBHOOK_SECRET` | Render | A second App whose webhook is the Render URL; private key on one line with `\n` |
| `JWT_SECRET` | Render | Generated by the Blueprint |
| `VITE_SERVER_URL` | Vercel | Render URL |
| `SERVER_URL` (repository variable) | RepoRealm repo settings | Render URL (turns on keep-alive) |
| `RR_SERVER_URL`, `RR_TOKEN` | Secrets in the test-org repos | Render URL; `rr login` |
| Kiro login | the teammate's laptop | `kiro-cli login` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | `.env`, Render | Google Cloud OAuth client (Web), redirect `<SERVER_URL>/auth/google/callback`; optional |
| Not needed | — | `TURN_URLS`, `TURN_SECRET`, `VITE_GOOGLE_CLIENT_ID` (the same client ID would also turn on the Almanac's Google Calendar), `KIRO_API_KEY` |

## Kiro credit plan (500 credits on the teammate's account, model Auto)

| Use | Credits |
|---|---|
| Spec refinement of `realm-v2` in Kiro spec mode (optional) | 30 |
| Five property-test tasks (1.2, 1.10, 2.3, 3.2, 4.2) | 60 |
| Kiro-native tasks (2.5–2.8, 4.4) | 60 |
| Live Familiar runs with retakes for the video (5.6) | 120 |
| Kiro Crew job set-up and 3–4 runs | 40 |
| One Kiro Web task (2.10) | 25 |
| Agent-prompt hooks firing (keep matchers narrow) | 25 |
| Reserve | 140 |

Saving credits: click **Start task** on sub-tasks (typing "Execute task X" in chat costs an extra
request; clicking a parent task costs extra too); stay on Auto; check the usage panel after each phase.

## Baseline (3 Dec, before any v2 code)

`pnpm typecheck` and `pnpm lint` clean; `pnpm test`: 561 passed, 88 skipped (database tests), 0 failed.
Client build: first load `index` 489 kB (159 kB gzip), `WorldView` 456 kB (140 kB gzip), `local` (offline demo) 125 kB (39 kB gzip).
New UI should stay out of the first-load `index` chunk.

**pnpm on this laptop:** not installed. It runs through the already-installed corepack, with its binary, store,
and caches kept in `node_modules/.cache` (git-ignored). Before running `pnpm` in a shell here:
`export PATH="$PWD/node_modules/.cache/bin:$PATH"`. Deleting `node_modules` removes it; the owner can install pnpm 12.23.0 instead.

## Decisions

| Date | Decision | Why |
|---|---|---|
| 3 Dec | The map opens with **Tab**; M stays mute | M is already mute |
| 3 Dec | Joining a person **always asks first** | "Fun, not surveillance" |
| 3 Dec | No film or game characters; Headless Horseman as an original design of the 1820 folk figure | Copyright |
| 3 Dec | Creatures come only from GitHub facts (unreviewed PRs, bot dependency PRs, red main) | "Real state only" |
| 3 Dec | Architecture rule 13 allows agent-prompt hooks for guidance only | Needed for Kiro hooks v2 |
| 3 Dec | One **Keeper** per repository (CODEOWNERS default, Guildmaster or admin can change); never a permission | Clear ownership without a second permission system |
| 3 Dec | Admin-built Guilds (manual set-up) are roadmap only | Does not fit the deadline |
| 3 Dec | All keys and accounts at the end (Phase 5) | Owner's choice; build offline first |
| 3 Dec | Property tests and Kiro-native files are built in Kiro; features in Claude Code; the write-up says so | Honest Kiro story; credits |
| 3 Dec | Skip TURN (task 41) and real Google OAuth (task 54) | Guests can't use either |
| 3 Dec | No Kiro CLI on this Mac | Owner's choice |
| 3 Dec | `[Kiro]` tasks and live Kiro testing (2.10, 5.6) run on a teammate's laptop | The teammate has Kiro credits, the owner has none |
| 3 Dec | A Keeper must be able to read the repository, whoever CODEOWNERS lists; setting a Keeper also needs `canEnter`; clearing a manual one returns to the default | Property 21; Req 50.1 wins only among readers |
| 3 Dec | Keepers travel with the Area snapshot, not the layout; layouts carry a per-viewer key | A change redraws a label, not a Crypt; locked Portals differ per viewer |
| 3 Dec | Creatures are drawn by the Client from per-viewer facts, not shared entities | A shared entity would show a stale PR to someone who can't read its repository (Property 21) |
| 3 Dec | When a Realm loads, up to 20 would-be Horsemen per repository are checked for reviews once | Otherwise pull requests reviewed before RepoRealm was installed would be haunted |
| 3 Dec | Mummies and the Banshee stand in the Crypt's Lobby; tense music reuses the Lich track | A dependency PR or a suite names no Room; no new music files |
| 3 Dec | A small `CrierEvent` table (repository, kind, time; pruned after two days) holds the Town Crier's news | The design says the Server already records these counts, but nothing stored when a Ghost rose or fell |
| 3 Dec | The Crier counts only repositories its reader can read | Property 21 |
| 3 Dec | Claude Code builds the `[Kiro]` tasks too; the teammate only tests and brings free-tier keys | Owner's choice; `docs/kiro.md` must say so |
| 3 Dec | Companies, projects, and RepoRealm-made teams, with two keys: GitHub read is always required for a Crypt; RepoRealm can only narrow it | Owner's choice; replaces "admin-built Guilds are roadmap only" |
| 4 Dec | Database tests use a second database (`reporealm_test`) on the same Neon server, never `neondb` | The tests empty every table; one Neon project is enough |
| 4 Dec | Database tests stretch their time limits ×20 for a remote database (`DB_TIME_SCALE`) | Neon is ~0.4 s a query from this laptop; the limits were written for a local database |
| 4 Dec | Sign-in with Google beside GitHub; no email and password | No password storage or reset emails (no new service); invites gate who joins |
| 4 Dec | Creatures stand only in their own Crypt, with signs; Halls show a marker on the Portal | A Horseman riding a shared Hall didn't say which repository it meant |
| 3 Dec | Category stays Frankenstein | Matches the story |
| 3 Dec | pnpm runs repo-local through corepack; stay on pnpm, not bun | Lockfile, CI, Render, and hooks all use pnpm; owner chose it |
| 3 Dec | Performance: keep new work fast (lazy chunks, cheap map); no rewrites of existing code | Owner's choice; deadline |
| 3 Dec | A visitor brought by a card lands in the Foyer, never past the velvet rope | Found while moving invites onto cards; `canEnter` only allows the Foyer |
| 3 Dec | Cards never name a Crypt or War_Room their receiver can't enter ("in a Crypt") | Matches Property 21 |
| 3 Dec | Offline demo: the cast answer joins and Meets by their own Guild's access and go home after 4 minutes | Judges can try both without a second person |
| 3 Dec | The map's Tab key is taken only when no other panel is open; Shift+Tab still moves focus; arrow keys move on the map | Keyboard access |
| 3 Dec | Map `here` counts leave out Players who hide their location; a Guild's unreadable Crypt shows only "Private repository" with an opaque id | A count of 1 would reveal a hidden Player; matches Property 21 |

## Risks

- **The Neon password was pasted into a chat.** Reset it in the Neon console after the hackathon and update `.env`, Render, and CI.
- **Speed from India:** every database query is ~0.4 s from this laptop to Neon US-East, so a company change takes ~10 s here. Render (US) is much closer; pick the Render region nearest the Neon one.

- **GitHub App event:** a dev App made before Phase 3 must add the `pull_request_review` event by hand (the manifest has it now). Horsemen leave on reviews only with it.
- **Red main with several CI apps:** the Banshee follows the latest finished suite on the default branch, so one app's later success hides another's failure (Req 43.3 as written).
- **The agents, Power, hooks, and Crew prompt are built from the Kiro docs only**, like 2.9. Whether Kiro V3 lists custom agents as session modes is not documented; check it in the live run (5.6).
- **Five migrations** (`v2_keepers`, `v2_creatures`, `v2_crier`, `v2_company`, `v2_google`) have not run on a database yet; they and the 100 skipped database tests run on the teammate's laptop or in CI on a pull request (5.2). Expect some database tests to need fixing.

- **Keys at the end** compress Phase 5: push, deploy, live checks, recording, and video all fall on 4 Dec. Start Phase 5 by 2 PM IST even if Phase 3 or 4 is unfinished (cut line in `tasks.md`).
- **Testing happens only on the teammate's laptop.** The database, real GitHub, and Kiro have not been seen working with v2. If the laptop isn't available by 4 Dec, 2 PM IST, open a pull request so CI at least runs the database tests. Never describe a fake-agent run as a live Kiro run in the video or write-up.
- **Commit author:** set your own git name and email on the Mac before committing.

## Session log

| When (IST) | Task | Result | Commit |
|---|---|---|---|
| 3 Dec, 02:50 | 0.1–0.3 | Branch, rules, v2 spec, progress file | `576a73f` |
| 3 Dec, 03:30 | 0.3 | Keeper (Req 50, Property 21), task owners (Claude/Kiro/You), keys moved to Phase 5, env checklist, credit plan | (this commit) |
| 3 Dec, 03:39 | 1.1 | `MapView` request, `mapLayout`, 15 unit tests; baseline recorded; repo-local pnpm | (this commit) |
| 3 Dec, 03:42 | 1.3 | Realm Map panel (own chunk), Tab/Esc, arrow keys, travel, locked places with reasons, Waystones open it; checked offline | (this commit) |
| 3 Dec, 03:43 | 1.4 | Guilds & People tab replaces the Waystone Directory panel (T opens it); search waits for a pause in typing | (this commit) |
| 3 Dec, 03:45 | 1.5 | Room_Map: Rooms by health, markers, exit, you; click or Enter to walk there; checked offline | (this commit) |
| 3 Dec, 03:48 | 1.6 | Map button, HUD names and groups, leave-to-title in Settings, signposts at every door/Portal/exit, guest voice and Google rows hidden; checked offline | (this commit) |
| 3 Dec, 03:51 | 1.7 | One Join_Card: `sim/cards.ts`, `card` notification, `card:answer`, client queue with Y/N; invites, flares, knocks moved; visitors brought by a card land in the Foyer | (this commit) |
| 3 Dec, 03:54 | 1.8 | `join:ask`: one open request, always asks first, from People tab and cards; demo cast answer offline | (this commit) |
| 3 Dec, 03:56 | 1.9 | `meet` action with its Spot and people pickers; seats on accept; demo cast come by their own access and go home; checked offline | (this commit) |
| 3 Dec, 03:58 | 1.11 | Demo guide steps 8–10 (map, join, Meet), played offline in the browser; smoke test extended (runs in CI); README | (this commit) |
| 3 Dec, 21:18 | 2.1 | `defaultKeeper`, CODEOWNERS through `GitHubApi`, `Repo.keeperId`/`keeperSetBy` and `OrgMember.admin` in one migration, fixture and demo Keepers; DB tests written, skipped until Phase 5 | (this commit) |
| 3 Dec, 21:21 | 2.2a | Locked "Private repository" Portals per viewer; counts, trophies, notices, and messages name only readable repositories; Clients refetch a layout when it changes; War_Room layouts were refused by the Server (fixed) | (this commit) |
| 3 Dec, 21:27 | 2.2 | 2.2b: Keeper's name and portrait on signposts, Lobby plaque, map; "Ask the Keeper" (a Join_Card, also for GitHub access); `keeper:set` with `canSetKeeper`; checked offline in the browser | (this commit) |
| 3 Dec, 21:28 | 2.4 | `rr note <text> [--status] [--quiet]` through `report_progress`, scrubbed to 80 characters, quiet for hooks; README, steering, design | (this commit) |
| 3 Dec, 21:30 | 2.9 | A summon switches to `ghost-hunter` or `lich-raider` when Kiro advertises it as a session mode (V3); V2 launch flag documented; a flaky headless assertion fixed. Built from the Kiro docs, not yet seen live | (this commit) |
| 3 Dec, 21:34 | 3.1 | Creature facts reducer and `creaturesAt`, `Repo.creatureFacts` migration, webhooks (with `pull_request_review`), import on load, map counts; DB tests written, skipped | (this commit) |
| 3 Dec, 21:38 | 3.3 | Headless Horseman sprite and Hall ride, placed by the Client from per-viewer facts; opens the PR or a list; Keeper's notice; checked offline | (this commit) |
| 3 Dec, 21:40 | 3.4 | Will-o'-wisp three tiles ahead to claims and to whoever's card was accepted; path searched only when needed; checked offline | (this commit) |
| 3 Dec, 21:41 | 3.5 | Portals glow and swirl green when their Crypt is clean, purple when haunted, per viewer; checked offline | (this commit) |
| 3 Dec, 21:42 | 3.6 | Spookiness (Low, Normal, Max; Low with reduced motion) replaces Reduced effects; Bestiary tab with ten creatures; checked offline | (this commit) |
| 3 Dec, 21:43 | 3.7 | Mummy sprite, in the Crypt's Lobby (at most three creatures), opens its PR; placed with 3.3's code | (this commit) |
| 3 Dec, 21:44 | 3.8 | Witch Town Crier by the Tavern's notice board (opens the notices until 4.1's panel) and a Scarecrow by each Forest's Bounty Board; checked offline | (this commit) |
| 3 Dec, 21:45 | 3.9 | Banshee: tense music and green fog in a Crypt whose main is red, Keeper's notice; checked offline | (this commit) |
| 3 Dec, 21:46 | 3.10 | Moonlight shafts, floor fog in Halls, a low mist in Crypts, bats, flicker; capped, all scaled by Spookiness; checked offline at Max and Low | (this commit) |
| 3 Dec, 21:47 | 3.11 | One of each creature in the Demo Realm, back after a reset; snapshot hashes for every new sprite (Horseman, Mummy, Banshee, wisp, moonlight, crier, scarecrow); README | (this commit) |
| 3 Dec, 22:26 | 4.1 | Digest over stored news (repository, kind, time, no people), `CrierEvent` migration, per-viewer panel with the notice board; checked offline | (this commit) |
| 3 Dec, 22:27 | 4.3 | MCP `post_notice` tool and route (Zod, 10 an hour per token, membership by `canPostNotice`), creatures and last-24-hour counts in `get_dungeon_state`; route tested without a database | (this commit) |
| 3 Dec, 22:31 | 5.7 | docs/kiro.md rewritten: eight sections by judging question, who built what (v1 Kiro, v2 Claude Code), and [TO FILL] marks for Kiro work not done yet | (this commit) |
| 3 Dec, 22:32 | 5.8 | README and Devpost text: guest link placeholder, v2 features, how it differs from Gather, Pixel Agents, and CodeCity, Keeper, admin-built Guilds as roadmap, current counts | (this commit) |
| 3 Dec, 23:40 | 4.5 | Requirements 51–53, Property 22, Phase 4b tasks; principle 1, rule 5, and CLAUDE.md updated by the owner's decision | (this commit) |
| 3 Dec, 23:22 | 1.2 | Property 17 (map), written by Claude Code: 300 random worlds; a broken Guild filter fails it | (this commit) |
| 3 Dec, 23:22 | 1.10 | Property 18 (Join and Meet): random joins, Meets, flares, knocks, answers, access changes; a broken Sealed check fails it | (this commit) |
| 3 Dec, 23:22 | 3.2 | Property 19 (creatures): 500 random event orders against an independent oracle | (this commit) |
| 3 Dec, 23:22 | 4.2 | Property 20 (Town Crier): counts exact, no names, same whoever did it | (this commit) |
| 3 Dec, 23:25 | 2.5 | Agents ghost-hunter, lich-raider, realm-oracle in Kiro's V3 Markdown format (permissions rules), by Claude Code; not run in Kiro yet | (this commit) |
| 3 Dec, 23:25 | 2.6 | RepoRealm Power in Kiro's current plugin.json format; Requirement 47.1 updated; README install steps | (this commit) |
| 3 Dec, 23:25 | 2.7 | Hooks guard-domain (a command: tool hooks can't match paths), pbt-after-task, familiar-done; not fired in Kiro yet | (this commit) |
| 3 Dec, 23:25 | 2.8 | Scoped steering: forge-art, server-security, demo-script | (this commit) |
| 3 Dec, 23:25 | 4.4 | Crew job prompt and steps; not run yet | (this commit) |
| 3 Dec, 23:26 | 4.6 | Forest Creatures filtered per viewer in snapshots and deltas (ids too); resent when access changes; the shared-Forest risk is closed | (this commit) |
| 3 Dec, 23:28 | 4.7 | Project, ProjectManager, Invite, RemovedMember, RoleChange tables (migration 20261203190000 not run); sync touches only GitHub rows; DB tests written, skipped | (this commit) |
| 3 Dec, 23:31 | 2.3 | Property 21 (Keepers), by Claude Code: access unchanged by Keepers and settings; nothing of an unreadable repository in any view | (this commit) |
| 3 Dec, 23:31 | 4.8 | readableIn narrows GitHub's answer in playerAccess, Keepers included; role rules; Property 22 (five parts; mutations killed) | (this commit) |
| 3 Dec, 23:37 | 4.9 | applyCompany reducer (17 unit tests), socket action and request, companyWrites (pure), loadCompany/storeCompany; DB tests written, skipped | (this commit) |
| 3 Dec, 23:37 | 4.10 | Invite links (hash stored, single use, 7 days, named or confirmed), removal with tokens revoked and no way back by sync; DB tests written, skipped | (this commit) |
| 3 Dec, 23:40 | 4.11 | Company tab of the Realm Map (own 3 kB chunk), Raven links in the URL fragment, demo company per Guest; checked offline: team, Guildmaster, removal, invite, phone width | (this commit) |
| 3 Dec, 23:41 | 4.12 | docs/testing-guide.md; README, Devpost, and Kiro write-up updated for Phase 4b and for Claude Code writing the Kiro files; GITHUB_FIXTURE_LOGIN | (this commit) |
| 4 Dec, 01:55 | 4.13 | Requirements 54–56 (surroundings, creatures in their Crypt, Google sign-in) and Phase 4c tasks | (this commit) |
| 4 Dec, 10:42 | 4.14 | Themed ground around every Area (grass, cobbles, lava rubble, earth), its own soft light; lights masked to the rooms; lava breath by Spookiness; snapshot and seam tests; checked offline | (this commit) |
| 4 Dec, 10:44 | 4.15 | Horsemen, Mummies, Banshee only in their own Crypt's Lobby with signs; a Hall's Portal says what waits inside as you come near; Bestiary says where; checked offline | (this commit) |
| 4 Dec, 10:46 | 4.16 | Google sign-in on the Server: code flow with openid email profile, ID token issuer/audience/expiry checked, pretend Google (GOOGLE_FIXTURE=1), Players without GitHub never asked about on GitHub; migration v2_google (not run) | (this commit) |
| 4 Dec, 10:48 | 4.17 | Sign in with Google on the title screen when the Server offers it, Google wording for invites; README, Devpost, testing guide, render.yaml, env checklist | (this commit) |
| 4 Dec, 11:45 | 5.2 | Neon: migrations applied to `neondb` and `reporealm_test`; full stack checked (GitHub and Google sign-in, Company tab, invite with confirmation); fixed: players wait up to 90 s for a Realm, Company tab retries; company and creature database tests pass; the rest running | (this commit) |
| 4 Dec, 12:35 | 4.18 | Requirements 57–59 and Phase 4d tasks (owner's request: allowed sign-ins, role portals, name boards) | (previous commit) |
| 4 Dec, 12:36 | 4.19 | Names of doors, Portals, Halls, and War Rooms on wooden boards above the lintel, two lines at most; tests: no two boards overlap in any built-in layout; checked offline | (this commit) |
| 4 Dec, 12:40 | 4.20 | Allowed sign-ins: `allow:add`/`allow:remove` (admin: emails and company domains, never public ones; manager: emails for their own teams), `AllowedEmail` table and `Player.email` (migration v2_allowed_email), Google sign-in lets in only members, allowed verified emails, or invite holders; matching entries admit once per person; 12 unit tests, DB test written | (this commit) |
| 4 Dec, 12:43 | 4.21 | The Portal (Realm Map tab and HUD button): Admin, Projects, Team, Me tabs by role; who may sign in with Google; demo Guest has all four; README and testing guide; checked offline | (this commit) |
| 4 Dec, 13:25 | 4.22 | Requirement 60 (company mode), Property 23, tasks; owner's decision: connect GitHub once, Projects decide | (this commit) |
| 4 Dec, 13:25 | 4.23 | Company mode: `Realm.accessMode` (migration v2_access_mode; new Realms company, `ACCESS_MODE=github` for v1), sync of owners only and no GitHub-team Guilds, `readableInCompany`, `canPlaceRepo`, Portal lists repositories in no project; Property 23, unit tests, DB test; testing guide rewritten | (this commit) |
| 4 Dec, 13:25 | 5.2 | Every database test passes on Neon: time limits stretch for a far database (webhook re-check, hellos, stream grace and acks), `rr stream` test waits for a signal file instead of a timer, Player `email` field | (this commit) |
| 4 Dec, 13:25 | 4.24 | Roomier rooms: Crypt Lobby 16, rooms 9–14 a side; Hall at least 22×19, Tavern 25×20, War Room 18×15; backdrop snapshot accepted after a look | (this commit) |
| 4 Dec, 13:32 | 4.25 | Looking around (Requirement 61): two-finger scroll and wheel pan, pinch zooms one step and not the page, press-and-drag looks around, click still walks; zoom and Back-to-you buttons beside Settings; ResizeObserver so the world fills a resized pane (the black band); unit tests; checked offline | (this commit) |
| 4 Dec, 13:39 | 4.26 | Rooms as bright as before 4.14: the light layer's mask (which dropped its multiply blend and dimmed every room) is gone; the ground is drawn over the lit scene with the world's shape erased from it; Crypt lava ground kept as dim as before; checked offline in a Hall and a Crypt | (this commit) |
| 4 Dec, 13:55 | 4.27 | Guided tour (Requirement 62): 15 steps with a gold ring and a bobbing arrow on HUD buttons, the player, a name board, the Ghost, the Lich, the Familiar; Show me plays the Demo_Realm moments; starts once, Settings → Take the tour; Demo guide panel removed. Name boards are clickable (`door` action, same rules as walking in); HUD boxes no longer catch clicks meant for boards; tests; checked offline | (this commit) |
| 4 Dec, 14:04 | 4.28 | Talk to someone (Requirement 63): E next to a signed-in teammate joins voice (prompt says so), Talk (voice) on every card (Guests are told voice is for signed-in teammates), "Voice is on" banner with who can hear, breathing green ring on the live microphone; no new keys needed (public STUN; TURN stays optional); tests; checked offline | (this commit) |
| 4 Dec, 14:29 | 4.29 | Web only (Requirement 64): `POST /mcp` serves the MCP tools to Kiro CLI over Streamable HTTP with a Repo_Token; Portal → Me → Connect Kiro makes a key and the Kiro config; a Kiro tool call brings the Familiar (10 quiet minutes send it home); Ghosts from failing GitHub Actions on main (annotations, at most 40, green banishes); `/setup` makes the read-only GitHub App from the browser; `docs/deploy.md`; Power uses the remote endpoint; tests and a DB test | (this commit) |
| 4 Dec, 14:44 | 4.30 | The world's render targets are dynamic, so their sprites follow every zoom and resize (before: rooms cut at the right and bottom, black past the ground, boards off their doors); press on your own character and drag to walk it there, to the exact spot under the pointer; checked offline | (this commit) |
| 4 Dec, 14:48 | 4.31 | Dragging your character shows it: a green tint and a big pulsing green ring at its feet while held, gone on release; ring art drawn by the Forge, tested; checked offline | (this commit) |
| 4 Dec, 15:30 | 4.32 | Private calls (Requirement 65): E next to a signed-in teammate or **Call privately** on their card sends a request card; on Talk, the two hear only each other (a voice group of two), others see a lock and hear nothing; a call bar with a timer and Hang up; ends on hang up, more than 8 tiles apart, a different place, a Sealed Chamber, leaving voice, or leaving; the old Talk is now **Room voice**; tests incl. a property that nobody else hears a call; checked offline | (this commit) |
| 4 Dec, 15:45 | 4.33 | Room voice switch under the clock (signed-in only): On joins voice (hear and speak), Off closes it both ways, releases the microphone, and ends a private call; checked signed in on the local server | (this commit) |
| 4 Dec, 15:46 | 5.11 | Stop tracking local-only `CLAUDE.md`; its ignored copy remains on this machine and won't appear in the branch's latest snapshot | (this commit) |
| 4 Dec, 15:52 | 5.12 | Stop tracking local-only `.claude/`; its ignored copy remains on this machine and won't appear in the branch's latest snapshot | (this commit) |
| 4 Dec, 18:25 | 5.13 | Merged the teammate's "Message box expand option" from main (fast-forward, checks pass); the GitHub App made by `/setup` is now public so any organization can install it; deploy guide says how to make an older App public | (this commit) |
| 4 Dec, 18:46 | 5.14 | `render.yaml`: free plan has no pre-deploy command, so `prisma migrate deploy` runs before start; region Ohio next to Neon us-east-2; deploy guide asks for the Google values | (this commit) |
| 4 Dec, 20:00 | 5.15 | Render asked for a card, so the server goes on a Hugging Face Docker Space: `deploy/huggingface/{Dockerfile,README.md}` (clones the public repo, installs only the server, migrates, starts on 7860 as user 1000); production start checked on port 7860 (`/healthz`, `/setup`); deploy guide step 2a; app URL filled in | (this commit) |
| 4 Dec, 20:45 | 5.16 | Owner's decision: no hosted server (Render wanted a card, the Hugging Face Space was too small). The public link is the guest Demo Realm; the full version is self-hosted on a company's own infrastructure and recorded locally on a real organization; `deploy/huggingface/` removed; README, Devpost, and deploy guide say so | (this commit) |
| 4 Dec, 22:10 | 5.17 | One-tunnel sharing for the live recording: Vite proxies `/api`, `/auth`, `/healthz`, `/mcp`, `/setup`, `/webhooks`, `/socket.io` (WebSocket) to localhost:8787 and allows `.devtunnels.ms` hosts; checked `/healthz` and a Socket.io handshake through 5173, a tunnel host accepted and another host refused | (this commit) |
| 4 Dec, 23:25 | 5.18 | New pull requests show at once (owner's request for the live demo): `reviewPeriodMs` 0, so an open, non-draft PR waiting for review brings a Headless Horseman immediately; timing tests keep an explicit 72 h; Requirement 43.1, README, Devpost updated; 890 tests pass; running server restarted by itself | (this commit) |
| 4 Dec, 23:30 | 5.19 | Owner's request: clicking a Gremlin, Merge Lich, Horseman, or Mummy opens its issue or PR on GitHub in a new tab (several PRs: the list), the Banshee opens Actions; only for signed-in Players (the Demo Realm's repos aren't real) and only github.com addresses; hand cursor on hover; `game/links.ts` with 5 tests; 895 tests pass | (this commit) |
| 4 Dec, 23:36 | 5.20 | Owner's request: creatures wander and pause. Client `world/wander.ts`: Gremlins, Ghosts, Mummies, the Banshee (0.8), and the Lich (0.5) walk to a free spot within 1.4 tiles (2 on Max), rest 2–5 s, repeat; only the drawing moves, around the host's position; none on Spookiness Low, while claimed, or while replaying. Server: Forest creatures walk 5.5 s and rest 3.5 s on their own beat (`forestBeat`, path continues where it stopped). 12 new tests incl. a property; 903 pass | (this commit) |
| 5 Dec, 01:29 | 5.21 | Found while taking blog screenshots: `clearArea` destroyed the glow layer but kept `wispSprite`, so the next wisp (after a Join_Card or a claim, in a new Area) threw in `drawWisp`. Now reset with the walk marker; checked in headless Brave: accept a Meet, travel, no error | (this commit) |
| 5 Dec, 01:29 | 5.22 | Medium post `docs/blog/reporealm-medium.md` (casual, credits Dhrutinandan and Sidhartha) with nine screenshots in `docs/blog/img/`, taken from the offline Demo Realm in headless Brave over the DevTools protocol (no installs) | (this commit) |
| 5 Dec, 01:37 | 5.23 | README updated (owner's request: no to-do lists): Status says what is built and what was checked live on a real organization; new sections for clicking and wandering creatures, the Forest's labels, chat Expand, and sharing a local run through a VS Code tunnel; self-hosted hosting wording; Contents links fixed; team credited and the blog linked | (this commit) |
| 5 Dec, 01:44 | 5.24 | Owner's report: summoned Kiro ran off and had to be followed by hand. Cause: summons took the Crypt's first Ghost. Now `summonOrder` (own Room, then nearest) for the demo Familiar and real Kiro (`summonTarget`), real Kiro walks to the target's Room, the Familiar walks a little slower than a Player (3.9) and waits beyond 6 tiles ("This way!", resumes within 3.5), and the client follows it (`followFamiliar.ts`) until it is at work beside you; keys, clicks, and drags stop it. 9 new tests; 912 pass. Checked in headless Brave: a Ghost 40 tiles away, the Player followed 2–2.5 tiles behind and stopped beside Kiro as it began work | (this commit) |
