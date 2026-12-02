---
inclusion: always
---

# Workflow rules (v2 work, from 3 Dec 2026)

These apply to Kiro and to any other coding agent working in this repository.

1. **Branch `feat/realm-map` only.** Commit there after each finished task. Never commit to `main`.
2. **Never push.** No `git push`, no pull requests, nothing that publishes. The owner pushes by hand.
3. **Install nothing on the machine.** Only project-local dependencies (`pnpm install` / `pnpm add`
   into this repository's `node_modules`). No global packages, Homebrew, Docker, Postgres, Python
   packages, `corepack enable`, `playwright install`, or `curl | sh` installers. If a tool is
   missing, stop and ask.
4. **Track progress.** The plan is `.kiro/specs/realm-v2/tasks.md`; the status board and session
   log are `progress/PROGRESS.md`. Update both when a task is done.
5. **Database without installs.** Local work uses the offline Demo Realm (`pnpm dev`) or a Neon
   branch for `DATABASE_URL` / `TEST_DATABASE_URL`. Database tests skip themselves without
   `TEST_DATABASE_URL`.
6. **Checks before every commit:** `pnpm typecheck && pnpm lint && pnpm test`.
