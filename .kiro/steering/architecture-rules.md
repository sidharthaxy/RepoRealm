---
inclusion: always
---

# Architecture rules (non-negotiable)

1. **The Game_Loop does no I/O.** `runtime/gameLoop.ts` never imports Prisma, fetch, fs, or sockets. It drains the Realm's command inbox and advances the shared `RealmSim` in fixed steps; the Broadcaster sends deltas, and anything that needs I/O leaves the simulation as a `HostEvent` for the RealmHost's Event_Queue.
2. **Domain reducers are pure and state-setting.** They live in `packages/shared/src/domain`, take `(state, event)` and return `{ state, changes }`, never read the clock or randomness (pass `now` in), and never increment counters (XP goes through the ledger with unique event keys).
3. **One serial event queue per Realm.** Every state-changing input (test run, lint run, webhook, chat, claim, social action, Familiar or MCP call) is enqueued and handled one at a time.
4. **Persist, then command.** A handler writes its changes in one Prisma transaction, then pushes `WorldCommand`s to the Realm's command inbox (`runtime.command`).
5. **Access comes only from `shared/src/access.ts`.** Every Transition, entry, search result, card, and Bounty_Board goes through it. Alliances, knocks, Foyers, Projects, roles, and invites never grant Crypt access; a Project can only narrow it. Guests only ever see the Demo_Realm.
6. **GitHub is read-only.** The App requests read permissions only; the server never writes to GitHub.
7. **Validate everything.** All REST bodies, socket payloads, MCP inputs, and bridge messages are parsed with the Zod schemas in `shared/src/schemas.ts`; invalid input changes nothing.
8. **Familiars and MCP never touch enemies.** `familiar` and MCP handler modules must not import the ghost, gremlin, lich, or spike reducers. Damage only happens when a real Test_Run shows tests passing.
9. **The Familiar_Bridge sends summaries only:** action kind, file path, a title of 80 characters or fewer, and status. Never file contents or command output.
10. **No surveillance data.** Never store or display location history, time online, or activity counts. XP only from finished work.
11. **Rendering is separate from simulation.** The client world (PixiJS, `client/src/world`) only draws world state; movement uses `shared/src/physics` for prediction. React draws every UI panel; the PixiJS canvas draws only the world.
12. **Generators are deterministic.** Layout and forest functions take every input explicitly (including time) and return the same output for the same input.
13. **Kiro hooks: shell commands for checks, agent prompts for guidance only.** Shell-command hooks report test and lint results. Agent-prompt hooks (v2) may only remind or ask Kiro to do something; they never change game state on their own. Never run `kiro-cli` from automated tests; use the fake ACP agent.
14. **Assets must be licensed for public redistribution** and listed in `assets/LICENSES.md`. Nothing taken from commercial games. Prefer drawing art in code with the Sprite Forge; the Kiro ghost Familiar is a code-drawn homage to the Kiro mark, which stays a trademark of its owner.
