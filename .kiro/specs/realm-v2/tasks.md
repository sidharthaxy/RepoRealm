# Implementation Plan: RepoRealm v2

## Overview

Five phases on branch `feat/realm-map`. Commit after every task; never push (the owner pushes in
Phase 5). Rules: `CLAUDE.md` and `.kiro/steering/workflow-rules.md`. Status board, Kiro queue, and
session log: `progress/PROGRESS.md`.

**Deadline:** 4 Dec 2026, 2:00 PM PT = **5 Dec, 3:30 AM IST**. Target submission: **4 Dec, 10 PM IST**.
**Phase 5 (keys and launch) must start no later than 4 Dec, 2 PM IST.**

**Who does each task**
- `[Claude]` Claude Code builds it.
- `[Kiro]` was: run it in Kiro. From 3 Dec, 23:30 the owner asked Claude Code to build these too; the
  write-up says so. The teammate tests everything on their laptop.
- `[You]` The owner does it (accounts, keys, recordings, pushing).

**Priorities:** `[P0]` must ship · `[P1]` should ship · `[P2]` only if time is left.

**Every `[Claude]` task ends with:** `pnpm typecheck && pnpm lint && pnpm test` green, the box ticked,
`progress/PROGRESS.md` updated, and a commit `P<phase>.<task>: …`.

**No keys until Phase 5.** Build against the offline Demo Realm and the fixture GitHub organization;
write migrations without a database (see design, "Building without accounts or keys"); database
integration tests skip themselves until Phase 5.

## Tasks

### Phase 0: Set-up (done)

- [x] 0.1 Branch `feat/realm-map`; local `packages/server/.env` from the example (git-ignored)
- [x] 0.2 Rules: `CLAUDE.md`, `.claude/settings.json`, `.kiro/steering/workflow-rules.md`; architecture rule 13 updated
- [x] 0.3 Spec `realm-v2` (requirements 37–50, design, properties 17–21), task plan, `progress/PROGRESS.md`

### Phase 1: One way to travel, one way to meet [P0]

- [x] 1.1 `[Claude]` `MapView` request in the shared `RealmSim` (places, counts, `enter` from `canEnter`, people, rooms) and `mapLayout` in `shared/src/layout/map.ts`, with unit tests [P0]
  - _Requirements: 37.2–37.7, 38.2_
- [x] 1.2 `[Kiro]` Write the property test for the map [P0]
  - **Property 17: The map never offers what access denies**
  - _Requirements: 37.6, 37.7, 40.1_
- [x] 1.3 `[Claude]` `RealmMap.tsx`: Realm tab, "You are here", click to travel, greyed places with reasons; Tab and Esc in `WorldView.tsx`; Waystones open it [P0]
  - _Requirements: 37.1, 37.5, 37.6, 37.7, 37.9_
- [x] 1.4 `[Claude]` People tab: move `DirectoryPanel` in (search, Visit Foyer, Knock, Alliances) [P0]
  - _Requirements: 37.8_
- [x] 1.5 `[Claude]` Room_Map inside a Crypt: Rooms by health, markers, click to walk [P0]
  - _Requirements: 38.1–38.3_
- [x] 1.6 `[Claude]` Clear navigation: HUD names and groups, "Map" button, leave-to-title in Settings, door and portal signposts, hide guest dead ends [P0]
  - _Requirements: 39.1–39.4_
- [x] 1.7 `[Claude]` One Join_Card: `cards` on the Server side of `RealmSim`, `card` notification, `JoinCard.tsx` with a queue; invites, flares, and knocks moved onto it [P0]
  - _Requirements: 42.1–42.4_
- [x] 1.8 `[Claude]` Ask to join: `join:ask` action, from the People tab and Adventurer_Cards [P0]
  - _Requirements: 40.1–40.4_
- [x] 1.9 `[Claude]` Meet: Spot picker, people picker (≤ 8), `meet` action, seat on accept [P1]
  - _Requirements: 41.1–41.5_
- [x] 1.10 `[Kiro]` Write the property test for Join and Meet [P0]
  - **Property 18: Join and Meet never move anyone where they can't go**
  - _Requirements: 40.3, 40.4, 41.3, 41.5, 42.4_
- [x] 1.11 `[Claude]` Demo Realm: Demo guide steps for the map, a join, and a Meet; checked offline [P0]
  - _Requirements: 37.9_

### Phase 2: Keepers and deeper Kiro [P0]

- [x] 2.1 `[Claude]` Keeper domain: `defaultKeeper` in `shared/src/domain/keeper.ts`, CODEOWNERS read through `GitHubApi`, `Repo.keeperId` and `keeperSetBy` (migration written without a database), fixture and demo Keepers [P0]
  - _Requirements: 50.1, 50.6_
- [x] 2.2 `[Claude]` Keeper in the world: `keeper:set` action with its permission check, Portal signpost, Lobby plaque, map card, "Ask the Keeper", locked "Private repository" Portals [P0]
  - 2.2a Locked "Private repository" Portals: layouts, counts, notices, and messages name only repositories the viewer can read
  - 2.2b Keeper shown on signposts, the Lobby plaque, and the map; "Ask the Keeper"; `keeper:set`
  - _Requirements: 50.2–50.5_ (50.4's notices come with the creatures in Phase 3)
- [x] 2.3 `[Kiro]` Write the property test for Keepers [P0]
  - **Property 21: Keepers and admin settings never change access**
  - _Requirements: 50.2, 50.5_
- [x] 2.4 `[Claude]` `rr note <text>` CLI command through the existing `report_progress` route, with tests [P0]
  - _Requirements: 49.3_
- [x] 2.5 `[Kiro]` Custom agents `.kiro/agents/ghost-hunter.md`, `lich-raider.md`, `realm-oracle.md` with scoped tools and write paths [P0]
  - _Requirements: 48.1, 48.2_
- [x] 2.6 `[Kiro]` RepoRealm Power: `powers/reporealm/POWER.md`, `mcp.json`, `steering/`; README install steps [P0]
  - _Requirements: 47.1, 47.2_
- [x] 2.7 `[Kiro]` Hooks `guard-domain.json` (Pre Tool Use, agent prompt, narrow matcher), `pbt-after-task.json` (Post Task Execution), `familiar-done.json` (Stop → `rr note`) [P0]
  - _Requirements: 49.1–49.3_
- [x] 2.8 `[Kiro]` Scoped steering: `forge-art.md` (fileMatch), `server-security.md` (fileMatch), `demo-script.md` (manual) [P0]
  - _Requirements: 49.4_
- [x] 2.9 `[Claude]` Summon prompts name an agent when `kiro-cli acp` supports it (check the Kiro docs; never run `kiro-cli` in tests); otherwise document it [P1]
  - _Requirements: 48.3_
- [ ] 2.10 `[You]` One real task in Kiro Web with a custom agent as a sub-agent; notes for the write-up [P1]

### Phase 3: A more haunted world that stays calm [P1]

- [x] 3.1 `[Claude]` `domain/creatures.ts` facts reducer and `creaturesAt`; config defaults; `Repo.creatureFacts` migration (no database); webhook routing for `pull_request`, `pull_request_review`, `check_suite`; manifest event; `familiarImports.test.ts` covers it [P1]
  - _Requirements: 43.1–43.4, 43.7_
- [x] 3.2 `[Kiro]` Write the property test for creatures [P1]
  - **Property 19: Creatures follow GitHub facts exactly**
  - _Requirements: 43.1, 43.2, 43.3, 43.6_
- [x] 3.3 `[Claude]` Headless Horseman sprite (original design) and Hall ride loop; opens the PR; map counts; notice to the Keeper [P1]
  - _Requirements: 43.5, 43.6, 50.4_
- [x] 3.4 `[Claude]` Will-o'-wisp guide to claims and Join_Card destinations [P1]
  - _Requirements: 44.1_
- [x] 3.5 `[Claude]` Portal glow by Crypt health [P1]
  - _Requirements: 45.2_
- [x] 3.6 `[Claude]` Spookiness setting (Low default with reduced motion) and the Bestiary tab [P1]
  - _Requirements: 45.3, 45.4_
- [x] 3.7 `[Claude]` Mummy sprite and placement [P1]
  - _Requirements: 43.2, 43.5_
- [x] 3.8 `[Claude]` Witch (Town Crier) and Scarecrow (Bounty_Board) props and zones [P1]
  - _Requirements: 44.2, 44.3_
- [x] 3.9 `[Claude]` Banshee sprite; tense music and green fog while main is red; notice to the Keeper [P2]
  - _Requirements: 43.3, 50.4_
- [x] 3.10 `[Claude]` Ambience: moonlight shafts, floor fog, bats, candle flicker, scaled by Spookiness [P2]
  - _Requirements: 45.1_
- [x] 3.11 `[Claude]` Demo Realm: one of each creature; Sprite Forge snapshot hashes for every new sprite [P1]
  - _Requirements: 43.8_

### Phase 4: Town Crier and Kiro Crew [P1]

- [x] 4.1 `[Claude]` `domain/crier.ts` digest and the Witch's panel [P1]
  - _Requirements: 46.1, 46.2_
- [x] 4.2 `[Kiro]` Write the property test for the digest [P1]
  - **Property 20: The Town Crier carries no personal data**
  - _Requirements: 46.1, 46.2_
- [x] 4.3 `[Claude]` MCP `post_notice` tool and Server route (Zod, rate limit, membership), with tests [P1]
  - _Requirements: 46.3_
- [x] 4.4 `[Kiro]` `docs/crew/town-crier.md`: the Crew scheduled-job prompt and set-up steps [P1]
  - _Requirements: 46.4_

### Phase 4b: Company, projects, and teams [P1]

Owner approved 3 Dec, 23:30. Offline and unit-tested here; the teammate runs the database parts.

- [x] 4.5 `[Claude]` Requirements 51–53, Property 22, rules and progress updated [P1]
- [x] 4.6 `[Claude]` Forest creatures and Bounty_Board items per viewer [P1]
  - _Requirements: 53.3_
- [x] 4.7 `[Claude]` Tables, migration, and a sync that touches only GitHub rows [P1]
  - _Requirements: 51.5, 52.4_
- [x] 4.8 `[Claude]` `readableIn` and role rules in `shared/src/access.ts`; property test for Property 22 [P1]
  - _Requirements: 51.1–51.4, 53.1, 53.2_
- [x] 4.9 `[Claude]` Projects, Guilds, and roles on the Server (`http/company.ts`), through the Event_Queue [P1]
  - _Requirements: 51.1–51.4, 51.6_
- [x] 4.10 `[Claude]` Invites and removal [P1]
  - _Requirements: 52.1–52.5_
- [x] 4.11 `[Claude]` Company panel and the Demo Realm company [P1]
  - _Requirements: 53.4_
- [x] 4.12 `[Claude]` `docs/testing-guide.md` for the teammate: keys, database, GitHub, Kiro, what to check [P0]

### Phase 4c: Look and sign-in [P1]

Owner's decisions, 4 Dec, 1:50 AM IST: visuals first, then sign-in; Google only, no passwords; creatures inside their own Crypt.

- [x] 4.13 `[Claude]` Requirements 54–56 and these tasks [P1]
- [x] 4.14 `[Claude]` Themed surroundings for every Area, lava glow by Spookiness [P1]
  - _Requirements: 54.1–54.3_
- [x] 4.15 `[Claude]` Creatures only in their own Crypt with signs; Portal markers in Halls [P1]
  - _Requirements: 55.1–55.3_
- [x] 4.16 `[Claude]` Google sign-in on the Server (code flow, fixture), Player without GitHub [P1]
  - _Requirements: 56.1–56.4_
- [x] 4.17 `[Claude]` Google button on the title screen; README, testing guide [P1]
  - _Requirements: 56.1, 56.3_

### Phase 4d: Sign-in control, role portals, name boards [P1]

Owner's request, 4 Dec: admins and project managers choose which emails may sign in; a portal for every role; names on
boards over doors. Before the owner adds the GitHub and Google keys.

- [x] 4.18 `[Claude]` Requirements 57–59 and these tasks [P1]
- [x] 4.19 `[Claude]` Name boards over doors and Portals [P1]
  - _Requirements: 59.1–59.3_
- [x] 4.20 `[Claude]` Allowed sign-ins: reducer, table, Google gate, admission at sign-in [P1]
  - _Requirements: 57.1–57.6_
- [x] 4.21 `[Claude]` Portal panel with Admin, Projects, Team, and Me; docs [P1]
  - _Requirements: 58.1–58.3, 57.1, 57.2_
- [x] 4.22 `[Claude]` Requirement 60 and these tasks (owner's decision, 4 Dec, 1 PM: connect GitHub once; Projects decide) [P1]
- [x] 4.23 `[Claude]` Company mode: `Realm.accessMode`, sync of owners only, Projects open Crypts, managers place any repository; Property 23; DB test [P1]
  - _Requirements: 60.1–60.5_
- [x] 4.25 `[Claude]` Looking around: scroll pans, pinch zooms, drag to look, view buttons, world fills a resized window [P1]
  - _Requirements: 61.1–61.4_
- [x] 4.26 `[Claude]` Rooms lit as before the themed ground: the ground is laid around the lit scene instead of masking the lights (a masked multiply layer had dimmed every room, more or less by zoom) [P1]
  - _Requirements: 54.2_
- [x] 4.27 `[Claude]` Guided tour with ring and arrow replaces the Demo guide panel; click a name board to go through its door [P1]
  - _Requirements: 59.4, 62.1–62.3_
- [x] 4.28 `[Claude]` E next to a teammate starts voice; Talk on cards; "Voice is on" banner and breathing microphone [P1]
  - _Requirements: 63.1–63.4_
- [x] 4.33 `[Claude]` Room voice On/Off switch in the top-right corner [P1]
  - _Requirements: 66.1–66.3_
- [x] 4.32 `[Claude]` Private calls with consent; Room voice renamed; call bar and lock [P1]
  - _Requirements: 65.1–65.5_
- [x] 4.31 `[Claude]` A picked-up character glows green in a pulsing green ring while dragged [P1]
  - _Requirements: 61.5_
- [x] 4.30 `[Claude]` Zoom no longer cuts rooms or shows black bars, boards stay on their doors; drag your own character [P1]
  - _Requirements: 61.4, 61.5_
- [x] 4.29 `[Claude]` Web only (owner's decision, 4 Dec, 2:20 PM): Requirement 64, `/mcp` for Kiro CLI, Connect Kiro in the Portal, Familiar via Kiro, Ghosts from CI on main, `/setup` for the GitHub App, `docs/deploy.md` [P0]
  - _Requirements: 64.1–64.6_
- [x] 4.24 `[Claude]` Roomier rooms: Crypt rooms about 25% larger, Halls, Tavern, and War Rooms too (owner's request) [P1]

### Phase 5: Keys and launch [P0]

Starts when development is done, and no later than 4 Dec, 2 PM IST. The env checklist is in `progress/PROGRESS.md`.

- [x] 5.1 `[You]` Neon project with branches `dev`, `test`, `main`; fill `packages/server/.env` and `TEST_DATABASE_URL` [P0]
- [x] 5.2 `[Claude]` Apply migrations to `dev` and `test`; run the database integration tests; fix what fails [P0]
- [ ] 5.3 `[You]` GitHub test organization (3 teams, 3 repos, one shared, a CODEOWNERS file); dev GitHub App with `setup:github-app --org <org>`; live check of sign-in, sync, webhooks, `rr login`, `rr test`, `rr lint` with `GITHUB_FIXTURE` off [P0]
- [ ] 5.4 `[You]` Push `feat/realm-map` (`ALLOW_PUSH=1 git push -u origin feat/realm-map`) and merge to `main` after review [P0]
- [ ] 5.5 `[You]` Deploy: Render Blueprint (Neon `main`, production GitHub App), Vercel (`VITE_SERVER_URL`), repository variable `SERVER_URL`; `RR_SERVER_URL` and `RR_TOKEN` secrets in the test-org repos [P0]
- [ ] 5.6 `[You]` Live Familiar with `ghost-hunter` and `lich-raider` on the test organization, recorded for the video; Kiro Crew job run once for real [P0]
- [x] 5.7 `[Claude]` Draft `docs/kiro.md` with one section per judging question (IDE/CLI/Web/Crew, custom agents, hooks, spec, steering, MCP, PBT, Powers), using the session log; state honestly which work Claude Code did and which Kiro did [P0]
- [x] 5.8 `[Claude]` README and `docs/devpost.md`: guest link placeholder, new features, how RepoRealm differs (Gather, Pixel Agents, CodeCity), Keeper, roadmap (admin-built Guilds) [P0]
- [ ] 5.9 `[You]` Demo video under 3 minutes [P0]
- [ ] 5.10 `[You]` Submission checklist: public repo, MIT, `.kiro/` committed, app URL, video, category Frankenstein, bonus prizes; submit by 4 Dec, 10 PM IST [P0]
- [x] 5.11 `[Claude]` Stop tracking the local-only `CLAUDE.md`; keep its local ignored copy [P0]
- [x] 5.12 `[Claude]` Stop tracking the local-only `.claude/` folder; keep its local ignored copy [P0]
- [x] 5.13 `[Claude]` The GitHub App from `/setup` is public, so any company connects its own organization from the Portal (general-purpose demo) [P0]
- [x] 5.14 `[Claude]` Render free plan: migrations run in the start command (no pre-deploy step on free); region Ohio, next to Neon [P0]
- [x] 5.15 `[Claude]` App URL https://repo-realm.vercel.app (guest Demo Realm) in README and Devpost [P0]
- [x] 5.16 `[Claude]` Owner's decision: self-hosted. The public link is the guest Demo Realm; the full version runs on a company's own infrastructure and is shown in the video; Hugging Face Space dropped [P0]
- [x] 5.17 `[Claude]` Share a local run through one tunnel: the Vite dev server passes the Server's paths to localhost:8787 and accepts `*.devtunnels.ms` [P0]
- [x] 5.18 `[Claude]` New pull requests show at once: `reviewPeriodMs` defaults to 0, so every open, non-draft PR waiting for review has a Headless Horseman until reviewed, drafted, or closed [P0]
- [x] 5.19 `[Claude]` Click a creature to open GitHub in a new tab (signed in): Gremlin → issue, Merge Lich / Horseman / Mummy → PR (a list for several), Banshee → Actions; github.com only; hand cursor on hover [P0]
- [x] 5.20 `[Claude]` Creatures feel alive: Gremlins, Ghosts, Mummies, the Banshee, and the Lich wander near their spot and stop for a while (drawing only; still on Spookiness Low, while claimed, or replaying); Forest creatures walk and rest on their own beat [P0]
- [x] 5.21 `[Claude]` Fix: the Will-o'-wisp sprite is forgotten when an Area is cleared, so travelling while a wisp leads no longer crashes the renderer [P0]
- [x] 5.22 `[Claude]` Medium blog post with nine screenshots of the Demo Realm: `docs/blog/` [P0]
- [x] 5.23 `[Claude]` README brought up to date with no to-do lists: self-hosted wording, clickable and wandering creatures, Forest labels, chat Expand, sharing a local run through one tunnel, Neon instead of local Postgres, a Status section of what is built and checked live, the team [P0]
- [x] 5.24 `[Claude]` Summoning Kiro no longer loses you: the nearest enemy (your Room first) instead of the Crypt's first, real Kiro heads for the target's Room, you follow it automatically (any key, click, or drag stops), and it waits with "This way!" when you fall behind [P0]

## Notes

- **Cut line:** drop `[P2]` first (3.9, 3.10), then 4.4, 3.8, 3.7, 1.9, 3.3–3.6. Never cut Phase 1's map and Join_Card, the Keeper, the Kiro tasks, or Phase 5.
- **Offline first:** every UI task must work in the offline Demo Realm (`pnpm dev`, `?guest=1`).
- **No installs** beyond project dependencies; the browser smoke test runs only in CI after the push.
- **Properties:** 17 (1.2), 18 (1.10), 19 (3.2), 20 (4.2), 21 (2.3), all `[Kiro]`. `[Claude]` tasks still add unit tests for their own code.
