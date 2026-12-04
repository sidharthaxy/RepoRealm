---
name: fight-the-lich
description: Make a failing pull request pass (the Merge Lich in RepoRealm). Use when a pull request has failing tests or is blocked from merging.
---

# Fight the Merge Lich

1. `get_dungeon_state` shows the Lich, its HP (the pull request's failing tests), and which tests they are.
2. Fix one test at a time, running `pnpm rr test --changed <file>` after each.
3. Ask before you commit. Then call `apply_commit_damage` with the commit's SHA: the XP goes to your developer when that
   commit's tests pass.
4. Never merge or push. The Vault opens by itself when the HP reaches 0.
