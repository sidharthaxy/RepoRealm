---
name: hunt-ghosts
description: Fix a failing test (a Ghost in RepoRealm). Use when someone mentions a failing or flaky test, a Ghost, or a haunted Room.
---

# Hunt a Ghost

1. `get_dungeon_state` lists the Ghosts: failing tests with their Room and message.
2. Pick one. Several in the same Room often share one cause.
3. `dispatch_agent_to_room` so teammates see where you are.
4. Fix the code, then run `pnpm rr test --changed <file>`. Only a real passing run banishes a Ghost.
5. `report_progress` with one short line.

A flaky test: run it several times before changing anything, and say which runs failed. Never skip or delete a test to
make a Ghost go away.
