# RepoRealm

**Remote work that feels like a shared world, built from your own code.**

A GitHub organization becomes a Realm, each team a Guild with its own Guild Hall, and each repository a Crypt with one Room per folder. Failing tests haunt Rooms as Ghosts, issues are Gremlins, a failing pull request summons the Merge Lich that seals the main-branch Vault, and lint errors are spike traps. Teams meet in the Haunted Tavern, pick up small bugs in the Haunted Forest, and work alongside Kiro agents that appear as Familiars and ask for permission inside the world.

Built for **Kiroween 2026** (category: Frankenstein).

## Status

This is the client prototype. It runs entirely in the browser on the demo Realm **Hollowmere Inc.**, with scripted activity standing in for the server. The server, CLI, ACP Familiar bridge, and MCP server are specified in `.kiro/specs/repo-realm/` (requirements, design, and a dated task plan) and not built yet.

## Run it

Requires Node 20+ and pnpm (`corepack enable pnpm`).

```bash
pnpm install
pnpm dev
```

Open http://localhost:5173 and choose **Enter as Guest** (or go straight to http://localhost:5173/?guest=1).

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
packages/shared/        types, deterministic layout generators (Tavern, Hall, Crypt, Forest), movement and pathfinding
packages/client/        React UI, PixiJS renderer, Sprite Forge, demo Realm
.kiro/                  spec and steering used to build this with Kiro
```

## License

MIT. See `LICENSE` and `assets/LICENSES.md`. Kiro and the Kiro ghost mark belong to their owner and aren't covered by the MIT license.
