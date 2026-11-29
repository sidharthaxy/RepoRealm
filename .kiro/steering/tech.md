---
inclusion: always
---

# Tech stack and structure

## Stack

| Area | Choice |
|---|---|
| Language | TypeScript everywhere, `strict: true`, ES modules |
| Monorepo | pnpm workspaces: `packages/shared`, `server`, `client`, `cli`, `mcp-server` |
| Server | Node 20+, Express, Socket.io, Prisma + PostgreSQL (Neon), pino, Zod, Octokit (GitHub App), simple-git |
| Client UI | React, Vite, Tailwind (tokens from `/design`), Zustand |
| Client world | PixiJS v8 (WebGL), 2:1 isometric diorama rendered at native pixel resolution and scaled by whole numbers with `nearest` filtering; every tile, sprite and UI frame is generated in code by the Sprite Forge (`client/src/forge`). See `design/art-direction.md` |
| Physics | Tile-grid movement in `shared/src/physics` (circle against solid tiles, eased velocity, A* paths), identical on server and client; no physics engine |
| Audio | howler |
| Voice | WebRTC (browser APIs), WebAudio `GainNode`, STUN + managed TURN |
| Diff / terminal panels | react-diff-view, xterm.js (read-only) |
| CLI | commander; `@agentclientprotocol/sdk` for the Familiar_Bridge (spawns `kiro-cli acp`) |
| MCP | `@modelcontextprotocol/sdk` (stdio) |
| Tests | Vitest, fast-check, Testing Library, Supertest, socket.io-client |
| Hosting | Vercel (client), Render single instance (server), Neon (database) |

Pin exact versions when adding dependencies. Check a library's current API in its docs before using it (PixiJS v8 and the ACP SDK change often).

## Layout

```
.kiro/specs/repo-realm/{requirements,design,tasks}.md
.kiro/steering/*.md
.kiro/hooks/*.json            # shell-command hooks only
.kiro/settings/mcp.json
design/                       # UI design: tokens and screens, made in Kiro
assets/ + assets/LICENSES.md  # licensed tiles, sprites, audio
packages/shared/src/          types, schemas, protocol, config, access, domain/, layout/, physics/
packages/server/src/          http/, github/, runtime/, managers/, auth/, demo/; prisma/schema.prisma
packages/client/src/          forge/ (Sprite Forge), world/ (PixiJS renderer), game/, ui/, store/, demo/, net/, audio/
packages/cli/src/             commands/, acp/, redact.ts
packages/mcp-server/src/
```

## Commands

- `pnpm dev`: server + client in watch mode
- `pnpm test`: all Vitest projects (unit, property, integration)
- `pnpm typecheck`, `pnpm lint`, `pnpm build`
- `pnpm rr <command>`: run the CLI from the workspace (`login`, `test`, `lint`, `stream`, `familiar`)
- `pnpm --filter server prisma migrate dev`

## Kiro hook format

Hooks are JSON files in `.kiro/hooks/` using the Shell Command action only (never Agent Prompt actions, which spend credits), for example:

```json
{ "version": "v1", "hooks": [ { "name": "rr-test-on-save", "trigger": "PostFileSave", "matcher": "packages/.*/src/.*\\.(ts|tsx)$", "action": { "type": "command", "command": "pnpm rr test --changed {{filePath}} --quiet" } } ] }
```

Check the current hook schema in Kiro's docs if the extension rejects a file.
