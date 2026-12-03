# RepoRealm: working rules for Claude Code

RepoRealm turns a GitHub org into a shared pixel-art world (Kiroween 2026, category Frankenstein).
The product, the world, and the architecture are described in `.kiro/steering/` (read all three
files there before changing code). This file adds the rules for the v2 work.

## Where the work is tracked

- **Plan (phases, tasks, checkboxes):** `.kiro/specs/realm-v2/tasks.md`
- **What to build:** `.kiro/specs/realm-v2/requirements.md` and `design.md`
- **Status board, decisions, session log:** `progress/PROGRESS.md`

At the start of every session: read `progress/PROGRESS.md`, then the next unticked task in `tasks.md`.
At the end of every task: tick it in `tasks.md`, update the status board, "Now", the queues, and the
session log in `progress/PROGRESS.md`, then commit.

## How to work through the plan

- Tasks are tagged. Build `[Claude]` tasks and, by the owner's decision of 3 Dec, the `[Kiro]` tasks too
  (say in `docs/kiro.md` that Claude Code wrote them; never claim Kiro did). `[You]` tasks belong to the
  owner; never do them (no accounts, keys, pushes, or recordings). The owner's teammate brings the keys
  and tests everything on their laptop; they build nothing.
- Work in order, one task at a time, one commit per task.
- **Stop at the end of each phase.** Report what was built, what is in the Kiro and owner queues,
  test results, anything cut, and wait for the owner to say "continue".
- If a task is bigger than expected, split it into sub-tasks in `tasks.md` before building.
- If something in the spec is wrong or impossible, write the problem under "Blocked by" in
  `progress/PROGRESS.md` and ask, instead of guessing.
- Every `[Claude]` task adds unit tests for its own code. Property tests 17–22 too.
- Respect the cut line and the 4 Dec, 2 PM IST start of Phase 5 in `tasks.md`.

## No keys until Phase 5

- There are no API keys, accounts, Neon database, or GitHub App until Phase 5. Never ask for them
  before then, and never put real values in any file.
- Build and check UI and simulation work in the offline Demo Realm (`pnpm dev`, `?guest=1`) and
  server work against the fixture GitHub organization (`GITHUB_FIXTURE=1`).
- Write Prisma migrations without a database (`prisma migrate diff` between schema files; see
  `design.md`, "Building without accounts or keys"), then `prisma generate`.
- Database integration tests are written now; they skip themselves without `TEST_DATABASE_URL`
  and run in Phase 5.

## Hard rules

1. **Branch.** All v2 work happens on `feat/realm-map`. Never commit to `main`, never switch the
   work to another branch, never rebase or rewrite history.
2. **Commit, never push.** Commit after each finished task. Do not run `git push` (or `gh pr`,
   `gh repo`, or anything that publishes). The owner pushes by hand when ready.
3. **Nothing is installed on the laptop.** The only installs allowed are project-local
   dependencies inside this repository (`pnpm install` / `pnpm add` into `node_modules`).
   Not allowed: `brew`, `npm i -g`, `pnpm add -g`, `corepack enable`, `pip install`, `cargo install`,
   `curl … | sh` installers, Docker images, `playwright install` (it downloads browsers outside
   the repo), Postgres, or editing shell profiles. If a task seems to need a tool that is not
   already on the machine, stop and ask the owner.
4. **No new runtime services.** Use what the project already has (GitHub App, Neon, Render,
   Vercel). Free tiers only.
5. **Secrets.** Never commit `.env` files or keys. `packages/server/.env` is git-ignored.
6. **Architecture rules in `.kiro/steering/architecture-rules.md` are non-negotiable**, especially:
   access only through `shared/src/access.ts`; every enemy comes from real repository state;
   Familiars and MCP never change enemies; GitHub stays read-only; no surveillance data.
7. **Art.** Every sprite is drawn in code with the Sprite Forge (`packages/client/src/forge`).
   No copyrighted characters, film or game characters, logos, or traced art. Public-domain
   folklore (e.g. the Headless Horseman from Irving's 1820 story) is fine in an original design.
8. **Keep it calm.** New visuals must respect the caps in `design.md` and the Spookiness setting.
   No new keyboard shortcuts beyond Tab (map) unless `design.md` says so.

## Running things without installing anything

| Need | Command | Notes |
|---|---|---|
| Dependencies | `pnpm install` | Project-local only |
| Client with the offline Demo Realm | `pnpm dev` → http://localhost:5173/?guest=1 | No server or database needed; most v2 UI work can be done here |
| Unit and property tests | `pnpm test` | Database tests skip themselves when `TEST_DATABASE_URL` is unset |
| Database tests | set `TEST_DATABASE_URL` to a Neon **test** branch | No local Postgres (rule 3) |
| Full stack | `pnpm dev:server` + `pnpm dev` | `DATABASE_URL` in `packages/server/.env` points to a Neon **dev** branch |
| Checks before each commit | `pnpm typecheck && pnpm lint && pnpm test` | |
| Browser smoke test | skipped locally | Needs downloaded browsers (rule 3); CI runs it after the owner pushes |

## Commit messages

`<Phase>.<task>: <what changed>` — for example `P1.3: Realm Map travel and locked places`.
