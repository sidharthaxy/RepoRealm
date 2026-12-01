# Implementation Plan: RepoRealm

## Overview

The client prototype is built (Phase 0). The plan from here makes the Demo Realm multiplayer on an authoritative server first, so the shared world works as early as possible, then connects GitHub, then Kiro agents, then voice, audio, and polish. Every feature layer is built and tested on your machine (client on :5173, server on :8787) against the fixture GitHub organization and a local Postgres. Real accounts, testing against live APIs (GitHub App, test organization, TURN), Neon, and deployment all wait for the final section, **Layer 6**, after every feature is done. Task numbers are kept when tasks move, so references stay valid.

Conventions:
- `[P0]` required for the demo, `[P1]` strongly wanted, `[P2]` cut first. Sub-tasks inherit their parent's priority.
- Property tests are required. Tasks marked `*` are optional unit tests.
- `(you)` needs your accounts or decisions; everything else is a task for Kiro.
- Follow `.kiro/steering/` at all times. Tick a task only when its code, tests, and typecheck pass.
- Deadline: **Friday 4 December 2026, 2:00 PM PT = Saturday 5 December, 3:30 AM IST.** Dates are IST targets.

---

## Tasks

### Phase 0 — Client prototype (done)

- [x] 1. Monorepo and tooling [P0]
  - pnpm workspaces (`shared`, `client`), strict TypeScript, Vite 8, Tailwind 4 with tokens from `design/tokens.css`, MIT `LICENSE`, `README.md`, `assets/LICENSES.md`
  - _Requirements: 22.4_

- [x] 2. Shared world model [P0]
  - [x] 2.1 Types for Areas, props, zones, Rooms, wall decor (`shared/src/types.ts`)
  - [x] 2.2 Deterministic layout generators: Tavern, Guild_Hall, Crypt (from a repo file tree), Haunted_Forest, with Halloween dressing
    - _Requirements: 4.1–4.6, 12.1, 14.6, 21.1, 21.2_
  - [x] 2.3 Tile-grid movement, screen-relative input, A* paths (`shared/src/physics`)
    - _Requirements: 5.1, 5.2_
  - [x] 2.4 Room_Health and daylight (`shared/src/domain`)
    - _Requirements: 19.1, 20.9_

- [x] 3. Sprite Forge [P0]
  - Pixel buffer, isometric rasterizer, materials, decals, props, chibi characters (six Classes, witches), monsters (Ghost, Gremlin, Merge_Lich, Kiro Familiar, Creatures, flying witch, bats), effects, UI kit, pixel text
  - _Requirements: 15.9, 18.6, 21.5, 22.1–22.3_

- [x] 4. Diorama_Renderer [P0]
  - Native-resolution scene pass, multiply lightmap, glow, fog, flyers, labels; depth sorting; occluder fade; hero ring and arrow; label decluttering; Room_Health lighting; time of day (window skies, daylight, lights switching by threshold, embers and smoke)
  - _Requirements: 18.1–18.5, 19.2, 19.3, 20.2–20.8_

- [x] 5. Client game and UI [P0]
  - Game controller (prediction, click-to-walk, zones, interactions, game-time timers, clock modes), HUD, every panel, settings, Demo guide; Demo_Realm simulated in the browser; lazy-loaded world chunk
  - _Requirements: 20.1, 21.3, 21.4, 21.6, 23.1–23.6, 24.5, 27.3_

---

### Layer 1 — Tests for the prototype, server, multiplayer demo (30 Nov)

- [ ] 6. Continuous integration and deploy config (no deploy yet) [P0]
  - [x] 6.1 Deploy config only, used in task 34: `packages/client/vercel.json`, `render.yaml` (single instance, `JWT_SECRET` generated, `CLIENT_ORIGIN` prompted), keep-alive workflow that stays off until `SERVER_URL` is set
    - _Requirements: 27.5_
  - [ ] 6.2 `.github/workflows/ci.yml`: install, typecheck, test, build, browser smoke test
    - _Requirements: 22.1_

- [x] 7. Tests for what is built [P0]
  - [x] 7.1 Vitest workspace and fast-check
  - [x] 7.2 Write the property test for Crypt layouts
    - **Property 7: Crypt layouts are deterministic and well-formed**
    - **Validates: Requirements 4.1, 4.3, 4.4, 4.6**
  - [x] 7.3 Write the property test for daylight
    - **Property 11: Daylight is consistent and monotonic**
    - **Validates: Requirements 20.3, 20.5, 20.9**
  - [x] 7.4 Write the property test for navigability
    - **Property 12: Every Area is navigable**
    - **Validates: Requirements 3.2–3.5, 12.1, 14.6**
  - [x]* 7.5 Unit tests: `moveCircle`, `findPath`, `screenInputToWorld`, `skyAlphas`, `describeSky`
  - [x]* 7.6 Sprite Forge snapshot hashes for every prop, Class, and monster pose (done in task 50: `client/test/forge.snapshot.test.ts`)
    - _Requirements: 22.1_
  - [x] 7.7 Playwright smoke test: every Area at 22:00 and 12:00 through `window.__step`, failing on page errors
    - _Requirements: 18.1, 20.3_

- [x] 8. Shared contracts [P0]
  - [x] 8.1 `config.ts` (defaults table), `schemas.ts` (Zod: REST bodies, socket payloads, Test_Run, Lint_Run; bridge and MCP schemas arrive with Layer 4), `protocol.ts` (typed socket events)
    - _Requirements: 26.3_
  - [x] 8.2 `access.ts`: `canEnter(facts, area)`
    - _Requirements: 2.2–2.7, 2.9_
  - [x] 8.3 Write the property test for access
    - **Property 9: Access follows GitHub, exactly**
    - **Validates: Requirements 2.2–2.7, 13.5, 24.1**

- [x] 9. Server foundation [P0]
  - [x] 9.1 `packages/server`: Express with Zod-validated env, pino, helmet, CORS allowlist, rate limits, JSON errors, `/healthz`
    - _Requirements: 26.3, 26.4_
  - [x] 9.2 Socket.io with guest auth on `/` (session auth arrives with Layer 2 sign-in; the `/familiar` namespace with Layer 4)
    - _Requirements: 24.1, 24.7_
  - [x] 9.3 `RealmRuntime` (serial command inbox, connections, reconnect grace) over the shared `RealmSim` (Areas built on demand, grids from layouts)
    - _Requirements: 3.1, 27.1_
  - [x] 9.4 Game_Loop at 60 Hz with the shared mover, zones, and Spike_Trap contact; a test asserting it imports no I/O
    - _Requirements: 5.2, 9.2, 27.1_
  - [x] 9.5 Broadcaster (per-socket `seq`, `ackInput`, 20 Hz) and Transitions with `area:enter` snapshots
    - _Requirements: 3.2–3.8, 5.4_
  - [x] 9.6 Reconnect grace, `request_snapshot`, and gap recovery
    - _Requirements: 5.5, 5.6_
  - [x] 9.7 Write the property test for convergence (fake transport on a manual clock, random operation sequences with Transitions, dropped deltas, and reconnects)
    - **Property 8: Clients converge to the Server's view**
    - **Validates: Requirements 5.4, 5.5, 3.8**

- [x] 10. Demo_Realm on the Server [P0]
  - [x] 10.1 Move the demo data and simulation into `shared/src/demo` and `shared/src/sim` so the Server and the offline demo run the same code; every Guest joins Frontend
    - _Requirements: 24.1–24.3_
  - [x] 10.2 Demo_Director: ambient Test_Runs and Lich re-summons every 40 s and Tavern chatter, all through the real handlers; Familiar permission requests from each Guest's own Kiro; at least two Ghosts in `hollowmere-web`; the 30-minute reset
    - _Requirements: 24.4, 24.6_
  - [x] 10.3 Guest-only Demo guide action (`act { type: "demo" }`) that enqueues each demo moment through the real paths, realm-wide
    - _Requirements: 24.5_

- [x] 11. Client networking [P0]
  - [x] 11.1 `WorldSource` interface; `LocalSource` running the shared `RealmSim` in the browser
  - [x] 11.2 `ServerSource`: snapshots, deltas, predicted position reports with a position fence, snap past 1.2 tiles, smoothing of others
    - _Requirements: 5.3–5.5_
  - [x] 11.3 Fallback to the offline demo after 4 s without a Server, with a notice
    - _Requirements: 27.5_

- [x] 12. Layer 1 checkpoint (local) [P0]
  - All tests green; with `pnpm dev` and `pnpm dev:server` running, two browsers meet in the demo Tavern (encounter, high-five, chat, card), and one drops and reconnects in place
  - _Requirements: 24.3_

---

### Layer 2 — Real GitHub, Ghosts, CLI (1 Dec)

- Task 13 (GitHub App and test organization) moved to Layer 6. Layer 2 is built and checked against `FixtureGitHub`.

- [x] 14. Persistence and auth [P0]
  - [x] 14.1 `prisma/schema.prisma` from the design's Data Models; first migration
  - [x] 14.2 GitHub sign-in → session; Player upsert; install screen
    - _Requirements: 1.1–1.3, 1.5, 1.6_
  - [x] 14.3 Repo_Tokens (hashed, revocable) and RepoRealm's own device flow for `rr login` (approved at `/device` in the Client)
    - _Requirements: 26.2_
  - [x]* 14.4 Unit tests: guest matrix, revoked tokens, hashing

- [x] 15. GitHub sync and Crypts [P0]
  - [x] 15.1 Octokit App client; Realm sync (members, teams with privacy, maintainers, team repos); per-Player repo permission cache; Alliances from shared repos
    - _Requirements: 2.1, 2.5, 13.5_
  - [x] 15.2 Webhook endpoint: raw-body HMAC, `ProcessedDelivery`, routing to the Event_Queue; access re-checks on membership events
    - _Requirements: 2.8, 26.1_
  - [x] 15.3 Blobless mirror (last-modified times) plus the trees API (sizes), stored on `Repo.tree`; Crypt regeneration on default-branch pushes
    - _Requirements: 4.1, 4.7_

- [x] 16. Ghosts [P0]
  - [x] 16.1 Ghost reducer (`applyTestRun`, `applyFileDeleted`, `claim`, `release`, `expireClaims`)
    - _Requirements: 6.2–6.7, 10.1_
  - [x] 16.2 Write the property test for Ghosts
    - **Property 1: Ghosts mirror the latest run per test file, whatever the delivery order**
    - **Validates: Requirements 6.2, 6.3, 6.4, 6.6**
  - [x] 16.3 `POST /api/test-runs`, Ghost manager, persistence in one transaction, world commands
    - _Requirements: 6.1, 6.8_

- [x] 17. CLI and hooks [P0]
  - [x] 17.1 `packages/cli`: commander, config file, credentials, HTTP client with retries and `Retry-After`; failure messages redacted (no stack frames or local paths); `rr familiar` arrives in Layer 4
    - _Requirements: 17.3_
  - [x] 17.2 `rr login`, `rr test` (Vitest JSON → Test_Run, `--changed`, `--ci`), exit codes
    - _Requirements: 17.1, 17.2_
  - [x] 17.3 Kiro hooks in `.kiro/hooks/` (shell commands only): `rr test --changed` and `rr lint` on save
    - _Requirements: 17.4_
  - [x]* 17.4 Unit tests: Vitest JSON fixtures, CI event parsing, exit codes

- [x] 18. Lint and Spike_Traps [P0]
  - `rr lint` (ESLint or oxlint JSON), `POST /api/lint-runs`, spike reducer and manager, Player HP and respawn in the Game_Loop
  - _Requirements: 9.1–9.3_

- [x] 19. Layer 2 integration test and checkpoint (local) [P0]
  - Sign in → sync from fixtures → Portal into a real Crypt → save a broken test → Ghost within 2 s → claim → fix → banished → reconnect snapshot
  - Checked against the fixture organization; the check against a real test organization is task 39 in Layer 6. XP for GitHub Realms comes with the ledger (22.1).

---

### Layer 3 — Gremlins, the Merge Lich, XP, and the social world (2 Dec)

- [x] 20. Gremlins [P0]
  - [x] 20.1 Gremlin reducer and manager (`issues` webhooks, Room placement, `closed_by`)
    - _Requirements: 7.1–7.3_
  - [x] 20.2 Write the property test for Gremlins
    - **Property 4: Gremlins follow the latest known issue state**
    - **Validates: Requirements 7.1, 7.3**

- [x] 21. Merge_Lich and the Vault [P0]
  - [x] 21.1 Lich reducer (`applyPrRun`, `applyPrWebhook`, `applyCheckSuite`) and manager; Vault seal and open; trophies
    - _Requirements: 8.1–8.6_
  - [x] 21.2 Write the property test for Merge_Lich HP
    - **Property 2: Merge_Lich HP is exact and never negative**
    - **Validates: Requirements 8.1, 8.2, 8.3, 8.5**

- [x] 22. Progress [P0]
  - [x] 22.1 XP_Ledger with event keys and insert-if-absent; damage attribution (the Player of an agent commit claim from MCP `apply_commit_damage`, else whoever submitted the run); loot chests
    - _Requirements: 10.2–10.5_
  - [x] 22.2 Write the property test for XP
    - **Property 5: XP is awarded at most once, and only for finished work**
    - **Validates: Requirements 10.2, 10.3, 10.4**
  - [x] 22.3 Write the property test for idempotency
    - **Property 3: Reducers are idempotent**
    - **Validates: Requirements 6.6, 7.3, 9.1, 26.1**

- [x] 23. Chat [P0]
  - Channels per Room, Hall, Tavern, and Table; history; limits; Slack link
  - _Requirements: 11.1–11.3_

- [x] 24. Tavern and discovery [P0]
  - [x] 24.1 Encounters with cooldown and entry delay; Adventurer_Card with redaction; Tables with topic signs; emotes and joint high-five; invites; Signal_Flares; Sealed_Chamber; notice board
    - _Requirements: 12.2–12.8_
  - [x] 24.2 Waystone_Directory with access filtering; Foyers with the velvet rope; knock flow; Guildmaster settings
    - _Requirements: 13.1–13.4_
  - [x]* 24.3 Unit tests: encounter pairs, redaction, high-five window (done in task 50: `shared/test/social.test.ts`)

- [x] 25. Haunted Forest [P0]
  - [x] 25.1 `openPool` and `forestCreatures`; Forest manager; Vanquish; Roll_the_Dice on the Server
    - _Requirements: 14.1–14.4_
  - [x] 25.2 Write the property test for the Open_Pool
    - **Property 10: The Forest offers only open, unclaimed, readable work**
    - **Validates: Requirements 14.1**
  - [x] 25.3 Blood_Moon_Hunt: start and end, every item visible, leaderboard, results to the notice board and trophy wall; a blood-moon tint in the client [P1]
    - _Requirements: 14.5_

- [x] 26. Layer 3 integration test and checkpoint (local) [P0]
  - Issue webhook → Gremlin; PR runs → Lich damage and defeat → XP and trophy; lint → spikes; two Players from different Guilds meet in the Tavern, swap cards, high-five; knock at a `knock` Foyer; Roll the Dice

---

### Layer 4 — Kiro Familiars (3 Dec)

- [x] 27. Familiar_Bridge (`rr familiar`) [P0]
  - [x] 27.1 Spawn `kiro-cli acp`, connect with `@agentclientprotocol/sdk`, initialize, sessions; clear instructions if `kiro-cli` is missing or logged out
    - _Requirements: 15.1_
  - [x] 27.2 `acp/mapping.ts` (design table), path → Room mapping, summaries only, throttling; unit tests from recorded fixtures
    - _Requirements: 15.3, 26.6_
  - [x] 27.3 Permission relay: forward, await the world or the terminal, deny after 2 minutes
    - _Requirements: 15.4, 15.5_
  - [x] 27.4 Summon prompt templates for Ghost, Gremlin, and Merge_Lich
    - _Requirements: 15.6_
  - [x] 27.5 Fake ACP agent that replays recorded sessions for tests and animation work
    - _Requirements: 15.3, 15.4_

- [x] 28. Familiar on the Server [P0]
  - [x] 28.1 `/familiar` namespace: registration, Familiar entity following its owner, waypoint movement to action Rooms, permission relay, summon routing with busy and absent refusals
    - _Requirements: 15.2, 15.6, 15.8_
  - [x] 28.2 Replace the client `Director` with server-driven Familiar state (the demo Familiar, `FamiliarBrain`, lives in the shared `RealmSim`, so `LocalSource` runs it offline)
    - _Requirements: 15.2–15.5_

- [x] 29. MCP_Server [P0]
  - [x] 29.1 `packages/mcp-server` with the four tools and agent-oriented descriptions; `POST /api/mcp/:tool`; `.kiro/settings/mcp.json`
    - _Requirements: 16.1–16.4_
  - [x] 29.2 Write the property test for the Familiar and MCP boundary
    - **Property 6: Familiars and MCP cannot change enemies**
    - **Validates: Requirements 15.7, 16.2, 16.3**

- [x] 30. Live Familiar rehearsal on your machine (you + Kiro) [P0]
  - With your installed and logged-in `kiro-cli`, in a sample repository on the fixture Realm: summon Kiro onto a Ghost, approve its test run in the world, and watch the passing run banish the Ghost. The same rehearsal on a real test organization, recorded for the video, is task 40 in Layer 6.
  - _Requirements: 15.1–15.8_

- [x] 31. Layer 4 integration test and checkpoint (local) [P0]
  - Fake agent → bridge → Familiar walks and animates → permission round trip → summon refused while busy → MCP calls → no enemy change without a Test_Run

---

### Layer 5 — Voice, audio, and polish (local)

- [x] 32. Proximity voice [P1]
  - [x] 32.1 `GET /api/voice/ice` returning public STUN servers for local work (TURN credentials are added in task 41); Guests refused
    - _Requirements: 25.2_
  - [x] 32.2 Pairing per Room and Table (nearest 6, 10 tiles, hysteresis), signalling relay, distance gain, mute indicator, Sealed_Chamber muting; checked with two browsers on one machine
    - _Requirements: 25.1, 25.3_

- [x] 33. Music, sound, and performance [P1]
  - [x] 33.1 Music player and director (`client/src/audio`): a loop per Area kind, Lich fight, Blood_Moon_Hunt, and History tracks, stingers, 1.5 s crossfades; files from `assets/audio/music/` (names in the local `MUSIC_BRIEF.md`; you make them in Gemini), missing files silent
    - _Requirements: 28.1–28.3, 28.6_
  - [x] 33.2 Sound effects synthesized in code (Ghost rise, Lich hit, spikes, flare, Familiar, chat, encounter, hearth crackle that stops when the fire is out); music and effects volume and mute in Settings, kept on the device
    - _Requirements: 28.4, 28.5_
  - [x] 33.3 Add the music files and `assets/LICENSES.md` entries (you + Kiro)
    - _Requirements: 28.7_


- [x] 44. Guild leaderboard and Loot_Buffs [P1]
  - [x] 44.1 Leaderboard: opt-in setting persisted in `Player.settings`, Guild switch for Guildmasters, host-computed entries, Hall board and panel; demo cast entries
    - _Requirements: 29.1–29.5_
  - [x] 44.2 Loot: `check_suite` on the default branch → `commitChecks` → `domain/loot.ts` → `LootGrant`; buff aura, card badge, and spike immunity; per-commit chests; demo green pushes
    - _Requirements: 30.1–30.4_
  - [x] 44.3 Write the property test for loot grants
    - **Property 16: Loot is granted once per green commit**
    - **Validates: Requirements 30.1, 30.3**

- [x] 45. Manual Alliances and War_Rooms [P1]
  - [x] 45.1 `Alliance` model, propose, accept, dissolve with Guildmaster checks; `WorldDef.alliances`; proposal prompts
    - _Requirements: 31.1, 31.5_
  - [x] 45.2 `warroom` Area kind: layout generator, Hall doors, access facts, travel and Directory entries, chat channel, filtered Bounty_Board and Roll_the_Dice; client theme, lights, and HUD; the demo Alliance
    - _Requirements: 31.2, 31.3, 31.6_
  - [x] 45.3 Write the property test for War_Rooms
    - **Property 15: War_Rooms and their boards follow GitHub access**
    - **Validates: Requirements 31.2, 31.3, 31.4**

- [x] 46. Terminal_Stream [P1]
  - [x] 46.1 `rr stream`: spawn, tee, redaction, `/stream` namespace client, 30 s reconnect, exit status
    - _Requirements: 32.1, 32.2, 32.6_
  - [x] 46.2 Server `Streams` hub (limits, one per Player, no Guests) and simulation streams (LIVE marker, Room-scoped watchers, 64 KB backlog); read-only xterm panel; scripted demo stream
    - _Requirements: 32.3–32.5, 32.7_
  - [x] 46.3 Write the property test for redaction
    - **Property 13: Terminal_Stream redaction never leaks a secret**
    - **Validates: Requirements 32.2**

- [x] 47. Shared Diff_View [P1]
  - [x] 47.1 Port methods `pullFiles` and `diff` in `AppGitHub` (mirror, PR refs, lazy blobs with auth) and `FixtureGitHub` (canned diffs); caps and binary refusal
    - _Requirements: 33.1, 33.2, 33.5, 33.6_
  - [x] 47.2 Room-scoped Diff_View in the simulation (open, close, opener leaves); panel with hunks and a GitHub link; entries on the Lich, Ghost, and Pillar cards; demo diffs
    - _Requirements: 33.3, 33.4_

- [x] 48. History_Replay [P1]
  - [x] 48.1 Port methods `commits` and `treeAt`; `Repo.headSha`; `CryptSnapshot` upserts on enemy changes; per-commit layout cache
    - _Requirements: 34.1, 34.2, 34.6_
  - [x] 48.2 History_Slider panel, client replay mode (sepia, paused input, resync on close), shared `replayEntities`; demo history of 12 commits
    - _Requirements: 34.3–34.5, 34.7_
  - [x] 48.3 Write the property test for History_Replay
    - **Property 14: History_Replay is the live generator at a past time**
    - **Validates: Requirements 34.2, 34.3**

- [x] 49. Headless Familiars in CI [P2]
  - `rr familiar --headless` with target selection, `--allow` patterns, the final `rr test` check and exit codes; `.github/workflows/familiar.yml` uploading a patch artifact; tests with the fake agent
  - _Requirements: 35.1–35.5_

- [x] 50. Tests that were optional [P2]
  - Sprite Forge snapshot hashes (7.6) and unit tests for encounter pairs, card redaction, and the high-five window (24.3)
  - _Requirements: 22.1, 12.2–12.8_

- [x] 53. The Almanac and Google Calendar [P1]
  - [x] 53.1 First version: read-only Google agenda (Google Identity Services token client, token in memory), demo calendar, K key and HUD button
    - _Requirements: 36.1, 36.8, 36.10_
  - [x] 53.2 Reminder toasts; opt-in Sealed_Chamber during Focus time
    - _Requirements: 36.5, 36.9_
  - [x] 53.3 Opt-in busy sharing: `settings { busy }`, busy marker on the character, "In a meeting until …" on the Adventurer_Card, never persisted; the Hall wall calendar
    - _Requirements: 36.1, 36.9_
  - [x] 53.4 Server: `CalendarEvent` model, REST API with access rules and caps, the feed with claim, milestone, and hunt items, issue assignees and milestones kept from GitHub, Guild change notifications
    - _Requirements: 36.2–36.4, 36.6_
  - [x] 53.5 Client: the full Almanac (month, week, agenda, add and edit form) in the world's art style; REST and local stores; deadline and reminder toasts
    - _Requirements: 36.1, 36.2, 36.5, 36.10_
  - [x] 53.6 Google sync: incremental `calendar.app.created` consent, the "RepoRealm" calendar, idempotent upserts and deletes, disconnect and revoke
    - _Requirements: 36.7, 36.8_

- [x] 51. Cleanup and steering refresh: remove obsolete files and dead code; steering and spec text describe the system as built (PixiJS client, audio, voice, xterm, the diff panel, the Almanac, the server runtime) [P2]

- [ ] 52. Layer 5 integration test and checkpoint (local) [P0] (skipped: each Layer 5 feature has its own integration test; this combined browser pass was not run)
  - Two browsers: music follows the Area; a green push gives a buff and a chest; a War_Room proposed, accepted, entered by both Guilds, its board filtered; `rr stream` watched from the same Room; a PR diff opened for the Room; the History_Slider shows an older Crypt; the leaderboard shows only opted-in members; `rr familiar --headless` with the fake agent

- [x] 35. README: pitch, screenshots (night and day), architecture, local setup (fixture GitHub, local Postgres), CLI, Familiar_Bridge and MCP for Kiro, the 16 properties, licenses [P0]. The guest link and production setup are added in task 42.

- [x] 37. Devpost write-up draft: the Frankenstein pitch (GitHub + isometric diorama + WebRTC + ACP agents); how Kiro built it (spec, steering, hooks, MCP, ACP, property tests); the Sprite Forge; the anti-surveillance principles [P0]

---

### Layer 6 — Real accounts, live testing, and deploy (last, after every feature is done)

Everything here needs your accounts or live third-party APIs. Nothing earlier depends on it: until now the app runs on the fixture GitHub organization, a local Postgres, STUN only, and the fake ACP agent.

- [ ] 13. GitHub accounts (you) [P0]
  - [ ] 13.1 Register the dev GitHub App: run `pnpm --filter @reporealm/server setup:github-app` (manifest flow: read-only permissions and events, webhook to a new smee.io channel, keys written to `packages/server/.env`)
    - _Requirements: 1.4_
  - [ ] 13.2 A test organization with three teams and three small repositories (one shared by two teams)
    - _Requirements: 2.1, 13.5_

- [ ] 39. Live GitHub check, locally (you + Kiro) [P0]
  - With `GITHUB_FIXTURE` off: sign in with real GitHub, sync the test organization, enter Crypts built from real trees; webhooks through smee for issues, pull requests, check suites, membership, and pushes; `rr login`, `rr test`, `rr lint`, and `rr test --ci` from a real repository; access matches GitHub for each team (including the shared repository); revoking a team member's access moves them out of its Crypt
  - _Requirements: 1.1–1.6, 2.1–2.9, 4.7, 6–9, 13.5, 26.1_

- [ ] 40. Live Familiar on the test organization (you + Kiro) [P0]
  - Summon Kiro onto a real Ghost in the test organization, approve its test run in the world, watch the passing run banish the Ghost; then let it fix a PR's failing test, claim the commit with `apply_commit_damage`, and check the Lich damage XP goes to you. Record it for the video.
  - _Requirements: 15.1–15.8, 16.1–16.4, 10.2_

- [ ] 41. TURN for voice (you) [P1]
  - A managed TURN account; its credentials in `packages/server/.env`; `GET /api/voice/ice` returns them; voice checked between two networks (for example a phone on mobile data)
  - _Requirements: 25.2_

- [ ] 54. Google Calendar with a real Google account (you + Kiro) [P1]
  - A Google Cloud OAuth client (Web) with the Calendar API enabled, the consent screen in Testing with you as a test user (scopes `calendar.events.readonly` and `calendar.app.created`), and authorised JavaScript origins for localhost and the Vercel URL; `VITE_GOOGLE_CLIENT_ID` in `packages/client/.env.local` and on Vercel; connect, see Google events in the Almanac, turn on sync and see RepoRealm events appear in a "RepoRealm" calendar in Google, get a reminder, share busy status with a second browser
  - _Requirements: 36.7–36.9_

- [ ] 34. Deploy once, then the final integration pass (you + Kiro) [P0]
  - [ ] 34.1 Accounts and keys (you): Neon database (`DATABASE_URL`, `DIRECT_URL`); Render Blueprint from `render.yaml`; Vercel project with root `packages/client`; production GitHub App with its webhook pointed at the Render URL; TURN credentials if voice ships
  - [ ] 34.2 Wire them together: `VITE_SERVER_URL` (Vercel) = Render URL; `CLIENT_ORIGIN` (Render) = Vercel URL; GitHub App and database secrets on Render; `prisma migrate deploy` on Neon; repository variable `SERVER_URL` turns on the keep-alive ping
  - [ ] 34.3 Full guest walkthrough on production on two devices at once; the GitHub path with the production App on the test organization; all tests green; Demo_Director running; Server warm through 29 January 2027
  - _Requirements: 24.4, 27.5_

- [ ] 42. README production details: guest link, production setup (GitHub App, Neon, Render, Vercel, smee, env) [P0]
- [ ] 36. Demo video under 3 minutes, on production: guest entry → save a broken test, Ghost rises, Room darkens → fix, torches light → PR summons the Merge_Lich, Vault opens → Kiro Familiar asks permission in the world → Tavern at dusk as the candles light, encounter, card, high-five → Roll the Dice with Morwen in the Forest [P0]
- [ ] 43. Devpost write-up final: the app URL, the video, and screenshots added to the 37 draft [P0]
- [ ] 38. Submission checklist (you) [P0]
  - Public repository with MIT license; `.kiro/` committed; app URL with guest instructions; public video; category Frankenstein; submitted before **5 Dec, 3:30 AM IST**; app online through **29 Jan 2027**

---

## Notes

- **Cut line:** drop `[P2]` first (headless Familiars 49, optional tests 50, steering 51), then `[P1]` (voice 32, music 33, leaderboard and loot 44, War_Rooms 45, Terminal_Stream 46, Diff_View 47, History_Replay 48). Never cut the multiplayer demo (Layer 1), Ghosts and the CLI (Layer 2), or Familiars (Layer 4).
- **Fallback:** the client's offline demo (task 11.3) is the safety net; keep it working at every layer.
- **Features first, then live APIs and deploy:** Layers 1–5 are built and checked locally against the fixture GitHub organization and a local Postgres. Real accounts, live-API testing, Neon, and the only deploy (task 34) are all in Layer 6.
- **Familiar testing:** automated tests use the fake agent (27.5); live Kiro sessions are for tasks 30 and 40 and the video.
- **Properties:** 1 (16.2), 2 (21.2), 3 (22.3), 4 (20.2), 5 (22.2), 6 (29.2), 7 (7.2), 8 (9.7), 9 (8.3), 10 (25.2), 11 (7.3), 12 (7.4), 13 (46.3), 14 (48.3), 15 (45.3), 16 (44.3).

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["6.1", "6.2", "7.1", "8.1"] },
    { "id": 1, "tasks": ["7.2", "7.3", "7.4", "7.5", "7.6", "7.7", "8.2", "9.1"] },
    { "id": 2, "tasks": ["8.3", "9.2", "9.3", "11.1"] },
    { "id": 3, "tasks": ["9.4", "9.5", "10.1"] },
    { "id": 4, "tasks": ["9.6", "10.2", "11.2"] },
    { "id": 5, "tasks": ["9.7", "10.3", "11.3"] },
    { "id": 6, "tasks": ["12"] },
    { "id": 7, "tasks": ["14.1", "16.1", "17.1"] },
    { "id": 8, "tasks": ["14.2", "14.3", "15.1", "16.2", "17.2"] },
    { "id": 9, "tasks": ["14.4", "15.2", "15.3", "16.3", "17.3", "17.4", "18"] },
    { "id": 10, "tasks": ["19"] },
    { "id": 11, "tasks": ["20.1", "21.1", "22.1", "23", "25.1"] },
    { "id": 12, "tasks": ["20.2", "21.2", "22.2", "22.3", "24.1", "24.2", "25.2"] },
    { "id": 13, "tasks": ["24.3", "25.3", "26"] },
    { "id": 14, "tasks": ["27.1", "27.5", "28.1", "29.1"] },
    { "id": 15, "tasks": ["27.2", "27.3", "27.4", "28.2", "29.2"] },
    { "id": 16, "tasks": ["30", "31"] },
    { "id": 17, "tasks": ["33.1", "33.2", "49", "50", "51"] },
    { "id": 18, "tasks": ["44.1", "44.2", "44.3"] },
    { "id": 19, "tasks": ["45.1", "45.2", "45.3"] },
    { "id": 20, "tasks": ["46.1", "46.2", "46.3"] },
    { "id": 21, "tasks": ["47.1", "47.2"] },
    { "id": 22, "tasks": ["48.1", "48.2", "48.3", "53.1", "53.2", "53.3", "53.4", "53.5", "53.6"] },
    { "id": 23, "tasks": ["32.1", "32.2", "33.3", "33.4"] },
    { "id": 24, "tasks": ["52", "35", "37"] },
    { "id": 25, "tasks": ["13.1", "13.2", "41", "54"] },
    { "id": 26, "tasks": ["39", "40"] },
    { "id": 27, "tasks": ["34"] },
    { "id": 28, "tasks": ["42", "36", "43"] },
    { "id": 29, "tasks": ["38"] }
  ]
}
```
