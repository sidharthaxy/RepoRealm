# Implementation Plan: RepoRealm

## Overview

Kiro builds the project task by task from this list (run each task from Kiro's task view), and also runs the live Familiar sessions in Layer 4 and for the demo video. The work is split into a foundation layer, six shippable layers, and a shipping phase. **Each layer ends deployed and demoable.** Inside a layer: pure logic and its property tests first, then server wiring, then CLI/bridge, then client, then the integration test and deploy.

Conventions:
- `[P0]` required for the demo, `[P1]` strongly wanted, `[P2]` cut first if time runs short. Untagged sub-tasks inherit their parent's priority.
- Tasks marked `*` are optional unit tests. Property tests are not optional.
- `(you)` = needs your accounts or decisions; everything else is a task for Kiro.
- Follow `.kiro/steering/` at all times. Tick a task only when its code, tests, and typecheck pass.
- Hard deadline: **Friday 4 December 2026, 2:00 PM PT = Saturday 5 December, 3:30 AM IST.** Dates below are IST targets.

---

## Tasks

### Layer 0 — Foundations (target: 27 Nov, morning)

- [ ] 1. Monorepo and tooling [P0]
  - [ ] 1.1 pnpm workspace (`packages/shared`, `server`, `client`, `cli`, `mcp-server`), TypeScript project references (strict), ESLint flat config, Prettier, Vitest workspace, root scripts (`dev`, `build`, `test`, `typecheck`, `lint`); MIT `LICENSE`; `README.md` skeleton; `.env.example` files; `.gitignore` that never ignores `.kiro/`
    - _Requirements: 24.6_
  - [ ] 1.2 `.github/workflows/ci.yml`: install, typecheck, lint, `vitest --run`, build
    - _Requirements: 24.6_

- [ ] 2. Shared contracts [P0]
  - [ ] 2.1 `shared/src/types.ts`, `protocol.ts` (every event in the design's protocol table, typed for Socket.io), `config.ts` (defaults table)
    - _Requirements: 6.3, 7.1_
  - [ ] 2.2 `shared/src/schemas.ts`: Zod schemas for every REST body, socket payload, MCP input, bridge message, Test_Run, lint run, and layout document
    - _Requirements: 8.1, 8.4, 14.14, 24.6_
  - [ ] 2.3 `shared/src/physics`: colliders, character bodies, eased velocity, 8-way facing, used by server and client
    - _Requirements: 6.2, 6.4, 6.6_
  - [ ]* 2.4 Unit tests for schemas and movement (walls, Pillars, easing, diagonal speed)
    - _Requirements: 6.2, 6.6_

- [ ] 3. Accounts and infrastructure (you) [P0]
  - [ ] 3.1 Register the GitHub App: read-only Contents, Metadata, Issues, Pull requests, Checks, Organization Members; events per the design; user authorization and device flow on; webhook to a smee.io channel for local dev; generate the private key
    - _Requirements: 1.1, 1.4_
  - [ ] 3.2 Create a Neon project (`main` for production, `dev` for local and tests); fill `.env` files
  - [ ] 3.3 Create a test GitHub organization with 3 teams and 3 small repositories (one shared by two teams) for development
    - _Requirements: 2.1, 16.5_
  - [ ] 3.4 Write `packages/server/prisma/schema.prisma` from the design's Data Models and run the first migration
    - _Requirements: 1.6, 5.6, 9.1, 13.6, 21.7, 24.3_

---

### Layer 1 — Sign-in, Realms, Areas, crypts, movement, Ghosts, chat, minimal demo (target: 27–28 Nov)

- [ ] 4. Access rules and layouts (pure) [P0]
  - [ ] 4.1 `shared/src/access.ts`: `canEnter(facts, area)` implementing the design's rule table
    - _Requirements: 2.3–2.7, 22.7_
  - [ ] 4.2 Write the property test for access
    - **Property 9: Access follows GitHub, exactly**
    - **Validates: Requirements 2.3, 2.4, 2.5, 2.6, 2.7, 2.9, 16.7, 22.7**
  - [ ] 4.3 `shared/src/layout/crypt.ts`: crypt generator (filters, depth merge, Room cap, sizing, layered placement, corridors, Pillars, Gravestones, Lobby with Antechamber and Vault, anchors)
    - _Requirements: 4.1–4.9, 4.12_
  - [ ] 4.4 Write the property test for crypt layouts
    - **Property 7: Crypt layouts are deterministic and well-formed**
    - **Validates: Requirements 4.1, 4.3, 4.4, 4.5, 4.9, 4.12**
  - [ ] 4.5 `hall.ts` (Foyer with velvet rope, Waystone, Bounty_Board, trophy wall, banner, a Portal per Crypt, Tavern exit, Forest exit), `tavern.ts` (one Tavern_Door, bar, 6 Tables, notice board, Waystone, fireplace), `forest.ts` (seeded clearing, paths, spawn points)
    - _Requirements: 3.4–3.8, 3.10, 15.4, 15.11_

- [ ] 5. Server foundation [P0]
  - [ ] 5.1 Express app: Zod-validated env, pino, helmet, CORS allowlist, rate limits, validation middleware, JSON errors, `/healthz`
    - _Requirements: 24.4, 24.6_
  - [ ] 5.2 Socket.io with JWT/guest auth, typed protocol, namespaces `/`, `/term`, `/familiar`
    - _Requirements: 22.7, 24.2_

- [ ] 6. Authentication and tokens [P0]
  - [ ] 6.1 GitHub App user login → one-time code → session JWT; Player upsert
    - _Requirements: 1.1, 1.8_
  - [ ] 6.2 Guest tokens and the guest authorization matrix (REST and socket)
    - _Requirements: 22.1, 22.7, 22.8_
  - [ ] 6.3 Repo_Tokens (create once, hash, revoke, verify); device flow for `rr login` issuing personal tokens
    - _Requirements: 1.6, 1.7, 24.2, 24.3_
  - [ ]* 6.4 Unit tests: guest matrix, revoked tokens, hashing
    - _Requirements: 1.6, 22.7_

- [ ] 7. GitHub integration and Realm sync [P0]
  - [ ] 7.1 Octokit App client: installation tokens (cached), user installations
    - _Requirements: 1.2, 1.3_
  - [ ] 7.2 Realm sync: org members, teams (privacy), team members and maintainers, team repos → `Realm`, `OrgMember`, `Guild`, `GuildMember`, `GuildRepo`, `Repo`; personal-account Realms; 6-hourly refresh; automatic Alliances from shared repos
    - _Requirements: 1.2, 2.1, 2.2, 2.7, 16.5_
  - [ ] 7.3 Per-Player repo permission cache (`RepoAccess`) with the collaborator-permission endpoint
    - _Requirements: 2.5_
  - [ ] 7.4 `RepoMirror` with `simple-git`: blobless bare clone, fetch, tree with sizes, last-modified map, commits, changed files, diff; clone from bundle for demo repos
    - _Requirements: 4.1, 4.8, 19.6_
  - [ ] 7.5 `POST /webhooks/github`: raw-body HMAC (timing-safe), `ProcessedDelivery` dedupe, routing to the Realm queue; membership/team events trigger incremental sync and access re-checks
    - _Requirements: 1.4, 1.5, 2.8, 10.1, 24.1_
  - [ ]* 7.6 Unit tests: HMAC, sync mapping (maintainer → Guildmaster, secret → hidden), mirror output parsing
    - _Requirements: 2.1, 2.7, 24.1_

- [ ] 8. Runtimes and real-time core [P0]
  - [ ] 8.1 `RealmRuntime` (serial event queue, Area registry, idle unload) and `AreaRuntime` (inbox, colliders from layout)
    - _Requirements: 3.1, 6.7_
  - [ ] 8.2 Game_Loop at 60 Hz fixed step: inputs via shared physics, Matter step, exits and zones, dirty marking; a test asserting the loop module imports no I/O
    - _Requirements: 6.1, 6.2, 6.7_
  - [ ] 8.3 Broadcaster (per-socket seq, ackInput, upserts/removes/positions at 20 Hz, interest sets) and Batch_Writer (presence, coalesced snapshots)
    - _Requirements: 6.3, 6.7, 7.1_
  - [ ] 8.4 Transitions: `transfer` between Areas with access checks; sign-in placement; Guild_Hall exits (Tavern, Forest), Portals into Crypts, Waystone travel to own Hall or Tavern; `area:enter` snapshots
    - _Requirements: 3.1–3.9, 2.8_
  - [ ] 8.5 Sync: snapshot on enter and `request_snapshot`, 30 s grace with socket takeover, claim release on expiry
    - _Requirements: 7.1–7.4, 9.12_
  - [ ] 8.6 Write the property test for sync convergence (fake transport, `fc.commands`, including Transitions)
    - **Property 8: Clients converge to the server's view**
    - **Validates: Requirements 7.1, 7.2, 7.3, 7.5**

- [ ] 9. Crypts and Ghosts [P0]
  - [ ] 9.1 Crypt creation and regeneration: layout from the mirror on sync and on default-branch push; relocate occupants of removed Rooms; remove Ghosts of deleted test files
    - _Requirements: 4.10, 4.11, 9.6_
  - [ ] 9.2 Ghost reducer (`shared/src/domain/ghosts.ts`): `applyTestRun`, `applyFileDeleted`, `claim`, `release`, `expireClaims`
    - _Requirements: 9.1–9.8, 9.10–9.12_
  - [ ] 9.3 Write the property test for Ghosts
    - **Property 1: Ghosts mirror the latest run per test file, regardless of delivery order**
    - **Validates: Requirements 9.2, 9.3, 9.4, 9.5, 9.7, 9.8**
  - [ ] 9.4 Ghost manager and `POST /api/test-runs` (token auth, runId, persistence in one transaction, world commands, claim handlers, timeout sweeper)
    - _Requirements: 8.1, 8.2, 8.5, 9.1–9.12, 25.2_
  - [ ]* 9.5 Unit tests for reconcile branches and claim conflicts
    - _Requirements: 9.2–9.7, 9.11_

- [ ] 10. Chat [P0]
  - Channels per Room, Guild_Hall, Tavern, Table, War_Room; history on enter; roster; limits; Slack link on the Guild_Hall panel
  - _Requirements: 5.1–5.7_

- [ ] 11. CLI (`rr`) [P0]
  - [ ] 11.1 Scaffold (commander), `.reporealm.json` (`serverUrl`, `realm`, `repo`), credentials file or `RR_TOKEN`, HTTP client with retries and `Retry-After`
    - _Requirements: 8.5, 8.7_
  - [ ] 11.2 `rr login` (device flow)
    - _Requirements: 1.7_
  - [ ] 11.3 `rr test [files…] [--changed <file>] [--ci] [--quiet]` with Vitest JSON, Test_ID building, CI event parsing, exit codes
    - _Requirements: 8.1–8.3, 8.6_
  - [ ] 11.4 Kiro hooks in `.kiro/hooks/` (shell-command actions only): run `pnpm rr test --changed {{filePath}} --quiet` on save of `packages/**/src/**/*.{ts,tsx}`
    - _Requirements: 8.3, 25.2_
  - [ ]* 11.5 Unit tests: Vitest JSON fixture → Test_Run, CI parsing, exit codes, retries
    - _Requirements: 8.1, 8.2, 8.6, 8.7_

- [ ] 12. Client foundation and HD-2D world [P0]
  - [ ] 12.1 React + Vite + Tailwind shell with tokens from `/design`; routes: landing (Sign in with GitHub, Enter as Guest), auth callback, install-the-App screen, world view; settings panel (effects, audio, encounters, location sharing)
    - _Requirements: 1.3, 22.1, 23.5_
  - [ ] 12.2 Stores and typed socket client: replace on `area:enter`, apply `delta`, gap → `request_snapshot`; transition overlay (fade/teleport, under 1 s)
    - _Requirements: 3.9, 7.1–7.3_
  - [ ] 12.3 react-three-fiber scene: tilted perspective camera with damped follow; instanced floors and walls from a pixel tile atlas; deterministic props; layout renderers for Crypt, Guild_Hall, Tavern, Forest
    - _Requirements: 23.1_
  - [ ] 12.4 Billboard sprite system (8-direction sheets, walk and idle animations, blob shadows) for Players and Ghosts; Ghost bobbing; name tags; claim badges
    - _Requirements: 23.3, 9.10_
  - [ ] 12.5 Lighting pool (max 8 point lights + moonlight shadow caster), Room-health fog and torches, post-processing (bloom, tilt-shift DoF, vignette) with the reduced-effects switch
    - _Requirements: 23.1, 23.2, 23.5, 23.6_
  - [ ] 12.6 Movement: keyboard input, prediction with shared physics, input replay, interpolation of others, damped acceleration
    - _Requirements: 6.4–6.6_
  - [ ] 12.7 React HUD: Area and Room name, chat panel with roster, Ghost inspect card (Test_ID, message, GitHub link, Claim/Release), interaction prompts, keyboard-accessible actions
    - _Requirements: 5.2–5.5, 9.9–9.11, 23.7_
  - [ ] 12.8 Source and license the art and audio packs; record them in `assets/LICENSES.md`
    - _Requirements: 23.1, 23.4_

- [ ] 13. Minimal Demo_Realm [P0]
  - Build three demo repositories (Halloween-themed sample app split into web, api, infra; a few intentionally failing tests) as bundles in `server/demo/`; create Realm "Hollowmere Inc." with Guilds Frontend, Backend, Platform at boot; seed Ghosts through synthetic Test_Runs; guest rotation into Guilds
  - _Requirements: 22.1–22.4, 22.7–22.9_

- [ ] 14. Deploy Layer 1 (you + Kiro) [P0]
  - Render (single instance, WebSockets), Vercel, Neon production migration, GitHub App webhook to production, uptime ping on `/healthz`; smoke-test guest entry and the test organization on production
  - _Requirements: 25.1, 25.2_

- [ ] 15. Layer 1 integration test and checkpoint [P0]
  - Auth stub → Realm sync from fixtures → enter Guild_Hall → Portal into a Crypt → failing Test_Run → Ghost delta → claim → passing run → Ghost removed → chat → reconnect snapshot → walk to Tavern through the Tavern_Door → guest login to the Demo_Realm; all tests and typecheck green
  - _Requirements: 1.1, 2.5, 3.4, 3.6, 7.1, 9.2, 9.5, 9.10, 22.1_

---

### Layer 2 — Gremlins, Merge_Lich, Spike_Traps, progress (target: 29 Nov)

- [ ] 16. Gremlins [P0]
  - [ ] 16.1 Gremlin reducer (`updated_at` ordering, Room selection, claims)
    - _Requirements: 10.2–10.6_
  - [ ] 16.2 Write the property test for Gremlins
    - **Property 4: Gremlins follow the latest known issue state**
    - **Validates: Requirements 10.2, 10.4, 10.5, 10.7**
  - [ ] 16.3 Gremlin manager: `issues` webhooks, persistence, `closed_by` lookup, claims
    - _Requirements: 10.1–10.7_

- [ ] 17. Merge_Lich [P0]
  - [ ] 17.1 Lich reducer (`applyPrWebhook`, `applyPrTestRun`, `applyCheckSuite`, dismissal)
    - _Requirements: 11.1–11.6, 11.9_
  - [ ] 17.2 Write the property test for lich HP
    - **Property 2: Merge_Lich HP is exact and never negative**
    - **Validates: Requirements 11.2, 11.3, 11.4, 11.5, 11.6, 11.8, 11.9**
  - [ ] 17.3 Lich manager: PR and check-suite webhooks, PR test runs, Vault seal commands, `fx: lichHit`, trophies on defeat
    - _Requirements: 11.1–11.10, 13.9_

- [ ] 18. Lint, Spike_Traps, Player HP [P0]
  - [ ] 18.1 `rr lint` (ESLint JSON) and the lint save hook
    - _Requirements: 8.4–8.6_
  - [ ] 18.2 `POST /api/lint-runs`, spike reducer and manager
    - _Requirements: 12.1–12.3_
  - [ ] 18.3 Player_HP, spike damage, respawn in the Game_Loop
    - _Requirements: 12.4–12.6_

- [ ] 19. Progress [P0]
  - [ ] 19.1 XP ledger and reducer (event keys; insert-if-absent; Guild XP; no presence-based XP)
    - _Requirements: 13.1, 13.3, 13.4, 13.6, 13.7_
  - [ ] 19.2 Write the property test for XP
    - **Property 5: XP is awarded at most once per event**
    - **Validates: Requirements 13.6, 13.7**
  - [ ] 19.3 Damage attribution (agent commit claim → commit author → none), loot chests and buffs, leaderboard endpoint, `notify: xp`
    - _Requirements: 13.2, 13.5, 13.8_

- [ ] 20. Write the property test for reducer idempotency [P0]
  - **Property 3: Every reducer is idempotent from any reachable state**
  - **Validates: Requirements 10.7, 11.10, 12.1, 9.8**

- [ ] 21. Client for Layer 2 [P0]
  - Gremlin sprites and cards (issue link), Merge_Lich in the Antechamber with HP bar and PR title, Vault seal/open animation and sound, Spike_Traps, HP bar and respawn effect, chests and buff indicator, XP counter, Guild leaderboard, trophy wall in the Guild_Hall
  - _Requirements: 10.3, 11.7, 11.8, 12.5, 12.6, 13.5, 13.8, 13.9, 23.4_

- [ ] 22. Layer 2 integration test, checkpoint, deploy [P0]
  - Signed issue webhook → Gremlin; PR runs → lich spawn, damage, defeat → XP, trophy; lint → spike → HP loss and respawn; verify with a real PR in the test organization using `reporealm-template.yml`
  - _Requirements: 10.2, 11.1, 11.8, 12.1, 12.6, 13.3_

---

### Layer 3 — The Tavern, discovery, and social presence (target: 30 Nov)

- [ ] 23. Discovery and Foyers [P0]
  - [ ] 23.1 Waystone_Directory endpoint and panel: Guilds (banner, online count, active liches, trophies), people, repos; search; access filtering; travel actions
    - _Requirements: 3.7, 16.1, 16.2_
  - [ ] 23.2 Foyers: velvet-rope collider for visitors, Foyer view (banner, trophies, members online, read-only Bounty_Board), Guildmaster settings (open/knock/hidden, open labels, Slack link), knock flow with timeout
    - _Requirements: 2.6, 16.3, 16.4, 16.8_
  - [ ] 23.3 Automatic Alliances: direct Waystone links between allied Guild_Halls
    - _Requirements: 16.5, 16.7_

- [ ] 24. Social systems [P0]
  - [ ] 24.1 Social helpers in `shared/src/domain/social.ts` (encounter pairs with cooldown, Current_Quest redaction, table membership) with unit tests
    - _Requirements: 15.1, 15.3, 15.4_
  - [ ] 24.2 Encounters (prompt, Wave, Show Card, Chat), Adventurer_Card endpoint and panel (Class picker, local time, status line, Current_Quest)
    - _Requirements: 15.1–15.3, 15.12_
  - [ ] 24.3 Tables: sit/stand, topic signs, table chat channel (voice group wired in Layer 5)
    - _Requirements: 15.4, 15.5_
  - [ ] 24.4 Invites (notify anywhere, accept → Tavern beside inviter) and Signal_Flares (beam, Guild notification, travel to flare)
    - _Requirements: 15.6, 15.7_
  - [ ] 24.5 Emotes (wave, cheer, dance) and joint high-five; Sealed_Chamber (suppression rules and sealed indicator); presence (Area or Away, hide-location option)
    - _Requirements: 15.8–15.10_
  - [ ] 24.6 Tavern notice board (recent wins from visible Guilds)
    - _Requirements: 15.11_

- [ ] 25. Client for Layer 3 [P0]
  - Tavern scene (hearth glow, Table signs, notice board), encounter prompts, card panel, invite and knock toasts, flare beam effect, emote wheel, sealed indicator, presence dots on the roster, Guild switcher for multi-Guild players
  - _Requirements: 3.3, 15.1–15.11, 23.4_

- [ ] 26. Layer 3 integration test, checkpoint, deploy [P0]
  - Two Players from different Guilds walk into the Tavern through the one door → encounter → card shows redacted quest → Table topic → invite accepted → flare travel → knock at a `knock` Foyer → hidden Guild absent from the directory → sealed player receives no invite
  - _Requirements: 2.6, 2.7, 3.4, 15.1, 15.3, 15.6, 15.7, 15.8, 16.2, 16.4_

---

### Layer 4 — Familiars (target: 1 Dec)

- [ ] 27. Familiar domain and server [P0]
  - [ ] 27.1 Familiar entities, BFS waypoint movement between Rooms, action animations state, idle removal, Batch_Writer persistence
    - _Requirements: 14.4, 14.12_
  - [ ] 27.2 `/familiar` namespace: bridge registration, action relay, permission relay with 2-minute timeout, summon routing (busy/absent refusal)
    - _Requirements: 14.3, 14.5–14.8, 25.4_
  - [ ] 27.3 MCP endpoints (`get_dungeon_state` including the Open_Pool, `dispatch_agent_to_room`, `report_progress`, `apply_commit_damage` claim only) and the hook endpoint; structured errors
    - _Requirements: 14.1, 14.2, 14.9, 14.13, 14.14_
  - [ ] 27.4 Write the property test for the Familiar/MCP boundary
    - **Property 6: Familiars and MCP cannot change enemies**
    - **Validates: Requirements 14.9, 14.11, 14.14**

- [ ] 28. Familiar_Bridge (`rr familiar`) [P0]
  - [ ] 28.1 Spawn `kiro-cli acp`, connect with `@agentclientprotocol/sdk`, initialize, sessions, prompt from terminal or summon; instructions when `kiro-cli` is missing or logged out
    - _Requirements: 14.3, 14.7_
  - [ ] 28.2 `acp/mapping.ts`: session updates → Familiar actions (design table), path → Room mapping, summaries only, throttling; unit tests from recorded fixtures
    - _Requirements: 14.4, 14.10_
  - [ ] 28.3 Permission handling: forward to server, await decision or timeout (deny), answer in terminal as an alternative
    - _Requirements: 14.5, 14.6_
  - [ ] 28.4 Summon prompt templates (Ghost, Gremlin, Merge_Lich) and `rr familiar say|move` for hooks
    - _Requirements: 14.7, 14.13_
  - [ ] 28.5 Fake ACP agent (SDK agent side) that replays recorded sessions, so tests and animation work don't need a live agent session
    - _Requirements: 14.4, 14.5_

- [ ] 29. `mcp-server` package and Kiro configuration [P0]
  - stdio server on `@modelcontextprotocol/sdk` with the four tools and agent-oriented descriptions; `.kiro/settings/mcp.json`; agent-stop hook running `pnpm rr familiar say "…"`
  - _Requirements: 14.1, 14.2, 14.13_

- [ ] 30. Client for Familiars [P0]
  - Familiar sprite (blue flame), follow behavior, animations (study, attack, cast, channel, speak, success, fizzle), thought and speech bubbles, the raised-hand permission prompt with Approve/Deny (keyboard accessible), "Summon Familiar" on Ghost/Gremlin/Lich cards, bridge-status indicator with setup help
  - _Requirements: 14.4, 14.5, 14.7, 14.8, 23.4, 23.7_

- [ ] 31. Live Familiar rehearsal [P0]
  - In the test organization: summon a Familiar on a real Ghost, approve its test run in the world, watch the fix banish the Ghost; then damage a Merge_Lich with `apply_commit_damage`; record the run for the video. Rehearse once with the fake agent first.
  - _Requirements: 14.3–14.9_

- [ ] 32. Layer 4 integration test, checkpoint, deploy [P0]
  - Fake agent → bridge → Familiar walks and animates → permission round trip through a client → summon refusal when busy → MCP calls → no enemy change without a Test_Run → idle removal
  - _Requirements: 14.4, 14.5, 14.6, 14.8, 14.11, 14.12_

---

### Layer 5 — Haunted Forest, voice, shared diff (target: 2 Dec)

- [ ] 33. Haunted Forest [P0]
  - [ ] 33.1 `openPool` and `forestCreatures` in `shared/src/domain/forest.ts`
    - _Requirements: 17.1, 17.2, 17.6_
  - [ ] 33.2 Write the property test for the forest pool
    - **Property 10: The forest offers only open, unclaimed, accessible work**
    - **Validates: Requirements 17.1, 17.6**
  - [ ] 33.3 Forest manager: creature spawns per Forest Area, encounter cards with Vanquish/Flee, claims shared with Ghost/Gremlin rules, Roll_the_Dice with size filter and reroll
    - _Requirements: 17.2–17.5, 17.9_
  - [ ] 33.4 Blood_Moon_Hunt: Guildmaster start/end, full pool, hunt leaderboard from XP events, results to notice board and trophy wall
    - _Requirements: 17.7, 17.8_
  - [ ] 33.5 Client: forest scene (trees, mist, paths), creatures sized S/M/L, Roll the Dice on the Bounty_Board, blood-moon theme and hunt HUD
    - _Requirements: 17.2–17.5, 17.7, 23.1_

- [ ] 34. Proximity voice [P1]
  - [ ] 34.1 TURN provider account (you); `GET /api/voice/ice`; guests refused
    - _Requirements: 18.2, 18.3, 18.8_
  - [ ] 34.2 Pairing per Area (Room or Table, nearest 6, hysteresis), signaling relay, Sealed_Chamber muting
    - _Requirements: 18.2, 18.5, 18.6, 15.8_
  - [ ] 34.3 Client voice: microphone permission, peers, distance gain, full gain at Tables, mute indicator
    - _Requirements: 18.1, 18.4, 18.7, 15.4_

- [ ] 35. Shared Diff_View [P1]
  - Mirror diff (PR or last commit), per-Room state and auto-close, read-only panel opened from Pillar or Ghost cards
  - _Requirements: 19.1–19.6_

- [ ] 36. Layer 5 integration test, checkpoint, deploy [P0]
  - Forest pool excludes unlabeled and claimed items → Vanquish claims and hides the creature for others → dice roll → hunt leaderboard; voice pairing around the radius (if built); diff delivery on Room entry (if built)
  - _Requirements: 17.4, 17.5, 17.6, 17.7, 18.5, 19.3_

---

### Layer 6 — Full demo, polish, terminal, replay (target: 3 Dec)

- [ ] 37. Demo director [P0]
  - [ ] 37.1 Scripted timeline through real event paths: Familiar walks, acts, asks permission (guests can approve), banishes Ghosts; Ghosts re-haunt; lich HP cycle; Tavern residents at a Table with a topic sign; forest creatures
    - _Requirements: 22.5_
  - [ ] 37.2 Minimums and 30-minute reset; multiple concurrent guests
    - _Requirements: 22.6, 22.9_

- [ ] 38. Presentation polish [P0]
  - Particles (footsteps, banish, teleport, damage numbers), camera look-ahead and gentle shake (respecting reduced motion), audio mix and volume controls, performance pass to the 60 FPS budget with 20 characters
  - _Requirements: 23.2–23.6, 25.1_

- [ ] 39. Terminal stream [P2]
  - [ ] 39.1 `cli/src/redact.ts` with unit tests for every pattern (required: security boundary)
    - _Requirements: 20.4_
  - [ ] 39.2 `rr stream -- <command…>`, `/term` namespace with limits and reconnect window, LIVE badges, xterm.js read-only panel; guests refused
    - _Requirements: 20.1–20.3, 20.5–20.9_

- [ ] 40. History replay [P2]
  - Commits and replay endpoints with layout cache; State_Snapshot writer; History_Slider with a separate replay scene for that Player only
  - _Requirements: 21.1–21.7_

- [ ] 41. Manual Alliances and War_Rooms [P2]
  - Two-Guildmaster confirmation, War_Room Area with chat and a label-filtered Bounty_Board
  - _Requirements: 16.6, 16.7_

- [ ] 42. Final integration pass and deploy [P0]
  - Full guest walkthrough on production on two devices at once; all tests green; the demo director running; app reachable through 29 January 2027

---

### Ship — documentation, video, submission (target: 3–4 Dec)

- [ ] 43. README: pitch, guest link, screenshots, architecture diagram, local setup (GitHub App, Neon, smee, env), CLI, Familiar_Bridge and MCP setup for Kiro, CI template, testing and the 10 properties, asset licenses, MIT license [P0]
- [ ] 44. Publish the CLI as `reporealm-cli` on npm (or document workspace use) and include `reporealm-template.yml` in the docs [P1]
- [ ] 45. Devpost write-up: the Frankenstein pitch (GitHub + HD-2D world + WebRTC + ACP agents); Kiro usage (spec workflow, steering, shell hooks, MCP server, ACP Familiar_Bridge, live agent sessions, property-based tests); the anti-surveillance principles [P0]
- [ ] 46. Demo video under 3 minutes, public on YouTube: guest entry → Guild Hall → save a broken test, Ghost rises, room darkens → claim and fix, torches light → PR summons the Merge_Lich, party fights, Vault opens → summon a Familiar, approve its action in the world → walk through the Tavern door, encounter, Adventurer Card, high-five → Roll the Dice in the Haunted Forest [P0]
- [ ] 47. Final submission checklist (you) [P0]
  - Public repository; MIT license shown in the About section; `.kiro/` committed; working app URL with guest instructions; public video; category Frankenstein; bonus tracks checked against the official rules; submitted before **5 Dec, 3:30 AM IST**; app online through **29 Jan 2027**

---

## Notes

- **Cut line if time runs short:** drop `[P2]` tasks first (39 terminal, 40 replay, 41 War_Rooms), then `[P1]` (34 voice, 35 diff, 44 npm). Never cut the demo director (37), polish (38), or Familiars (Layer 4).
- **Familiar testing:** automated tests and animation work use the fake agent from task 28.5; live Kiro sessions are for task 31 and the video.
- **Properties:** 1 (9.3), 2 (17.2), 3 (20), 4 (16.2), 5 (19.2), 6 (27.4), 7 (4.4), 8 (8.6), 9 (4.2), 10 (33.2).
- Visual design of panels comes from `/design`; art and audio come from the licensed packs in `assets/`.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "3.1", "3.2", "3.3", "12.8"] },
    { "id": 1, "tasks": ["1.2", "2.1", "3.4"] },
    { "id": 2, "tasks": ["2.2", "2.3", "4.1"] },
    { "id": 3, "tasks": ["2.4", "4.2", "4.3", "5.1", "9.2", "11.1"] },
    { "id": 4, "tasks": ["4.4", "4.5", "5.2", "6.1", "7.1", "7.4", "9.3", "9.5", "11.3"] },
    { "id": 5, "tasks": ["6.2", "6.3", "7.2", "7.3", "8.1", "11.5", "12.1"] },
    { "id": 6, "tasks": ["6.4", "7.5", "8.2", "9.1", "10", "11.2", "12.2"] },
    { "id": 7, "tasks": ["7.6", "8.3", "9.4", "12.3"] },
    { "id": 8, "tasks": ["8.4", "11.4", "12.4", "12.5"] },
    { "id": 9, "tasks": ["8.5", "12.7", "13"] },
    { "id": 10, "tasks": ["8.6", "12.6"] },
    { "id": 11, "tasks": ["14"] },
    { "id": 12, "tasks": ["15"] },
    { "id": 13, "tasks": ["16.1", "17.1", "18.1"] },
    { "id": 14, "tasks": ["16.2", "16.3", "17.2", "17.3", "18.2"] },
    { "id": 15, "tasks": ["18.3", "19.1"] },
    { "id": 16, "tasks": ["19.2", "19.3", "20"] },
    { "id": 17, "tasks": ["21"] },
    { "id": 18, "tasks": ["22"] },
    { "id": 19, "tasks": ["23.1", "24.1"] },
    { "id": 20, "tasks": ["23.2", "23.3", "24.2", "24.3", "24.4", "24.5", "24.6"] },
    { "id": 21, "tasks": ["25"] },
    { "id": 22, "tasks": ["26"] },
    { "id": 23, "tasks": ["27.1", "28.1"] },
    { "id": 24, "tasks": ["27.2", "27.3", "28.2", "28.3", "28.4", "28.5"] },
    { "id": 25, "tasks": ["27.4", "29", "30"] },
    { "id": 26, "tasks": ["31"] },
    { "id": 27, "tasks": ["32"] },
    { "id": 28, "tasks": ["33.1", "34.1", "35"] },
    { "id": 29, "tasks": ["33.2", "33.3", "34.2"] },
    { "id": 30, "tasks": ["33.4", "33.5", "34.3"] },
    { "id": 31, "tasks": ["36"] },
    { "id": 32, "tasks": ["37.1", "38", "39.1", "40", "41"] },
    { "id": 33, "tasks": ["37.2", "39.2"] },
    { "id": 34, "tasks": ["42"] },
    { "id": 35, "tasks": ["43", "44", "45", "46"] },
    { "id": 36, "tasks": ["47"] }
  ]
}
```
