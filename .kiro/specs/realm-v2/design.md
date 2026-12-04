# Design Document: RepoRealm v2

## Overview

v2 adds three things on top of the built system (see `.kiro/specs/repo-realm/design.md`):

1. **One way to travel, one way to meet.** A Realm_Map (Tab) replaces the Waystone list as the
   travel surface; one Join_Card replaces five different prompts; a Meet button gathers people.
2. **A more haunted world that stays calm.** New creatures come from real GitHub state, guides and
   keepers give old features a face, and a Spookiness setting caps the effects.
3. **Deeper Kiro.** A RepoRealm Power, three custom agents, agent-prompt hooks, scoped steering,
   a `post_notice` MCP tool, and a Kiro Crew morning job.

Nothing here adds a runtime service, writes to GitHub, or stores per-person activity.

## Where things live today (starting points)

| Concern | Files |
|---|---|
| Travel action and access | `shared/src/sim/realm.ts` (`travel`, `placeNear`, `placeFor`), `shared/src/access.ts` (`canEnter`, `canSeeGuild`) |
| Invites, flares, knocks | `shared/src/sim/realm.ts` (`invite`, `answerInvite`, `flare`, `goToFlare`, `realKnock`) |
| Action and request schemas | `shared/src/schemas.ts`, `shared/src/protocol.ts` |
| Waystone list | `client/src/ui/Panels.tsx` (`DirectoryPanel`), request kind `directory` |
| Keyboard shortcuts | `client/src/ui/WorldView.tsx` (M is handled in `client/src/audio/index.ts`) |
| HUD and back arrow | `client/src/ui/Hud.tsx` |
| Panel state | `client/src/store/ui.ts` (`Panel` union) |
| Zones (doors, portals, waystones) | `shared/src/layout/{hall,tavern,crypt,forest,warroom}.ts` |
| Sprites | `client/src/forge/{monsters,characters,props/*}.ts` |
| Lights, fog, daylight | `client/src/world/{lights,renderer}.ts` |
| Webhooks | `server/src/github/webhooks.ts`, routing to the Event_Queue in `server/src/realms/` |
| GitHub App manifest | `server/scripts/setup-github-app.ts` |
| MCP tools | `mcp-server/src/server.ts`, `server/src/mcp/routes.ts` |
| Demo data | `shared/src/demo/data.ts` |

## Components

### Realm_Map (Req 37, 38)

- **Data.** A new request `{ kind: "map" }` answered by the shared `RealmSim`, so `LocalSource`
  answers it offline too. It returns `MapView`:
  `places: { ref: AreaRef; label; group: "tavern" | "hall" | "crypt" | "forest" | "warroom" | "guild";
  order; counts: { ghosts, gremlins, liches, spikes, forest, horsemen, mummies, banshee, here };
  enter: { ok: true } | { ok: false; reason } }[]`, `current: AreaRef`, `people` (as the Directory
  returns them today, already filtered by location sharing), and `rooms` when the Player is in a Crypt.
- **Access.** `enter` is computed with `canEnter`; hidden Guilds are filtered with `canSeeGuild`.
  The client never decides access.
- **Layout.** Positions come from a pure function `mapLayout(view)` in `shared/src/layout/map.ts`:
  Crypts sorted by their Portal order in `hall.ts`, left-wall doors in their wall order. Deterministic.
- **UI.** `client/src/ui/RealmMap.tsx`, a React panel (`Panel` kind `map`, with `tab: "realm" | "people" | "bestiary"`).
  Drawn with HTML and CSS in the world's pixel style, not on the PixiJS canvas (architecture rule 11).
  Tab toggles it in `WorldView.tsx`; Waystone zones open it in `game/interact.ts`.
- **Room_Map.** Rooms from the current Area layout (`rooms`, `zones`), health from Room state.
  Clicking a Room computes a target tile and reuses the click-to-walk path (`findPath`).
- **Directory.** `DirectoryPanel` becomes the People tab; its actions stay as they are.

### Clear navigation (Req 39)

- HUD buttons get `title` and `aria-label`, a visible name on hover and focus, and two groups.
- The back arrow becomes a "Map" button. "Leave to title screen" moves into Settings.
- Signposts: zones of kind `door`, `portal`, `exit` get a `sign` prop with their label, drawn by
  the existing sign sprite. Layout tests (Properties 7 and 12) must still pass.
- Guests: hide the voice button and the Google connection rows when `entry.kind === "guest"`.

### Join, Meet, and the Join_Card (Req 40, 41, 42)

- **Schemas.** New actions: `{ type: "join:ask", id }`, `{ type: "meet", spot: SpotRef, people: id[] (1..8) }`,
  `{ type: "card:answer", cardId, accept }`. `SpotRef` is `{ kind: "table", zoneId } | { kind: "room", repo, room } | { kind: "warroom", id }`.
- **Server.** One `cards` map replaces `invites` and `flares` (knocks keep their admission rules).
  Each card: `{ id, kind: "invite" | "flare" | "knock" | "join" | "meet", fromId, toId, spot?, until }`.
  Accepting runs the kind's existing rule, then `canEnter`, then `placeNear` or `sit`.
- **Notification.** One kind, `card`, replacing `invite` and `flare` notifications. The client keeps
  a queue and shows `JoinCard.tsx`, one at a time. Y and N answer it when no permission prompt is open.
- **Limits.** One open join request per Player; at most 8 people per Meet; existing TTLs; Sealed_Chamber blocks.

### Creatures (Req 43)

- **Facts, not creatures, are stored.** A pure reducer `shared/src/domain/creatures.ts` keeps per-repo
  facts: open pull requests (`number, draft, author, readyAt, reviewed`), and the default branch's
  latest check-suite conclusion. Inputs: `pull_request`, `pull_request_review`, `check_suite` webhooks
  (and the Demo_Director). It never reads the clock.
- **Creatures are derived.** `creaturesAt(facts, now, config)` returns Horsemen (non-draft, not reviewed,
  `now - readyAt >= reviewPeriodMs`), Mummies (author is `dependabot[bot]` or `renovate[bot]`), and a
  Banshee (latest default-branch conclusion is a failure). Pure and deterministic, so it is easy to test.
- **Persistence.** A JSON column `Repo.creatureFacts` (one Prisma migration), written in the same
  transaction as the webhook's other changes (architecture rule 4).
- **Drawing caps.** The client draws at most one Horseman per Guild_Hall (riding a loop past the
  Portals) and at most 3 creatures per Room; counts on the map are uncapped.
- **Boundary.** `familiar` and MCP modules must not import `domain/creatures.ts`;
  `server/test/familiarImports.test.ts` gets the new module.
- **Manifest.** Add `pull_request_review` to `default_events` in `setup-github-app.ts`.

### Guides, keepers, ambience (Req 44, 45)

- **Will_o_Wisp.** Client-only: when the Player has a claim or a card destination in the Area, run
  `findPath` once a second and draw a wisp three tiles ahead. Drawn in `forge/fx.ts`.
- **Witch and Scarecrow.** New props with zones: the Witch next to `tavern-notice` (opens the
  Town_Crier), the Scarecrow next to each Forest Bounty_Board (opens it).
- **Portal glow.** The Portal light colour follows Crypt health (from the Hall's Crypt summaries).
- **Ambience.** Moonlight shafts at windows (`world/lights.ts`), floor fog and bats (`forge/fx.ts`),
  candle flicker; all scaled by Spookiness.
- **Spookiness.** `client/src/store/prefs` (device-local), `low | normal | max`; `low` turns off fog,
  particles, and screen shake; defaults to `low` with `prefers-reduced-motion`.
- **Bestiary.** A static list in `client/src/ui/bestiary.ts`: sprite, name, one line.
- **Art rules.** Sprite Forge only. The Headless Horseman is an original design of the 1820 folk
  figure. No film or game characters.

### Town Crier (Req 46)

- **Digest.** A pure function `digest(events24h)` in `shared/src/domain/crier.ts` over Guild-level
  counts (Ghost rise and banish, Gremlin open and close, Lich summon and defeat), plus current creatures.
  The Server records them as `CrierEvent` rows (repository, kind, time) in the same transaction as the
  change, and forgets them after two days. Output has no Player ids or names.
- **MCP.** `post_notice { guild, text }`: Zod-validated, at most 500 characters, rate-limited per
  token, posts to that Guild's notice board only, requires Guild membership by `access.ts`.
- **Crew.** `docs/crew/town-crier.md` holds the Crew scheduled-job prompt and set-up steps. The job calls
  `get_dungeon_state` per repo and `post_notice` once per Guild. Without it, the Witch shows the
  Server's own digest.

### Keeper (Req 50)

- **Default.** On sync and on default-branch pushes that touch a CODEOWNERS file, read CODEOWNERS
  through the existing `GitHubApi` interface (`server/src/github/api.ts`, implemented by the App client and the fixture; read-only) and pick the first `*` owner who is a Realm
  member; fall back to a team maintainer. Pure function `defaultKeeper(codeowners, members, teams)`
  in `shared/src/domain/keeper.ts`.
- **Storage.** `Repo.keeperId` (nullable) and `Repo.keeperSetBy` (`"codeowners" | "team" | "manual"`),
  one Prisma migration. A manual choice survives re-syncs until cleared.
- **Change.** Action `{ type: "keeper:set", repo, playerId | null }`, allowed for a Guildmaster of a
  Guild that can read the repo or a Realm admin; the new Keeper must pass `canEnter` for the Crypt.
- **Display.** Portal signpost, Lobby plaque, Realm_Map place card, "Ask the Keeper".
- **Locked Portals.** For a Player who cannot read the repo, the Hall shows a locked Portal labelled
  "Private repository" (no name, no counts) and the Keeper only.
- **Fixtures.** `server/src/github/fixture.ts` and `shared/src/demo/data.ts` get CODEOWNERS and Keepers.

### Kiro (Req 47, 48, 49)

- **Power.** `powers/reporealm/plugin.json`, `mcp.json`, `skills/{hunt-ghosts,fight-the-lich}/SKILL.md`,
  `dev.kiro/INSTRUCTIONS.md`, and `dev.kiro/steering/world-rules.md` (Kiro's current Power format).
- **Agents.** `.kiro/agents/{ghost-hunter,lich-raider,realm-oracle}.md` (Markdown agents), each with
  its tools and write paths, prompts adapted from `cli/src/acp/prompts.ts`. A summon switches the session to
  the matching agent only when `session/new` advertises it as a mode (`session/set_mode`; Kiro docs, 3 Dec:
  V3 offers agents as modes, V2 only has the launch flag `kiro-cli acp --agent <name>`). Not yet seen live.
- **Hooks.** `.kiro/hooks/` v1 JSON files:
  `guard-domain.json` (PreToolUse, command `node scripts/kiro-guard-domain.mjs`, which reads the path from stdin),
  `pbt-after-task.json` (PostTaskExecution, command), `familiar-done.json` (Stop, command `pnpm -s rr note "…"`).
  The CLI command `rr note <text>` posts through the existing `report_progress` route; the hook runs
  `pnpm -s rr note "Done" --status done --quiet`, which never fails the agent when nobody is logged in.
- **Steering.** `.kiro/steering/forge-art.md` (`inclusion: fileMatch`, `packages/client/src/forge/**`),
  `.kiro/steering/server-security.md` (`inclusion: fileMatch`, `packages/server/**`),
  `.kiro/steering/demo-script.md` (`inclusion: manual`).

## Correctness Properties (continuing from 16)

### Property 17: The map never offers what access denies
For any access facts and any world: every place with `enter.ok` satisfies `canEnter`, every place
without it fails `canEnter`, and no Guild failing `canSeeGuild` appears. People who hide their
location appear without a place.
**Validates: Requirements 37.6, 37.7, 40.1**

### Property 18: Join and Meet never move anyone where they can't go
For any sequence of `join:ask`, `meet`, `card:answer`, travel, and membership changes: a Player is
only ever placed in an Area they can enter at that moment; declined or expired cards move nobody;
a Player in a Sealed_Chamber never receives a card.
**Validates: Requirements 40.3, 40.4, 41.3, 41.5, 42.4**

### Property 19: Creatures follow GitHub facts exactly
For any order of pull-request, review, and check-suite events and any `now`: `creaturesAt` is the
same for every delivery order with the same latest facts; a Horseman exists exactly for non-draft,
unreviewed pull requests older than the review period; Mummies exactly for open bot dependency pull
requests; a Banshee exactly when the latest default-branch suite failed; drawn creatures per Room
never exceed the cap.
**Validates: Requirements 43.1, 43.2, 43.3, 43.6**

### Property 20: The Town Crier carries no personal data
For any event history: the digest contains no Player id or name and its counts equal the
Guild-level counts in the 24-hour window.
**Validates: Requirements 46.1, 46.2**

### Property 21: Keepers and admin settings never change access
For any Keeper assignments, Guildmaster settings, and access facts: `canEnter` gives the same answer
as without them; a Keeper is always someone who can read the repository; a Player who cannot read a
repository receives no name, counts, or files of it, only "Private repository" and its Keeper.
**Validates: Requirements 50.2, 50.5**

### Property 22: Two keys
For any GitHub permissions, Projects, roles, and Guild memberships: the repositories a Player can
read in RepoRealm are a subset of those GitHub lets them read; adding any role, invite, or Guild
never adds one; and only people allowed by the role rules can make each change.
**Validates: Requirements 51.3, 51.4, 52.3, 53.1, 53.2**

### Property 23: Company mode
For any Projects, roles, and Guild memberships in a company-mode Realm: a Player reads exactly the
repositories of the Projects they manage or have a team in (every placed one as an admin), never one
in no Project; and only an admin or the Project's manager places a repository.
**Validates: Requirements 60.2, 60.3**

## Company mode (Req 60)

- `Realm.accessMode` ("company" for new Realms from `ACCESS_MODE`, "github" for v1 Realms and the v1 tests).
- Sync: repositories as before; members are only the owners (admins); no GitHub-team Guilds.
- `readPermission` answers "read" without asking GitHub; `playerAccess` narrows with `readableInCompany`
  instead of `readableIn`; `inProjectOf` refuses a repository in no Project.
- `applyCompany` places repositories with `canPlaceRepo` when `CompanyState.mode` is "company", and the
  company view offers managers every repository.

## Company, projects, and teams (Req 51–53)

- **Two keys.** `readableIn(githubReadable, projectOfRepo, projectsOf, admin)` in `shared/src/access.ts`
  narrows the repositories GitHub allows. The result is the `readableRepos` every other rule already
  uses, so `canEnter` itself does not change. Role rules (`canManageProject`, `canManageGuild`,
  `canSetRole`) live beside it.
- **Storage.** `Project`, `ProjectManager`, `Invite`, `RoleChange`; `Guild.source` and `OrgMember.source`
  (`github` | `realm`), `OrgMember.adminSource`, `OrgMember.removedAt`; `Guild.projectId`, `Guild.archivedAt`, `Repo.projectId`.
- **Sync** reads and writes only `source: github` rows, and skips members with `removedAt`.
- **Reducer.** `shared/src/domain/company.ts`: `applyCompany` decides every change, `openInvite` an opened link,
  `companyView` what one Player sees. The Server loads the state, applies, and stores the difference
  (`realms/companyWrites.ts`, pure) in one transaction on the Realm's Event_Queue.
- **Transport.** Socket action `company` and request `company`, like the Keeper's. Only opening an invite is REST
  (`POST /api/invites/accept`), because that person isn't a member yet.
- **Client.** A lazy-loaded Company tab of the Realm Map.
- **Demo.** Each Guest gets their own copy of Hollowmere's company as an admin; changes touch nothing else.
- **Forest.** Creatures and board items are filtered per viewer before anything else in this section.

## Building without accounts or keys

Until Phase 5 there are no API keys, no Neon, and no GitHub App:

- UI and simulation work runs in the offline Demo Realm (`LocalSource`), which uses the same
  `RealmSim` and handlers as the Server.
- Server code uses the fixture GitHub organization (`GITHUB_FIXTURE=1`).
- Prisma migrations are written without a database: change `schema.prisma`, then generate the SQL
  with `prisma migrate diff` between the old and new schema (check the flags with
  `pnpm --filter @reporealm/server exec prisma migrate diff --help`), save it as a new folder in
  `prisma/migrations/`, and run `prisma generate`. The migration is applied in Phase 5.
- Database integration tests are written now and skip themselves without `TEST_DATABASE_URL`;
  they run in Phase 5.

## Configuration defaults (add to `shared/src/config.ts`)

| Name | Default |
|---|---|
| `reviewPeriodMs` | 72 h |
| `meetMaxPeople` | 8 |
| `creaturesPerRoomMax` | 3 |
| `horsemenPerHallMax` | 1 |
| `crierWindowMs` | 24 h |
| `noticeMaxLen` | 500 |
| `wispLeadTiles` | 3 |

## Testing strategy

- Property tests 17–22 with fast-check, next to the existing ones in `packages/shared/test/`.
- Unit tests: `mapLayout` order, Join_Card queue, Spookiness defaults, `post_notice` validation.
- Integration tests (need `TEST_DATABASE_URL`, a Neon test branch): creature webhooks through the
  Event_Queue, `post_notice` route, Meet through the real handlers.
- Sprite Forge snapshot hashes for every new sprite (`client/test/forge.snapshot.test.ts`).
- The Playwright smoke test is extended but only runs in CI (no browser downloads on the laptop).
