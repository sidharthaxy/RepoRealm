# Implementation Plan: RepoRealm v2

## Overview

Five phases, on branch `feat/realm-map`, committed after every task and never pushed until the
owner decides (see Phase 5). Rules: `CLAUDE.md` and `.kiro/steering/workflow-rules.md`.
Status board and session log: `progress/PROGRESS.md`.

**Deadline:** 4 Dec 2026, 2:00 PM PT = **5 Dec, 3:30 AM IST**. Target submission: **4 Dec, 10 PM IST**.
**Priorities:** `[P0]` must ship, `[P1]` should ship, `[P2]` only if time is left.
**Every task ends with:** `pnpm typecheck && pnpm lint && pnpm test`, tick the box, update
`progress/PROGRESS.md`, commit `P<phase>.<task>: …`.

## Tasks

### Phase 0: Set-up (3 Dec, done)

- [x] 0.1 Branch `feat/realm-map`; local `packages/server/.env` from the example (git-ignored)
- [x] 0.2 Rules: `CLAUDE.md`, `.claude/settings.json` (deny push and global installs), `.kiro/steering/workflow-rules.md`, architecture rule 13 updated for agent-prompt hooks
- [x] 0.3 Spec `realm-v2` (requirements 37–49, design, properties 17–20) and `progress/PROGRESS.md`

### Phase 1: One way to travel, one way to meet (3 Dec, ~10 h) [P0]

- [ ] 1.1 `MapView` request in the shared `RealmSim` (places, counts, `enter` from `canEnter`, people, rooms) and `mapLayout` in `shared/src/layout/map.ts` [P0]
  - _Requirements: 37.2–37.7, 38.2_
- [ ] 1.2 Write the property test for the map (Property 17) [P0]
  - **Property 17: The map never offers what access denies**
  - _Requirements: 37.6, 37.7, 40.1_
- [ ] 1.3 `RealmMap.tsx` panel: Realm tab, "You are here", click to travel, greyed places with reasons; Tab and Esc in `WorldView.tsx`; Waystones open it [P0]
  - _Requirements: 37.1, 37.5, 37.6, 37.7, 37.9_
- [ ] 1.4 People tab: move `DirectoryPanel` in (search, Visit Foyer, Knock, Alliances) [P0]
  - _Requirements: 37.8_
- [ ] 1.5 Room_Map inside a Crypt: Rooms by health, markers, click to walk [P0]
  - _Requirements: 38.1–38.3_
- [ ] 1.6 Clear navigation: HUD names and groups, "Map" button, leave-to-title in Settings, door and portal signposts, hide guest dead ends [P0]
  - _Requirements: 39.1–39.4_
- [ ] 1.7 One Join_Card: `cards` on the Server, `card` notification, `JoinCard.tsx` with a queue; invites, flares, and knocks moved onto it [P0]
  - _Requirements: 42.1–42.4_
- [ ] 1.8 Ask to join: `join:ask` action, from the People tab and Adventurer_Cards [P0]
  - _Requirements: 40.1–40.4_
- [ ] 1.9 Meet: Spot picker, people picker (≤ 8), `meet` action, seat on accept [P1]
  - _Requirements: 41.1–41.5_
- [ ] 1.10 Write the property test for Join and Meet (Property 18) [P0]
  - **Property 18: Join and Meet never move anyone where they can't go**
  - _Requirements: 40.3, 40.4, 41.3, 41.5, 42.4_
- [ ] 1.11 Demo Realm: Demo guide steps for the map, a join, and a Meet; check offline in `LocalSource` [P0]
  - _Requirements: 37.9_

### Phase 2: Deeper Kiro (3 Dec evening, ~5 h) [P0]

- [ ] 2.1 Custom agents `.kiro/agents/ghost-hunter.md`, `lich-raider.md`, `realm-oracle.md` with scoped tools and write paths [P0]
  - _Requirements: 48.1, 48.2_
- [ ] 2.2 RepoRealm Power: `powers/reporealm/POWER.md`, `mcp.json`, `steering/` (hunt Ghosts, fight the Lich, world rules); README install steps [P0]
  - _Requirements: 47.1, 47.2_
- [ ] 2.3 `rr note <text>` CLI command (through the existing `report_progress` route) [P0]
  - _Requirements: 49.3_
- [ ] 2.4 Hooks: `guard-domain.json` (Pre Tool Use, agent prompt), `pbt-after-task.json` (Post Task Execution), `familiar-done.json` (Stop → `rr note`) [P0]
  - _Requirements: 49.1–49.3_
- [ ] 2.5 Scoped steering: `forge-art.md` (fileMatch), `server-security.md` (fileMatch), `demo-script.md` (manual) [P0]
  - _Requirements: 49.4_
- [ ] 2.6 Summon prompts name an agent when `kiro-cli acp` supports it; otherwise document it [P1]
  - _Requirements: 48.3_
- [ ] 2.7 Try one real task in Kiro Web with a custom agent as a sub-agent; notes for the write-up (you) [P1]

### Phase 3: A more haunted world that stays calm (4 Dec morning, ~8 h) [P1]

- [ ] 3.1 `domain/creatures.ts` facts reducer and `creaturesAt`; config defaults; `Repo.creatureFacts` migration; webhook routing for `pull_request`, `pull_request_review`, `check_suite`; manifest event [P1]
  - _Requirements: 43.1–43.4, 43.7_
- [ ] 3.2 Write the property test for creatures (Property 19); add `creatures.ts` to `familiarImports.test.ts` [P1]
  - **Property 19: Creatures follow GitHub facts exactly**
  - _Requirements: 43.1, 43.2, 43.3, 43.6_
- [ ] 3.3 Headless Horseman sprite and Hall ride loop; opens the PR on interact; map counts [P1]
  - _Requirements: 43.5, 43.6_
- [ ] 3.4 Will-o'-wisp guide to claims and card destinations [P1]
  - _Requirements: 44.1_
- [ ] 3.5 Portal glow by Crypt health [P1]
  - _Requirements: 45.2_
- [ ] 3.6 Spookiness setting (Low default with reduced motion) and Bestiary tab [P1]
  - _Requirements: 45.3, 45.4_
- [ ] 3.7 Mummy sprite and placement [P1]
  - _Requirements: 43.2, 43.5_
- [ ] 3.8 Witch (Town Crier) and Scarecrow (Bounty_Board) props and zones [P1]
  - _Requirements: 44.2, 44.3_
- [ ] 3.9 Banshee sprite; tense music and green fog while main is red [P2]
  - _Requirements: 43.3_
- [ ] 3.10 Ambience: moonlight shafts, floor fog, bats, candle flicker, scaled by Spookiness [P2]
  - _Requirements: 45.1_
- [ ] 3.11 Demo Realm: one of each creature; Sprite Forge snapshot hashes for new sprites [P1]
  - _Requirements: 43.8_

### Phase 4: Town Crier and Kiro Crew (4 Dec midday, ~3 h) [P1]

- [ ] 4.1 `domain/crier.ts` digest and the Witch's panel [P1]
  - _Requirements: 46.1, 46.2_
- [ ] 4.2 Write the property test for the digest (Property 20) [P1]
  - **Property 20: The Town Crier carries no personal data**
  - _Requirements: 46.1, 46.2_
- [ ] 4.3 MCP `post_notice` tool and Server route (Zod, rate limit, membership) [P1]
  - _Requirements: 46.3_
- [ ] 4.4 Kiro Crew scheduled job (`docs/crew/town-crier.md`), run once for real (you) [P1]
  - _Requirements: 46.4_

### Phase 5: Ship (4 Dec, ~10 h) [P0]

The owner decides when to push. Deploys build from GitHub, so 5.1 is the first push.

- [ ] 5.1 Owner review and push of `feat/realm-map`; merge to `main` (you) [P0]
- [ ] 5.2 Deploy: Neon, Render Blueprint, Vercel; wire URLs and secrets; keep-alive on (original task 34) [P0]
- [ ] 5.3 GitHub App and test organization; live check of sign-in, sync, webhooks, `rr` (original tasks 13, 39) [P0]
- [ ] 5.4 Live Familiar on the test organization, recorded for the video (original task 40) [P0]
- [ ] 5.5 Rewrite `docs/kiro.md` with one section per judging question (IDE/CLI/Web/Crew, custom agents, hooks, spec, steering, MCP, PBT, Powers) [P0]
- [ ] 5.6 README and Devpost: guest link, new features, a "how we differ" line (Gather, Pixel Agents, CodeCity), screenshots [P0]
- [ ] 5.7 Demo video under 3 minutes (original task 36) [P0]
- [ ] 5.8 Submission checklist: public repo, MIT, `.kiro/` committed, app URL, video, category Frankenstein, bonus prizes; submit by 4 Dec 10 PM IST (original task 38) [P0]

## Notes

- **Cut line:** drop `[P2]` first (3.9, 3.10), then in this order: 4.4, 3.8, 3.7, 1.9, 3.3–3.6. Never cut Phase 1's map and Join_Card, Phase 2, or Phase 5.
- **Offline first:** every UI task must work in the offline Demo Realm (`pnpm dev`, `?guest=1`).
- **No installs** beyond project dependencies; the browser smoke test runs only in CI.
- **Properties:** 17 (1.2), 18 (1.10), 19 (3.2), 20 (4.2).
