# RepoRealm

**Remote work that feels like a shared world, built from your own code.**

A GitHub organization becomes a Realm, each team a Guild with its own Guild Hall, and each repository a Crypt with one Room per folder. Failing tests haunt Rooms as Ghosts, issues are Gremlins, a failing pull request summons the Merge Lich that seals the main-branch Vault, and lint errors are spike traps. Teams meet in the Haunted Tavern, pick up small bugs in the Haunted Forest, and work alongside Kiro agents that appear as Familiars and ask for permission inside the world.

Built for **Kiroween 2026** (category: Frankenstein).

## Status

Built so far: the diorama client, a multiplayer server (guests meet in the demo Realm **Hollowmere Inc.**), GitHub sign-in with Realms synced from organizations and teams, Ghosts from real Test_Runs, Spike Traps from lint, the `rr` CLI with Kiro hooks, Gremlins, the Merge Lich, XP and the social layer, Kiro Familiars over ACP (`rr familiar`), and the RepoRealm MCP server. Still to come: voice, polish, and deployment. The plan is in `.kiro/specs/repo-realm/tasks.md`.

## Run it

Requires Node 20+ and pnpm (`corepack enable pnpm`).

```bash
pnpm install
pnpm dev
```

Open http://localhost:5173 and choose **Enter as Guest** (or go straight to http://localhost:5173/?guest=1). Without the server running, guests get an offline copy of the demo Realm.

### With the server and GitHub (local)

Needs PostgreSQL 16+ binaries (macOS: `brew install postgresql@18`).

```bash
sh scripts/dev-db.sh start                       # private Postgres on port 5433
cp packages/server/.env.example packages/server/.env
pnpm --filter @reporealm/server db:migrate       # create the tables
pnpm dev:server                                  # in its own terminal
pnpm dev                                         # in another
```

With `GITHUB_FIXTURE=1` in `packages/server/.env`, **Sign in with GitHub** signs you in as a member of a pretend organization, so everything works without a GitHub App. To use real GitHub, run `pnpm --filter @reporealm/server setup:github-app` (it creates a read-only App and writes its keys to `.env`), install the App on an organization, and run `pnpm --filter @reporealm/server webhooks` to forward webhooks.

Then connect your terminal and report tests:

```bash
pnpm rr login        # approve the code in the browser
pnpm rr test         # failing tests rise as Ghosts in your repository's Crypt
pnpm rr lint         # lint errors become Spike Traps
```

Inside a repository other than this one, run the CLI with `node <path-to-RepoRealm>/packages/cli/bin/rr.mjs`. Kiro runs `rr test --changed` and `rr lint` on files it saves (`.kiro/hooks/`).

### Kiro Familiars and the MCP server

Install the [Kiro CLI](https://kiro.dev/cli/) and run `kiro-cli login`, then in your repository:

```bash
pnpm rr familiar     # Kiro appears as your Familiar in this repository's Crypt
```

Press **F** in the Crypt (or **Summon Familiar** on a Ghost, Gremlin, or Merge Lich) and Kiro starts working on it. Its reads, edits, and test runs play out in the world. When it needs permission, it raises its hand: press **Y** / **N** in the world or answer in the terminal (no answer in 2 minutes means no). Only a summary (action, file path, a short title, status) leaves your machine. To rehearse without Kiro, use the fake agent: `pnpm rr familiar --agent "node node_modules/tsx/dist/cli.mjs packages/cli/src/acp/fake-agent.ts"`.

The MCP server gives Kiro four tools: `get_dungeon_state`, `dispatch_agent_to_room`, `report_progress`, and `apply_commit_damage`. It is registered for this workspace in `.kiro/settings/mcp.json`; copy that entry to use it from another repository. It uses the token `rr login` saved, or `RR_TOKEN` and `RR_SERVER_URL`. None of the tools can hurt an enemy: only a real test run does.

| Key | Action |
|---|---|
| WASD / arrows, or click | Move |
| E | Interact with what's in front of you |
| T | Waystone Directory (fast travel) |
| B | Bounty Board and Roll the Dice |
| F | Summon your Kiro Familiar (inside a Crypt) |
| Q, 1–4 | Emotes, high-five |
| C | Your Adventurer Card |
| E at a window | Look outside: the time and the sky |
| Enter | Chat |
| + / − or mouse wheel | Zoom |
| Esc | Settings |

The **Demo guide** panel on the right plays the demo moments in order: a broken test raises a Ghost, a fix banishes it, a failing PR summons the Merge Lich, fixes open the Vault, Kiro asks permission to run tests, then the Tavern and Roll the Dice in the Forest.

#### Share a terminal with your Room

```bash
pnpm rr stream -- pnpm build                 # everything after -- is the command, run without a shell
pnpm rr stream --title "nightly build" -- pnpm test --run
pnpm rr stream -- sh -c "pnpm build && pnpm test"   # a whole command line needs a shell
```

The command runs here as usual (colours kept, Ctrl+C goes to it, `rr` exits with its exit code). Its output also goes to everyone in the Room your character stands in, read-only: your character gets a red LIVE tag, and others press **E** next to you (or **Watch** on the prompt) to open the terminal panel. Before anything leaves your machine, secrets (tokens, API keys, private keys, `KEY=`/`TOKEN=`/`SECRET=`/`PASSWORD=` values, credentials in URLs) become `[redacted]`, paths inside the repository become relative, and other absolute paths become `…`. Enter RepoRealm in your browser first (a stream starts only while you're in the world). The Server relays at most 32 KB/s and 5 MB per stream, keeps only the last 64 KB in memory for late viewers, and never stores any of it; one stream per person (a new one replaces the old). If the connection drops, `rr` keeps the output and reconnects for up to 30 s, then stops streaming while the command carries on. In the Demo Realm, Mira runs a scripted `pnpm build` in the Frontend Guild Hall every two minutes.

#### Headless Familiar in CI

```bash
pnpm rr familiar --headless --pr 42 --allow 'pnpm (rr )?(test|vitest)( [^ ]+)*' --allow 'git (status|diff|log)'
```

A headless run has no terminal. It picks one target (`--target lich|ghost|gremlin`, `--pr`, `--test <testId>`, `--issue`; by default the Lich of `--pr`, else the first unclaimed Ghost), runs one agent turn with your Familiar visible in the Crypt, and stops after `--timeout-min` (default 20). A permission request is allowed when its actual shell command (not the agent's title for it) matches an `--allow` pattern as a whole: each pattern is wrapped as `^(?:pattern)$`, and a command containing `;`, `&&`, `||`, `|`, a backtick, `$(`, `>`, `<`, or a newline is never auto-allowed. One leading `cd <dir> &&` is accepted when `<dir>` is inside the repository. Anything else waits for a Player to answer in the world and is denied after 2 minutes. Then `rr` reruns the target's tests and reports them. It exits 0 if they pass, 1 if they still fail, and 2 if it couldn't start. `.github/workflows/familiar.yml` (run it by hand with a PR number) does this on the PR head with the secrets `RR_SERVER_URL`, `RR_TOKEN`, and `KIRO_API_KEY` ([Kiro headless auth](https://kiro.dev/docs/cli/headless/)). It refuses pull requests from forks, runs the CLI from the default branch with the PR checked out separately (its dependencies installed with `--ignore-scripts`), uploads the agent's change as a `familiar.patch` artifact, and never commits or pushes. The agent's tests are the PR's code and run with those secrets, so only dispatch it for PRs you trust.

## Time of day and Halloween

The world follows your own clock. Windows show the sky outside (night with a moon and snow, dawn, day, dusk), and the Haunted Forest brightens by day. Wherever daylight reaches (outdoors, or a room with a window), the hearth, candles, lanterns and jack-o'-lanterns go out while the sun is up and light one by one at dusk; a cold hearth smoulders and smokes. Crypts are underground with no windows, so their torches stay lit at every hour unless a Room is haunted. Click the clock under the counters to switch to **Fast cycle** (a whole day every 4 minutes) or pick an hour.

For Kiroween the world is dressed with jack-o'-lanterns, pumpkin piles and garlands. Hazel the Hedge Witch brews at the Tavern cauldron and reads your Guild's fortune from its real Ghosts and Gremlins. Morwen of the Wood keeps the Forest campfire and will roll the dice for your next quest. At night a witch on a broomstick crosses the Forest sky and bats circle overhead.

## How the art works

There are no image files. The **Sprite Forge** (`packages/client/src/forge`) draws every floor tile, wall, prop, character, monster, icon, and UI frame at start-up from deterministic TypeScript: an isometric box and cylinder rasterizer, material shaders that texture each pixel from world coordinates, layered chibi characters, and an automatic ink-outline pass. PixiJS renders the diorama at native pixel resolution with a multiply lightmap for candles, torches, and hearths, then scales it up by whole numbers so pixels stay crisp.

See `design/art-direction.md` for the visual rules and `design/screens/` for the UI mockups.

## Layout

```
design/                 art direction, tokens, screen mockups
assets/LICENSES.md      asset and font licenses
packages/shared/        types, schemas, access rules, reducers, layout generators, movement, the world simulation
packages/server/        Express + Socket.io server, Prisma schema, GitHub App sync and webhooks
packages/client/        React UI, PixiJS renderer, Sprite Forge
packages/cli/           the rr command (login, test, lint, familiar)
packages/mcp-server/    RepoRealm tools for Kiro over MCP (stdio)
.kiro/                  spec and steering used to build this with Kiro
```

## License

MIT. See `LICENSE` and `assets/LICENSES.md`. Kiro and the Kiro ghost mark belong to their owner and aren't covered by the MIT license.
