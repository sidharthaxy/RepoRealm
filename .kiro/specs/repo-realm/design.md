# Design Document: RepoRealm

## Overview

RepoRealm is a Halloween-themed HD-2D world for remote engineering teams. A GitHub organization becomes a **Realm**, each GitHub team a **Guild** with a **Guild Hall**, and each repository the team can access a **Crypt** of Rooms. Failing tests are Ghosts, issues are Gremlins, failing pull requests summon a Merge_Lich, and lint errors are Spike_Traps. A shared **Tavern** (one door) brings teams together; a **Haunted Forest** per Guild turns small open bugs into random encounters; **Familiars** show real Kiro agent sessions, driven over the Agent Client Protocol (ACP), with permission approvals inside the world.

### Workspaces

| Workspace | Role |
|---|---|
| `shared` | Types, Zod schemas, Socket.io protocol, config, pure domain reducers, access rules, layout generators, shared movement physics |
| `server` | Express + Socket.io, GitHub App integration, Realm sync, Area runtimes, managers, Prisma/PostgreSQL |
| `client` | React + Vite + Tailwind shell (all UI panels); react-three-fiber world renderer (HD-2D) |
| `cli` | `rr`: login, test/lint submission, terminal stream, Familiar_Bridge (ACP client), familiar hook commands |
| `mcp-server` | stdio MCP server exposing RepoRealm tools to Kiro agents |

### Key decisions

| # | Decision | Why |
|---|---|---|
| D1 | **GitHub App, read-only**, installed on an org (or a personal account) | One webhook URL; org members, teams, and repo permissions come from GitHub; nothing to administer twice |
| D2 | **Access is a pure function of GitHub state** (`shared/src/access.ts`) | One place decides every entry; property-tested (Property 9) |
| D3 | **Areas, not a continuous world.** Each Guild Hall, Crypt, Tavern, Forest, and War Room is its own `AreaRuntime`; moving between them is a Transition | Simple to build, scales with the company, no global map to lay out |
| D4 | **Blobless git mirror per repository** via `simple-git` | Trees, sizes, history, diffs without API rate limits; cheap History Replay |
| D5 | **Pure, state-setting domain reducers** in `shared/src/domain` | Idempotent by construction; property tests need no database |
| D6 | **One serial event queue per Realm; durable writes before world commands** | No races between webhooks, test runs, and social actions; the Game_Loop stays I/O-free |
| D7 | **Shared 2D movement physics** (Matter.js on the X–Z floor plane) on server and client | Smooth free movement; client prediction matches the server |
| D8 | **Three.js HD-2D renderer** (react-three-fiber, drei, postprocessing) | Pixel-art billboards in a lit 3D scene: the look that makes the demo memorable. Rendering is fully separate from simulation |
| D9 | **Familiars over ACP from the developer's machine** (`rr familiar`) | Uses the developer's own Kiro login and credits, sees every real agent step, and lets permission prompts be answered in the world |
| D10 | **Per-socket sequenced stream with interest management** inside an Area | Bandwidth stays small; no false sequence gaps |

---

## Architecture

### Component diagram

```mermaid
graph TD
  subgraph Browser["client"]
    UI["React panels<br/>(HUD, chat, cards, directory, boards)"]
    R3F["react-three-fiber world<br/>(HD-2D scene, sprites, lights, post)"]
    Store["Zustand stores"]
    Pred["Prediction (shared physics)"]
    VoiceC["Voice (WebRTC + WebAudio)"]
    Audio["Audio (Howler)"]
  end

  subgraph Server["server (one Node process)"]
    REST["Express REST"]
    WH["/webhooks/github"]
    IO["Socket.io: /, /term, /familiar"]
    RealmSvc["Realm service<br/>(org, teams, repo access sync)"]
    Access["Access rules (shared)"]
    subgraph RR["RealmRuntime (one per Realm)"]
      Q["Event queue (serial)"]
      subgraph AR["AreaRuntime × N"]
        Inbox["Command inbox"]
        Loop["Game_Loop 60 Hz"]
        Bcast["Broadcaster 20 Hz"]
      end
      BW["Batch_Writer"]
    end
    Mgrs["Managers: ghost, boss, spike, progress, chat, social, forest, familiar, voice, diff, terminal, replay, demo"]
    Mirror["RepoMirror (blobless clones)"]
  end

  DB[("PostgreSQL")]
  GitHub["GitHub"]
  TURN["STUN/TURN"]
  CLI["rr CLI"]
  Bridge["rr familiar<br/>(ACP client)"]
  KiroCLI["kiro-cli acp"]
  MCP["mcp-server"]

  UI <--> Store
  R3F <--> Store
  Pred <--> R3F
  Store <-- "snapshot / delta" --> IO
  VoiceC <-. "media" .-> TURN
  CLI -- "HTTPS (Repo_Token)" --> REST
  Bridge -- "socket /familiar" --> IO
  Bridge -- "stdio JSON-RPC" --> KiroCLI
  KiroCLI -- "stdio" --> MCP
  MCP -- "HTTPS" --> REST
  GitHub -- "webhooks" --> WH
  REST --> Q
  WH --> Q
  IO --> Q
  Q --> Mgrs
  Mgrs --> DB
  Mgrs --> Inbox
  Inbox --> Loop --> Bcast --> IO
  Loop --> BW --> DB
  RealmSvc --> GitHub
  Mgrs --> Mirror --> GitHub
  Access -.-> Q
```

### Process model

- **One Node process** (one server instance). A `RealmRuntime` exists per active Realm; it owns the Realm's **event queue** (a promise chain that processes every state-changing event one at a time) and a set of `AreaRuntime`s created on demand and unloaded after 10 minutes with no occupants and no events.
- **Event handling:** validate (Zod) → check access (pure rules) → load state → run the pure reducer → persist in **one Prisma transaction** → push `WorldCommand`s to the affected Areas' inboxes.
- **AreaRuntime Game_Loop (60 Hz fixed step):** drain the inbox; apply each occupant's latest input via the shared physics; advance Familiar waypoint movement; step Matter.js; detect exits (doors, Portals, Tavern_Door, Forest exit) and zone entry (Tables, Spike_Traps, encounter ranges); apply spike damage; mark changes dirty. No I/O.
- **Broadcaster (20 Hz per Area):** per-socket payload filtered by the socket's interest set, with a per-socket `seq` and `ackInput`.
- **Batch_Writer:** every 500 ms per Area, persists presence (last Area), Familiar state, and coalesced State_Snapshots.
- **Transitions:** a `transfer(player, toArea, spawn)` command removes the player from one AreaRuntime and adds them to another inside the same RealmRuntime; the client receives `area:enter` with a fresh snapshot and plays the fade/teleport effect.

### Key flows

#### Save a file → a Ghost appears

```mermaid
sequenceDiagram
  participant Hook as Kiro or editor save hook
  participant CLI as rr test --changed
  participant API as POST /api/test-runs
  participant Q as Realm event queue
  participant GM as Ghost reducer + manager
  participant A as Crypt AreaRuntime
  participant C as Clients in that Crypt
  Hook->>CLI: file saved
  CLI->>CLI: vitest related --reporter=json
  CLI->>API: Test_Run (Bearer rr_ token)
  API->>Q: enqueue (202)
  Q->>GM: applyTestRun
  GM->>GM: persist TestRun, TestFileState, Ghosts (tx)
  GM->>A: upsertGhost / removeGhost
  A->>C: delta; Room lighting recomputed client-side
```

#### Summon a Familiar and approve its action in the world

```mermaid
sequenceDiagram
  participant P as Player (client)
  participant S as Server
  participant B as rr familiar (bridge)
  participant K as kiro-cli acp
  P->>S: familiar:summon {target: ghost testId}
  S->>B: summon {prompt, roomId}
  B->>K: session/new + session/prompt
  K-->>B: session/update (plan, tool_call: read/edit/execute)
  B->>S: familiar:action {kind, path, title, status}
  S->>P: Familiar walks to the Room, animates
  K->>B: session/request_permission (run tests?)
  B->>S: familiar:permission {id, title, options}
  S->>P: Familiar raises hand; Approve / Deny
  P->>S: familiar:decision {id, optionId}
  S->>B: decision
  B->>K: permission response
  K-->>B: tests run, file edited
  Note over B,S: rr test runs from the hook → Ghost banished by the normal Test_Run path
```

---

## Components and Interfaces

### Repository layout

```
reporealm/
  .kiro/  specs/repo-realm/  steering/  hooks/  settings/mcp.json
  design/                    # UI design: tokens and screens, made in Kiro
  assets/                    # licensed tiles, sprites, audio + LICENSES.md
  packages/
    shared/src/  types.ts schemas.ts protocol.ts config.ts access.ts
                 domain/ (ghosts gremlins lich spikes progress forest social ids)
                 layout/ (crypt.ts hall.ts tavern.ts forest.ts types.ts)
                 physics/ (movement.ts colliders.ts)
    server/src/  app.ts env.ts
                 http/ github/ (app.ts webhooks.ts mirror.ts sync.ts)
                 runtime/ (RealmRuntime.ts AreaRuntime.ts gameLoop.ts broadcaster.ts batchWriter.ts interest.ts)
                 managers/ (ghost boss spike progress chat social forest familiar voice diff terminal replay demo directory)
                 auth/ prisma/ demo/
    client/src/  main.tsx routes/ ui/ (panels) world/ (scenes, sprites, lights, post, cosmetics) net/ store/ audio/
    cli/src/     index.ts commands/ (login test lint stream familiar) acp/ (bridge.ts mapping.ts) redact.ts
    mcp-server/src/ index.ts tools.ts api.ts
```

### Shared contracts (`shared`)

```ts
export type RealmId = string;          // "org:<githubOrgId>" | "user:<githubUserId>" | "demo"
export type GuildId = string;          // "<realmId>/team:<githubTeamId>"
export type AreaId = string;           // "hall:<guildId>" | "crypt:<repoId>" | "tavern:<realmId>" | "forest:<guildId>" | "war:<allianceId>"
export type RoomId = string;           // repo-relative dir path; "" = Lobby (crypt areas only)
export type TestId = string;           // "<testFile> > <describe…> > <title>"

export interface TestRunInput { repo: string; commitSha: string; prNumber?: number; prHeadSha?: string; runAt: number; testFiles: string[]; results: TestResult[] }
export interface TestResult { testId: TestId; testFile: string; status: "pass" | "fail" | "skip"; failureMessage?: string }
export interface LintRunInput { repo: string; commitSha: string; runAt: number; files: { path: string; errorCount: number }[] }

export type EntityKind = "player" | "familiar" | "ghost" | "gremlin" | "lich" | "spike" | "chest" | "creature" | "flare";
// Characters carry x, z (floor plane, world units = tiles), facing (0–7), anim state.
```

### Socket.io protocol (`shared/src/protocol.ts`)

| Direction | Event | Payload |
|---|---|---|
| C→S | `input` | `{ inputSeq, ix, iz }` (∈ [-1, 1]) |
| C→S | `request_snapshot` | `{}` |
| C→S | `waystone:travel` | `{ to: { kind: "hall" \| "foyer" \| "tavern" \| "war", id } }` |
| C→S | `knock` / `knock:answer` | `{ guildId }` / `{ knockId, accept }` |
| C→S | `chat:send` | `{ channel, body }` |
| C→S | `claim` / `release` | `{ kind: "ghost" \| "gremlin" \| "issue", id }` |
| C→S | `encounter:act` | `{ otherId, action: "wave" \| "card" \| "chat" }` |
| C→S | `table:sit` / `table:stand` / `table:topic` | `{ tableId }` / `{}` / `{ topic }` |
| C→S | `invite:send` / `invite:answer` | `{ toPlayerId }` / `{ inviteId, accept }` |
| C→S | `flare:fire` / `flare:go` | `{ note? }` / `{ flareId }` |
| C→S | `emote` | `{ kind: "wave" \| "cheer" \| "dance" \| "highfive" }` |
| C→S | `status:set` | `{ line?, sealed?, hideLocation?, encounters? }` |
| C→S | `dice:roll` / `dice:accept` | `{ size? }` / `{ itemId }` |
| C→S | `hunt:start` / `hunt:end` | `{ durationMin }` / `{}` (Guildmaster) |
| C→S | `familiar:summon` / `familiar:decision` | `{ target }` / `{ requestId, optionId }` |
| C→S | `diff:open` / `diff:close`, `voice:state`, `voice:signal` | as named |
| S→C | `area:enter` | `{ areaId, kind, layoutRef, seq, selfId, ackInput, entities[], zones[] }` (a full snapshot) |
| S→C | `delta` | `{ seq, ackInput, upserts[], removes[], positions: [id, x, z, facing, anim][] }` |
| S→C | `notify` | `{ kind: "invite" \| "knock" \| "flare" \| "summon" \| "hunt" \| "xp" \| "trophy", … }` |
| S→C | `fx` | transient effects: `ghostBanished`, `lichHit`, `vaultOpened`, `respawn`, `highfive`, `teleport` |
| S→C | `card` | an Adventurer_Card (redacted per viewer) |
| S→C | `familiar:permission` | `{ requestId, familiarId, title, kind, options[] }` |
| S→C | `chat:history`, `chat:message`, `roster`, `diff:state`, `term:*`, `voice:*`, `session:expired` | as named |

### REST API

| Method & path | Auth | Purpose |
|---|---|---|
| `GET /auth/github/login`, callback, `POST /auth/exchange` | none | GitHub App user authorization → session JWT |
| `POST /auth/guest` | none | guest JWT for the Demo_Realm |
| `POST /auth/device/start`, `/auth/device/poll` | none | `rr login` → personal Repo_Token |
| `GET /api/me` | JWT | Player, Realms, Guilds, primary Guild, settings |
| `GET /api/realms/:id/directory?q=` | JWT | Waystone_Directory search (Guilds, people, repos), filtered by access |
| `GET /api/areas/:id/layout` | JWT | layout JSON (ETag = layout version) |
| `GET /api/guilds/:id/board` | JWT | Bounty_Board (quests from repos the viewer can access) |
| `PATCH /api/guilds/:id/settings` | Guildmaster | Foyer_Setting, open labels, Slack link, banner |
| `POST/DELETE /api/realms/:id/tokens` | Realm admin | Repo_Tokens |
| `POST /api/test-runs`, `POST /api/lint-runs` | Repo_Token | ingestion |
| `POST /api/mcp/:tool` | personal token | MCP tools |
| `POST /api/familiar/hook` | personal token | `rr familiar say/move` from Kiro shell hooks |
| `GET /api/crypts/:repoId/commits`, `/replay/:sha` | JWT | History Replay |
| `GET /api/voice/ice` | JWT (not guest) | STUN/TURN credentials |
| `POST /webhooks/github` | HMAC | GitHub App webhooks |
| `GET /healthz` | none | liveness |

### GitHub App and Realm sync

- **Permissions (read-only):** Repository: Contents, Metadata, Issues, Pull requests, Checks. Organization: Members (for teams, team membership, team repositories).
- **Events:** `installation`, `installation_repositories`, `organization`, `membership`, `team`, `team_add`, `member`, `issues`, `pull_request`, `check_suite`, `push`.
- **Sync (`server/src/github/sync.ts`):** on installation and every 6 hours, and incrementally on membership/team webhooks: list org members, teams (with `privacy: secret | closed`), team members with roles (maintainer → Guildmaster), team repositories. Store as `OrgMember`, `Guild`, `GuildMember`, `GuildRepo`. Personal installations: one Guild (`Solo`) with all installed repos.
- **Per-Player repo permission:** `GET /repos/{owner}/{repo}/collaborators/{username}/permission` with the installation token, cached for 10 minutes in `RepoAccess(playerId, repoId, level, checkedAt)`, refreshed on `member`/`team_add` webhooks. A Player's accessible repos = repos where level ≥ read (team grants and direct grants both count).
- **Login:** user authorization yields a short-lived user token used once to read `/user` and the user's installations; only the GitHub ID and profile are stored.

### Access rules (`shared/src/access.ts`)

```ts
interface AccessFacts {
  isGuest: boolean; realmMember: boolean;          // org membership (or owner of a personal realm)
  guildsOf: Set<GuildId>;                          // the player's Guilds
  readableRepos: Set<string>;                      // repo ids with ≥ read
  foyer: Record<GuildId, "open" | "knock" | "hidden">;
  admittedByKnock: Set<GuildId>;
  allianceMemberOf: Set<string>;                   // war rooms the player may enter
}
function canEnter(f: AccessFacts, area: AreaRef): boolean
```

| Area | Rule |
|---|---|
| Tavern | `realmMember` (guests: only the demo Tavern) |
| Own Guild_Hall (full) | `guildsOf.has(guild)` |
| Another Guild's Foyer | `realmMember && (foyer = open \|\| (foyer = knock && admittedByKnock.has(guild)))` |
| Crypt | `readableRepos.has(repo)` |
| Haunted_Forest | `guildsOf.has(guild)` |
| War_Room | `allianceMemberOf.has(alliance)` |
| Anything in the Demo_Realm | `isGuest \|\| realmMember of demo` |

A Foyer is a zone inside the Guild_Hall Area: visitors are confined to it by a collider (the "velvet rope") that members pass through. Access is re-evaluated on every Transition and whenever sync changes facts; Players who lose access are transferred home (Requirement 2.8).

### Area layouts (`shared/src/layout`)

All generators are **pure and deterministic** (input → layout; no randomness, no clock). Units: 1 tile = 1 world unit; the floor is the X–Z plane.

| Area | Generator | Contents |
|---|---|---|
| Crypt | `generateCryptLayout(tree, lastModified, at, cfg)` | Rooms per directory (layered tree placement), Corridors, Pillars (size from bytes), Gravestones (graveyard strip), Lobby with Antechamber and Vault, spawn, anchors |
| Guild_Hall | `generateHallLayout(guild, crypts, cfg)` | Foyer at the front (velvet rope), Waystone, Bounty_Board, trophy wall, banner, one Portal per Crypt along the back wall (sorted by repo name), Tavern exit, Forest exit |
| Tavern | `generateTavernLayout(cfg)` | Fixed hand-designed layout: Tavern_Door, bar with the Familiar tavern keeper, 6 Tables with sign slots, notice board, Waystone, fireplace |
| Haunted_Forest | `generateForestLayout(guildId, cfg)` | Clearing with paths and tree colliders, seeded by `guildId` hash; creature spawn points |

Crypt generation details (unchanged rules): filter `.git`, `node_modules`, `dist`, `build`, `coverage`, `.next`, `.gitignore` matches, binaries; merge beyond `maxDepth`; merge smallest leaves past `maxRooms`; Room side = `clamp(min, ceil(sqrt(files) × 3) + 4, max)`; layered-tree placement with children sorted by path; L-shaped corridors 3 tiles wide; Pillar footprint `clamp(1, round(log2(bytes / 512)), 3)`; Gravestones for files older than `stalenessDays` relative to `at`.

### Shared movement (`shared/src/physics`)

- Characters are Matter.js circles (radius 0.4 tiles) on the X–Z plane. Input sets a target velocity (4.5 tiles/s; ×1.25 with a Loot_Buff); actual velocity eases toward it over 80 ms (acceleration and deceleration), so starts and stops are smooth.
- `buildColliders(layout, state)` = walls with door gaps, Pillars, Gravestones, sealed Vault, Foyer rope (for non-members), Tavern furniture, forest trees.
- The client simulates its own body with the same code and replays unacknowledged inputs on each `ackInput`; small errors (< 1.5 tiles) are smoothed over 100 ms, larger ones snap. Others are interpolated 100 ms behind.
- Facing = 8-way from velocity; animation state (`idle`, `walk`, `emote:*`, `cast`, `attack`, `hurt`) is part of each position tuple.

### HD-2D renderer (`client/src/world`)

- **Stack:** `three`, `@react-three/fiber`, `@react-three/drei`, `@react-three/postprocessing`. The world canvas sits under React UI panels.
- **Camera:** perspective, FOV 30°, pitched about 50° down, following the player with a critically damped spring (look-ahead 1 tile in the move direction). Gentle zoom on the mouse wheel within limits.
- **Geometry:** floors and walls are **instanced** boxes textured from a pixel-art tile atlas (`NearestFilter`, no mipmaps); wall height 2 tiles; decoration props (candles, bones, cobwebs, shelves) placed deterministically from a hash of each Room's id. One draw call per material via `InstancedMesh`.
- **Characters and enemies:** camera-facing **billboard sprites** (8-direction sheets, 6–8 frames per walk cycle) with a soft blob shadow; Ghosts and creatures bob and drift cosmetically from a hash of their id.
- **Lighting:** a dim ambient and moonlight directional light (the only shadow caster, with a small shadow map); torches and Ghost glows as point lights from a **pool of at most 8 active lights**, assigned to the nearest sources each frame; emissive materials for distant ones.
- **Room health:** each Crypt Room has `haunt = min(1, (ghosts + gremlins + spikes) / 4)`; fog density, ambient level, and torch lighting interpolate from haunt (dark, foggy) to clean (all torches lit) over 1.5 s when it changes.
- **Post-processing:** bloom (emissive threshold), tilt-shift depth-of-field focused on the player, vignette, subtle film grain. "Reduced effects" turns off depth-of-field, bloom, and shadows; reduced-motion disables shake and flashes.
- **Effects:** particles for footsteps, Ghost banishing, Lich hits (damage numbers), teleport swirls, flares (a vertical light beam visible across the Area), blood-moon tint during hunts.
- **Performance budget:** 60 FPS with 20 characters; at most 150 draw calls; frustum culling per Room; sprites batched by atlas.
- **Audio (`client/src/audio`, Howler):** ambient loop per Area kind; SFX for Ghost appear/banish, Lich hit/defeat, Vault open, flare, Familiar cast/attack, encounter chime; master, music, and effects volume sliders.
- **Assets:** licensed packs listed in `assets/LICENSES.md` (CC0 or licenses allowing redistribution); no art taken from commercial games.

### Domain reducers (`shared/src/domain`)

All reducers are pure, synchronous, and **state-setting**: `(state, event) → { state, changes }`.

**Ghosts (`ghosts.ts`).** State `{ files: Record<file, {runAt, runId}>, ghosts: Record<TestId, {testFile, failureMessage, claimantId?, claimedAt?}> }`. For each file in `run.testFiles`: skip if `(runAt, runId) ≤ files[file]`; else record the mark, spawn Ghosts for new failing tests, update changed messages (keeping claims), leave identical ones, remove Ghosts whose test passed or is absent (emitting `ghostBanished`). `applyFileDeleted`, `claim`, `release`, `expireClaims`. The final state depends only on the set of runs received (Property 1).

**Gremlins (`gremlins.ts`).** Per issue `{number, title, state, roomId, githubUpdatedAt, labels, claimantId?}`, applied only if `updated_at ≥ stored`. Exists iff `open`. Room: `area:<path>` label → path in body → Lobby.

**Merge_Lich (`lich.ts`).** Per PR `{state, baseRef, headSha, lastRun?, fallbackFailingChecks?, lich?}`. `applyPrTestRun`: only open PRs to the default branch; ignore stale runs; `hp = failing.length`; spawn if > 0; `maxHp = max`; `hp = 0` → defeated (`lichDefeated`); damage = tests failing in the previous run that now pass (`lichDamaged`). `applyCheckSuite`: fallback HP from failed check count when there is no test data. Closing or merging dismisses without XP.

**Spikes (`spikes.ts`).** Per file `{roomId, errorCount, lastRunAt}`; exists iff `errorCount > 0`; only listed files; ordered by `runAt`.

**Progress (`progress.ts`).** XP via a ledger with unique event keys: `ghost:<testId>:<runId>` (claimant), `lich:<pr>:<runId>:<player>` (damage × 15), `gremlin:<issue>:<closedAt>` (closer), `chest:<chestId>:<player>`, `forest:<itemKey>:<resolvingEventKey>` (hunt leaderboard counts these). Inserted with `ON CONFLICT DO NOTHING`; `GuildMember.xp` incremented only for inserted rows. No XP from presence, time, or activity counts.

**Forest (`forest.ts`).**
```ts
function openPool(facts: { issues: IssueState[]; ghosts: GhostRow[]; openLabels: string[]; guildRepos: Set<string>; readable: Set<string> }): PoolItem[]
```
Returns open, unclaimed issues carrying an open label plus unclaimed Ghosts, in the Guild's repos that the viewer can read; each item has `size` from `size:S|M|L` labels (default S) and a stable `itemKey`. `forestCreatures(pool, guildId, epoch, max)` picks up to `max` items deterministically from a hash of `(guildId, epoch, itemKey)`; `epoch` advances every 10 minutes so the forest changes over time. During a Blood_Moon_Hunt, `max = ∞`. Roll_the_Dice is the one place that uses randomness: the server picks uniformly from the filtered pool (outside reducers).

**Social (`social.ts`).** Pure helpers: `encounterPairs(positions, sealed, enabled, lastPromptAt, now, range)`; `currentQuestFor(player, viewerReadable)` (a claimed item or latest open PR, redacted to "On a quest" if the viewer can't read its repo); `tableMembership`; flare visibility.

### Managers (server)

| Manager | Responsibility |
|---|---|
| `directory` | Waystone_Directory search over Guilds (name, banner, online count, active liches, trophies), people (Adventurer_Card summary), repos; access-filtered |
| `social` | Encounters (server computes pairs each 500 ms per Tavern, prompts at most once per pair per 10 min), cards, Tables (seat zones; voice group + chat channel), Invites (notify anywhere; accept → transfer to Tavern beside inviter), Signal_Flares (beam entity in the Area for 60 s; notify Guild members; `flare:go` transfers if allowed), Emotes (joint high-five when both within 1 tile choose it within 3 s), status, Sealed_Chamber filtering, presence, knocks |
| `forest` | Open_Pool computation per viewer, creature spawns per Forest Area, Vanquish → claim, Roll_the_Dice, hunts (start/end, leaderboard, notice-board post) |
| `familiar` | Bridge sessions, Familiars as entities, action mapping, permission relay with timeout, summon routing, idle removal, MCP endpoints, hook endpoint |
| `ghost`, `boss`, `spike`, `progress`, `chat`, `voice`, `diff`, `terminal`, `replay`, `demo` | as in the requirements, using the reducers above |

### Familiars (Layer 4)

**Familiar_Bridge (`cli/src/acp`)** — `rr familiar [--listen]`:

1. Authenticates with the personal token; opens socket namespace `/familiar`; registers `{ playerId, repo, cwd, idle: true }`.
2. Spawns `kiro-cli acp` (the developer's Kiro login; no API key needed) with stdio pipes and connects using `@agentclientprotocol/sdk` (`ClientSideConnection` + `ndJsonStream`; use whichever client API the installed SDK version exposes). Calls `initialize`, reads `agentCapabilities`, and ignores unknown Kiro extensions.
3. On `summon` (or a prompt typed in the terminal): `session/new` with `cwd`, then `session/prompt` with the built prompt.
4. **`sessionUpdate` mapping** (`acp/mapping.ts`, pure and unit-tested):

| ACP update | Familiar action | Room |
|---|---|---|
| `plan` | `plan` (thought bubble with the first plan entry) | current |
| `tool_call` / `tool_call_update` with kind `read` or `search` | `study` (scroll animation) | Room of the first file location |
| kind `edit` / `delete` / `move` | `attack` (sparks) | Room of the file |
| kind `execute` | `cast` (test or command spell); title = command summary | current |
| kind `think` / `fetch` / `other` | `channel` | current |
| `agent_message_chunk` | `speak` (bubble, last 80 characters, throttled to 1 per 2 s) | current |
| status `completed` / `failed` | `success` / `fizzle` effect | — |

   File paths are mapped to Room ids with the Crypt layout (directory → Room; merged dirs → ancestor Room). Only `{ kind, path, title (≤ 80 chars), status }` is sent (Requirement 14.10).
5. **`requestPermission`:** sends `familiar:permission` with the tool call title and the agent's options; awaits the player's `familiar:decision` (or denies after 2 minutes, choosing a reject option); returns the chosen `optionId`. The bridge also prints the request in the terminal so it can be answered there.
6. **Summon prompt templates:** Ghost → "A test is failing in {repo}: `{testId}` with `{message}`. Find the cause, fix it, and run `pnpm rr test --changed <file>` to verify." Gremlin → issue title, body excerpt, labels. Merge_Lich → PR title and the failing Test_IDs. Every prompt ends with: "Use the reporealm MCP tools to report progress."
7. File system and terminal client capabilities are **not** advertised, so Kiro uses its own built-in tools in `cwd`.

**Server side:** a Familiar is an entity owned by the Player, created on bridge connect, following its Player's Crypt Transitions (it appears in the Crypt the Player enters if the bridge's repo matches). Actions move it along BFS waypoints to the action's Room, then play the animation. One active summon per bridge; summons when the bridge is busy are refused with a message.

**MCP server (`mcp-server`):** stdio, `@modelcontextprotocol/sdk`; tools `get_dungeon_state`, `dispatch_agent_to_room`, `report_progress`, `apply_commit_damage` with shared Zod schemas, forwarding to `/api/mcp/:tool` with `RR_SERVER_URL`, `RR_TOKEN`, `RR_AGENT_ID`. Registered in `.kiro/settings/mcp.json`. `apply_commit_damage` only records `AgentCommitClaim(commitSha → familiar)`; it never changes HP.

**Kiro hooks (no credits):** PostFileSave → `pnpm rr test --changed {{filePath}} --quiet` and `pnpm rr lint {{filePath}} --quiet`; agent stop / task completion → `pnpm rr familiar say "…"`.

**Headless mode (stretch):** if a Kiro API key is available, a GitHub Action can run `kiro-cli chat --no-interactive` for a summoned target in CI and report through the MCP tools; not required for the demo.

### Proximity voice, Diff_View, Terminal_Stream, History Replay

Unchanged in substance from the earlier design, adapted to Areas:

- **Voice:** pairing every 500 ms per Area (same Room or same Table; nearest 6; radius 10 tiles; hysteresis 1.25×; Table = full gain); signaling over Socket.io; `GET /api/voice/ice` gives STUN + short-lived TURN credentials; WebAudio `GainNode` per stream; guests excluded; Sealed_Chamber mutes and disconnects.
- **Diff_View:** one per Room; PR file diff (`refs/pull/<n>/head` vs base) or the last commit touching the file, from the mirror; capped at 200 KB; read-only `react-diff-view`; closes with its opener.
- **Terminal_Stream:** `rr stream -- <cmd>`; line-by-line redaction (GitHub, `rr_`, AWS, JWT, private keys, `secret|token|password|api_key=` assignments, plus `RR_REDACT_PATTERNS`); `/term` namespace; 200 lines/s, 2,000 chars/line, 1 MB; 30 s reconnect; xterm.js with `disableStdin`.
- **Replay:** commits from the mirror (last 100); layout at a commit generated and cached in `Layout`; nearest earlier `StateSnapshot` or a structure-only notice; rendered in a separate scene group for that Player only.

### Guest Demo_Realm

- `POST /auth/guest` → JWT `{ role: "guest", realmId: "demo", guildId: <rotation>, name: "Wandering Soul #n", exp: 2h }`.
- Built at boot from bundled repo bundles in `server/demo/` (for example `hollowmere-web`, `hollowmere-api`, `hollowmere-infra`) into Realm "Hollowmere Inc." with Guilds **Frontend**, **Backend**, and **Platform**, each with its Hall, Crypts, Forest, and Foyer settings (open, open, knock), plus the Tavern.
- **Director (`server/demo/director.ts`):** every 10 s while guests are present, it emits **synthetic events through the real paths** (Test_Runs, issue events, lint runs, Familiar actions and permission requests, Tavern resident movement and emotes). Script: a Familiar walks to a haunted Room, studies, asks permission to run tests (a guest can approve it), attacks, and a synthetic passing run banishes the Ghost; a new failing run haunts another Room; the lich goes 6 → 4 → 5 → 2 → 0 and is re-summoned; two residents chat at a Table with a topic sign. Minimums are enforced; enemy state resets every 30 minutes.
- Guests: no voice, terminal, Familiar_Bridge, tokens, or MCP; demo-only access.

---

## Data Models

Prisma schema (abridged).

```prisma
model Player      { id String @id @default(cuid()); githubId Int @unique; login String; name String?; avatarUrl String?; className String?; statusLine String?; settings Json; createdAt DateTime @default(now()) }
model Realm       { id String @id; kind String; githubAccountId Int @unique; login String; installationId Int?; isDemo Boolean @default(false); createdAt DateTime @default(now()) }
model OrgMember   { realmId String; playerGithubId Int; @@id([realmId, playerGithubId]) }
model Guild       { id String @id; realmId String; githubTeamId Int?; slug String; name String; privacy String; foyer String @default("open"); openLabels String[]; slackUrl String?; banner Json?; @@index([realmId]) }
model GuildMember { guildId String; playerGithubId Int; role String; xp Int @default(0); @@id([guildId, playerGithubId]); @@index([guildId, xp(sort: Desc)]) }
model GuildRepo   { guildId String; repoId Int; @@id([guildId, repoId]) }
model Repo        { id Int @id; realmId String; fullName String; defaultBranch String; layoutVersion String?; @@index([realmId]) }
model RepoAccess  { playerGithubId Int; repoId Int; level String; checkedAt DateTime; @@id([playerGithubId, repoId]) }
model Alliance    { id String @id @default(cuid()); realmId String; guildA String; guildB String; kind String; label String?; @@unique([guildA, guildB, kind]) }
model Presence    { playerId String @id; areaId String?; updatedAt DateTime @updatedAt }     // last Area only; no history
model RepoToken   { id String @id @default(cuid()); realmId String; playerId String?; tokenHash String @unique; label String; createdAt DateTime @default(now()); revokedAt DateTime? }
model Layout      { repoId Int; commitSha String; commitTime DateTime; data Json; @@id([repoId, commitSha]) }
model TestRun     { runId String @id; repoId Int; commitSha String; prNumber Int?; runAt BigInt; failingCount Int; results Json; tokenId String; receivedAt DateTime @default(now()); @@index([repoId, prNumber, runAt]) }
model TestFileState { repoId Int; testFile String; lastRunAt BigInt; lastRunId String; @@id([repoId, testFile]) }
model Ghost       { repoId Int; testId String; testFile String; roomId String; failureMessage String; claimantId String?; claimedAt DateTime?; @@id([repoId, testId]) }
model Issue       { repoId Int; number Int; title String; state String; labels String[]; roomId String; githubUpdatedAt DateTime; closedByGithubId Int?; claimantId String?; claimedAt DateTime?; @@id([repoId, number]) }
model PullRequest { repoId Int; number Int; title String; state String; baseRef String; headSha String; authorGithubId Int; githubUpdatedAt DateTime; lastRunAt BigInt?; lastRunId String?; lastFailing Json?; fallbackChecks Int?; lichHp Int?; lichMaxHp Int?; lichStatus String?; @@id([repoId, number]) }
model LichDamage  { id String @id @default(cuid()); repoId Int; prNumber Int; runId String; commitSha String; attackerType String; attackerId String?; amount Int; @@unique([runId, prNumber]) }
model Trophy      { id String @id @default(cuid()); guildId String; kind String; title String; detail Json; createdAt DateTime @default(now()) }
model AgentCommitClaim { repoId Int; commitSha String; familiarId String; prNumber Int; @@id([repoId, commitSha]) }
model LintFile    { repoId Int; filePath String; roomId String; errorCount Int; lastRunAt BigInt; @@id([repoId, filePath]) }
model XpEvent     { id String @id @default(cuid()); guildId String; eventKey String; playerGithubId Int; amount Int; reason String; huntId String?; createdAt DateTime @default(now()); @@unique([guildId, eventKey]) }
model LootChest   { id String @id @default(cuid()); repoId Int; roomId String; commitSha String; x Float; z Float; expiresAt DateTime; @@unique([repoId, commitSha]) }
model LootOpen    { chestId String; playerId String; @@id([chestId, playerId]) }
model PlayerBuff  { playerId String; kind String; expiresAt DateTime; @@id([playerId, kind]) }
model Hunt        { id String @id @default(cuid()); guildId String; startedBy String; startsAt DateTime; endsAt DateTime; endedAt DateTime? }
model ChatMessage { id String @id @default(cuid()); channel String; senderType String; senderId String?; senderName String; body String; createdAt DateTime @default(now()); @@index([channel, createdAt]) }
model NoticePost  { id String @id @default(cuid()); realmId String; guildId String?; kind String; body Json; createdAt DateTime @default(now()) }
model StateSnapshot { repoId Int; commitSha String; commitTime DateTime; state Json; @@id([repoId, commitSha]); @@index([repoId, commitTime]) }
model ProcessedDelivery { deliveryId String @id; receivedAt DateTime @default(now()) }
```

**Not persisted:** positions, Player_HP, inputs, encounter cooldowns, Table seats, invites, knocks, flares, voice pairs, Diff_Views, streams, Familiar sessions. **Never stored:** location history, time-online, activity counts (Requirement 24.7).

---

## Correctness Properties

*Each property is a fast-check test (at least 100 runs; 300 for Properties 1, 2, and 9) against pure functions or a deterministic model.*

### Property 1: Ghosts mirror the latest run per test file, regardless of delivery order

*For any* set of Test_Runs delivered in any order with any duplicates: at most one Ghost per Test_ID after every step; the final Ghosts equal, per file, the failing tests of the run with the greatest `(runAt, runId)` that included that file; any two delivery orders give identical state.

**Validates: Requirements 9.2, 9.3, 9.4, 9.5, 9.7, 9.8**

### Property 2: Merge_Lich HP is exact and never negative

*For any* sequence of PR test runs, PR webhooks, and check suites in any order: HP ≥ 0; with test data, HP equals the failing count of the latest applied run; `maxHp ≥ hp`; a lich is active only while the PR is open and HP > 0.

**Validates: Requirements 11.2, 11.3, 11.4, 11.5, 11.6, 11.8, 11.9**

### Property 3: Every reducer is idempotent from any reachable state

*For any* event history and any event in it, re-applying that event produces identical state and no changes.

**Validates: Requirements 10.7, 11.10, 12.1, 9.8**

### Property 4: Gremlins follow the latest known issue state

*For any* sequence of issue webhooks with duplicates and reordering: at most one Gremlin per issue; a Gremlin exists exactly when the state with the greatest `updated_at` is open.

**Validates: Requirements 10.2, 10.4, 10.5, 10.7**

### Property 5: XP is awarded at most once per event

*For any* event log, processing it once or with repeats yields identical ledgers and XP totals; no XP row is ever produced by presence, chat, or movement events.

**Validates: Requirements 13.6, 13.7**

### Property 6: Familiars and MCP cannot change enemies

*For any* interleaving of enemy events with MCP calls, Familiar actions, permission decisions, and summons (valid and invalid), the enemy state equals that produced by the enemy events alone; invalid calls change nothing.

**Validates: Requirements 14.9, 14.11, 14.14**

### Property 7: Crypt layouts are deterministic and well-formed

*For any* generated file tree: identical output on repeat; Room count ≤ `maxRooms`; depth ≤ `maxDepth`; no Room overlaps; every Room reachable from the Lobby; every Pillar and Gravestone inside its Room.

**Validates: Requirements 4.1, 4.3, 4.4, 4.5, 4.9, 4.12**

### Property 8: Clients converge to the server's view

*For any* sequence of world changes, Transitions, dropped deltas, disconnects, and reconnects through a fake transport, once settled each client's entities equal the server's visible set for that client.

**Validates: Requirements 7.1, 7.2, 7.3, 7.5**

### Property 9: Access follows GitHub, exactly

*For any* generated organization (members, teams with privacy, team repos, direct repo grants, Foyer_Settings, knocks, alliances, guests), `canEnter` returns true for an Area if and only if the rule table holds; in particular, no Alliance, knock, or Foyer ever grants Crypt access, and guests never enter a non-demo Area.

**Validates: Requirements 2.3, 2.4, 2.5, 2.6, 2.7, 2.9, 16.7, 22.7**

### Property 10: The forest offers only open, unclaimed, accessible work

*For any* issues (labels, states), Ghosts (claims), open-label settings, and viewer permissions, every item in `openPool` is open, unclaimed, carries an open label (or is a Ghost), and lives in a repository the viewer can read; and every item satisfying those conditions in the Guild's repos is in the pool.

**Validates: Requirements 17.1, 17.6**

---

## Error Handling

| Situation | Behavior |
|---|---|
| Invalid webhook signature | 401, no state change, logged with delivery ID |
| Duplicate delivery | skipped via `ProcessedDelivery`; reducers idempotent anyway |
| Invalid payload (REST, socket, MCP, bridge) | 400 / `error` event with `{ code: "invalid_payload", issues }`; no change |
| Access denied on Transition | `error { code: "no_access" }`; the Player stays where they are; the client explains (for example "Knock to enter") |
| Access lost while inside | transfer home within 10 s with a notice |
| Guest forbidden action | 403 `guest_forbidden` |
| Rate limit | 429 with `Retry-After` |
| Stale Test_Run or lint run | 202; stale files listed in `skippedFiles` |
| Bridge disconnected during a session | the Familiar shows "lost connection" for 30 s, then leaves; pending permission requests are denied |
| Permission request timeout | denied after 2 minutes; the Familiar shows a fizzle |
| Summon while bridge busy or absent | refused with an explanation; nothing queued |
| `kiro-cli` missing or not logged in | the bridge exits with instructions (`kiro-cli login`) |
| Mirror fetch failure | retry with backoff; the Area keeps its last layout |
| GitHub API failure during sync or attribution | retry job; the last known facts stay in force |
| Database unavailable | events queue in memory (≤ 1,000 per Realm), then 503 |
| Server restart | runtimes rebuilt from the database; clients reconnect and receive snapshots |

---

## Testing Strategy

- **Tools:** Vitest workspace; fast-check; Testing Library; Supertest; `socket.io-client`; a Neon `dev` branch or Testcontainers for Prisma integration tests.
- **Unit tests:** reducers' branches; access table rows; layout filters; movement easing and collisions; prediction rebasing; ACP mapping table (fixtures of `session/update` payloads → actions); permission relay timeout; summon prompt building; CLI parsing and exit codes; redaction; webhook HMAC; directory filtering; encounter cooldowns; joint high-five timing; Current_Quest redaction.
- **Property tests:** Properties 1–10 in `shared/src/**/__tests__/*.property.test.ts` and `server/src/**/__tests__/*.property.test.ts`, each tagged `// Feature: repo-realm, Property <N>: <title>`.
- **Example for Property 1:** generate a universe of 3 test files × 3 tests; runs pick a non-empty file subset and per-test `pass/fail/absent`, messages from 3 values, `runAt` in 0–5 (forcing ties); deliver a shuffled multiset with duplicates and a second shuffle; assert uniqueness after every step, equality with the oracle (latest run per file by `(runAt, runId)`), and equality between the two orders.
- **ACP bridge tests:** a fake agent built with the SDK's agent-side connection replays recorded `session/update` and `request_permission` sequences, so Familiar behavior is tested and animated **without spending Kiro credits**.
- **Integration tests per layer:** see `tasks.md`.
- **Manual checks:** two browsers on different networks (voice via TURN); a real Kiro session through the bridge, recorded once for the video.

---

## Deployment and Operations

| Piece | Host | Notes |
|---|---|---|
| Client | Vercel | `VITE_SERVER_URL`; assets served from the CDN |
| Server | Render web service, single instance | WebSockets; in-memory runtimes; `MIRROR_DIR` on local disk (re-cloned on boot) |
| Database | Neon PostgreSQL | pooled `DATABASE_URL` + `DIRECT_URL` |
| TURN | managed TURN provider | `TURN_*` |
| GitHub App | github.com/settings/apps | webhook URL `/webhooks/github` |

Environment: `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, `CLIENT_ORIGIN`, `GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_WEBHOOK_SECRET`, `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`, `MIRROR_DIR`, `LOG_LEVEL`.

Keep the app available through **29 January 2027** (judging): check the host's free-tier sleep and hour limits; use an uptime ping on `/healthz` or the cheapest always-on instance. The Demo_Realm warms on boot.

CI: `.github/workflows/ci.yml` (typecheck, lint, all tests including properties, build) and `reporealm-template.yml` for users' repos (`npx reporealm-cli test --ci` with `RR_TOKEN`; PR number and head SHA from `GITHUB_EVENT_PATH`).

---

## Configuration Defaults (`shared/src/config.ts`)

| Key | Default | Requirement |
|---|---|---|
| `maxDepth` / `maxRooms` / `stalenessDays` | 6 / 200 / 90 | 4 |
| `tickHz` / `broadcastHz` / `batchFlushMs` | 60 / 20 / 500 | 6 |
| `graceMs` | 30,000 | 7.4 |
| `speed` / `accelMs` / `buffMultiplier` | 4.5 tiles/s / 80 ms / 1.25 | 6.6, 13.5 |
| `chatHistory` / `chatMaxLen` | 50 / 500 | 5 |
| `claimTimeoutMs` | 30 min | 9.12 |
| `playerMaxHp` / `spikeDamage` / `spikeTickMs` | 100 / 5 / 500 | 12 |
| `XP_GHOST` / `XP_PER_DAMAGE` / `XP_GREMLIN` / `XP_CHEST` | 25 / 15 / 40 / 5 | 13 |
| `lootBuffMs` | 120,000 | 13.5 |
| `encounterRange` / `encounterCooldownMs` | 3 tiles / 10 min | 15.1 |
| `flareMs` / `knockTimeoutMs` / `highFiveWindowMs` | 60,000 / 120,000 / 3,000 | 15.7, 16.4, 15.9 |
| `forestMaxCreatures` / `forestEpochMs` / `openLabels` | 12 / 10 min / help wanted, good first issue | 17 |
| `familiarIdleMs` / `permissionTimeoutMs` | 10 min / 2 min | 14.6, 14.12 |
| `voiceRadius` / `voiceMaxPeers` / gains | 10 tiles / 6 / 0.05–1.0 | 18 |
| `maxActiveLights` | 8 | 23.5 |
| `guestTokenMs` / `demoResetMs` | 2 h / 30 min | 22 |
