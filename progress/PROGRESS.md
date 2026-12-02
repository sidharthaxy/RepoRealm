# RepoRealm v2: progress

> Update this file at the end of every task: the status board, "Now", and one line in the
> session log. The task list itself is `.kiro/specs/realm-v2/tasks.md`.

**Branch:** `feat/realm-map` (commit only, never push)
**Deadline:** 5 Dec 2026, 3:30 AM IST (4 Dec, 2:00 PM PT). Target submission: 4 Dec, 10 PM IST.

## Status board

| Phase | What | Priority | Status | Target (IST) |
|---|---|---|---|---|
| 0 | Set-up: rules, spec, progress | P0 | ✅ Done | 3 Dec, 3 AM |
| 1 | Realm Map, Room Map, clear navigation, Join_Card, Ask to join, Meet | P0 | ⬜ Not started | 3 Dec, 4 PM |
| 2 | Custom agents, Power, hooks, scoped steering, `rr note` | P0 | ⬜ Not started | 3 Dec, 10 PM |
| 3 | Creatures (Horseman, Mummy, Banshee), wisps, keepers, Spookiness, Bestiary | P1 | ⬜ Not started | 4 Dec, 1 PM |
| 4 | Town Crier, `post_notice`, Kiro Crew job | P1 | ⬜ Not started | 4 Dec, 3 PM |
| 5 | Push, deploy, live checks, write-up, video, submit | P0 | ⬜ Not started | 4 Dec, 10 PM |

Legend: ⬜ not started · 🟨 in progress · ✅ done · ⛔ blocked · ✂️ cut

## Now

- **Next task:** 1.1 `MapView` request and `mapLayout`
- **Working on:** —
- **Blocked by:** —

## Rules (short version; full rules in `CLAUDE.md`)

1. Work only on `feat/realm-map`. Commit after each task. **Never push.**
2. **Install nothing on the laptop.** Only project dependencies into `node_modules`. If a tool is missing, stop and ask.
3. No local Postgres: use the offline Demo Realm, or Neon branches for `DATABASE_URL` / `TEST_DATABASE_URL`.
4. Before each commit: `pnpm typecheck && pnpm lint && pnpm test`.
5. Architecture rules in `.kiro/steering/architecture-rules.md` always apply.

## Decisions

| Date | Decision | Why |
|---|---|---|
| 3 Dec | The map opens with **Tab**; M stays mute | M is already mute |
| 3 Dec | Joining a person **always asks first** | "Fun, not surveillance" |
| 3 Dec | No film or game characters; Headless Horseman as an original design of the 1820 folk figure | Copyright |
| 3 Dec | Creatures come only from GitHub facts (unreviewed PRs, bot dependency PRs, red main) | "Real state only" |
| 3 Dec | Architecture rule 13 now allows agent-prompt hooks for guidance only | Needed for Kiro hooks v2 |
| 3 Dec | Skip TURN (task 41) and real Google OAuth (task 54) | Guests can't use either |
| 3 Dec | Category stays Frankenstein | Matches the story |

## Open questions for the owner

- When to push and deploy (Phase 5.1). Deploys build from GitHub, so nothing can go live before the first push. Recommended: no later than 4 Dec morning.
- Neon branches for `DATABASE_URL` (dev) and `TEST_DATABASE_URL` (test), so database tests run without a local Postgres.
- Bonus prizes to enter: Best Student Project (every team member must be a student), Best Kiro Crew App, Best Demo.

## Session log

| When (IST) | Task | Result | Commit |
|---|---|---|---|
| 3 Dec, 02:50 | 0.1–0.3 | Branch, rules, v2 spec, progress file | (this commit) |
