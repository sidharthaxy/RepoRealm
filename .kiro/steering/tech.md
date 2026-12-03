---
inclusion: always
---

# Tech stack and structure

## Stack

| Area | Choice |
|---|---|
| Language | TypeScript everywhere, `strict: true`, ES modules |
| Monorepo | pnpm workspaces: `packages/shared`, `server`, `client`, `cli`, `mcp-server` |
| Server | Node 20+, Express 5, Socket.io, Prisma 7 (`prisma-client` generator, `@prisma/adapter-pg`) + PostgreSQL (Neon), pino, Zod, Octokit (GitHub App), simple-git |
| Client UI | React, Vite, Tailwind (tokens from `/design`), Zustand |
| Client world | PixiJS v8 (WebGL), 2:1 isometric diorama rendered at native pixel resolution and scaled by whole numbers with `nearest` filtering; every tile, sprite and UI frame is generated in code by the Sprite Forge (`client/src/forge`). See `design/art-direction.md` |
| Physics | Tile-grid movement in `shared/src/physics` (circle against solid tiles, eased velocity, A* paths), identical on server and client; no physics engine |
| Audio | howler for the streamed music loops and stingers (`client/src/audio`); sound effects synthesized with Web Audio, no files |
| Voice | WebRTC (browser APIs), Web Audio `GainNode` per peer; STUN + TURN from `GET /api/voice/ice` |
| Diff / terminal panels | Own unified-diff parser and renderer (`client/src/ui/diffParse.ts`, `Diff.tsx`); `@xterm/xterm` read-only, in a lazy chunk |
| Calendar | Google Identity Services token client + Google Calendar REST, in the browser only (`client/src/calendar`); the token stays in memory |
| CLI | commander; `@agentclientprotocol/sdk` for the Familiar_Bridge (spawns `kiro-cli acp`) |
| MCP | `@modelcontextprotocol/sdk` (stdio) |
| Tests | Vitest, fast-check, Playwright, socket.io-client; database tests need `TEST_DATABASE_URL` |
| Lint | oxlint (typescript-eslint doesn't support TypeScript 7 yet); `rr lint` reads ESLint or oxlint JSON |
| Hosting | Vercel (client), Render single instance (server), Neon (database) |

Pin exact versions when adding dependencies. Check a library's current API in its docs before using it (PixiJS v8 and the ACP SDK change often).

## Layout

```
.kiro/specs/repo-realm/{requirements,design,tasks}.md
.kiro/steering/*.md
.kiro/hooks/*.json            # shell-command hooks only
.kiro/settings/mcp.json
design/                       # tokens.css (Tailwind tokens) and art-direction.md
assets/audio/music/ + assets/LICENSES.md  # the music files; all art is drawn in code
packages/shared/src/          types, entities, schemas, protocol, config, access, calendar, diff; domain/, layout/, physics/, sim/ (RealmSim), demo/
packages/server/src/          auth/, github/, http/, mcp/, realms/ (Realms, RealmHost), runtime/ (RealmRuntime, EventQueue, gameLoop), realtime.ts; prisma/schema.prisma
packages/client/src/          forge/ (Sprite Forge), world/ (PixiJS renderer), game/, ui/, store/, net/, audio/, calendar/, voice/
packages/cli/src/             commands.ts, acp/ (Familiar_Bridge), headless.ts, stream.ts, lint.ts, vitest.ts, redact.ts
packages/mcp-server/src/      index.ts, server.ts
```

## Commands

- `pnpm dev`: client in watch mode; `pnpm dev:server`: server in watch mode (reads `packages/server/.env`)
- `sh scripts/dev-db.sh start`: a private Postgres on port 5433 (`reporealm`, `reporealm_test`)
- `pnpm test`: all Vitest projects (set `TEST_DATABASE_URL=postgresql://reporealm@localhost:5433/reporealm_test` for the database tests); `pnpm e2e`: Playwright smoke test
- `pnpm typecheck`, `pnpm lint`, `pnpm build`
- `pnpm rr <command>`: run the CLI from the workspace (`login`, `logout`, `test`, `lint`, `note "<text>"`, `stream -- <command…>`, `familiar [--agent <cmd>]` (a summon switches to the `ghost-hunter` or `lich-raider` session mode when Kiro offers it), `familiar --headless --target lich|ghost|gremlin [--pr <n>] [--allow <regex>]…`)
- `node packages/mcp-server/bin/reporealm-mcp.mjs`: the MCP server (stdio), registered in `.kiro/settings/mcp.json`
- Fake ACP agent for tests and rehearsal: `pnpm rr familiar --agent "node node_modules/tsx/dist/cli.mjs packages/cli/src/acp/fake-agent.ts"` (never run `kiro-cli` from tests)
- `pnpm --filter @reporealm/server db:migrate` (dev), `db:deploy` (production), `db:generate`
- `pnpm --filter @reporealm/server setup:github-app [--org <org>]`: create the dev GitHub App from a manifest and write its keys to `.env`; `pnpm --filter @reporealm/server webhooks`: forward webhooks from smee.io
- `GITHUB_FIXTURE=1` in `.env` runs a pretend organization ("crypt-keepers") instead of GitHub

## Kiro hook format

Hooks are JSON files in `.kiro/hooks/` using the Shell Command action only (never Agent Prompt actions, which spend credits), for example:

```json
{ "version": "v1", "hooks": [ { "name": "rr-test-on-save", "trigger": "PostFileSave", "matcher": "packages/.*/src/.*\\.(ts|tsx)$", "action": { "type": "command", "command": "pnpm -s rr test --changed \"{{filePath}}\" --quiet" } } ] }
```

Check the current hook schema in Kiro's docs if the extension rejects a file. File hooks fire only for changes Kiro makes, not for saves you make in the editor.
