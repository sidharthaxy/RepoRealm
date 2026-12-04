import { cryptLayout, replayEntities, type ChestEntity, type Entity, type Notify } from "@reporealm/shared";
import type { WorldState } from "../world/model.ts";

/** A past commit of a Crypt, as the host sends it (History_Replay, Requirement 34). */
export type ReplayView = Extract<Notify, { kind: "replay:view" }>;

/**
 * The world state of a History_Replay: the Crypt built with the live generator from the
 * commit's files at the commit's date, the snapshot's enemies placed by the shared
 * `replayEntities`, drawn in the "memory" style. No characters: the Player's own stays where
 * it is in the live Crypt; the camera looks at `focus` (the same Room when the commit has it,
 * else the Lobby). Pure: the same view and inputs give the same state.
 */
export function buildReplayState(view: ReplayView, opts: { time: number; hour: number; focusRoom?: string }): WorldState {
  const { layout, chest } = cryptLayout({ repo: view.repo, files: view.files, at: view.date });
  const entities = new Map<string, Entity>();
  if (view.enemies) {
    const placed = replayEntities(layout, view.enemies);
    for (const e of [...placed.ghosts, ...placed.gremlins, ...placed.spikes, ...placed.liches]) entities.set(e.id, e);
  }
  if (chest) {
    const c: ChestEntity = { id: `chest:${view.repo}`, kind: "chest", x: chest.x, y: chest.y, opened: false };
    entities.set(c.id, c);
  }
  const haunt = new Map<string, number>();
  for (const r of layout.rooms) haunt.set(r.id, 0);
  for (const e of entities.values()) if ((e.kind === "ghost" || e.kind === "gremlin" || e.kind === "spike") && haunt.has(e.room)) haunt.set(e.room, Math.min(1, haunt.get(e.room)! + 0.25));
  const room = layout.rooms.find((r) => r.id === opts.focusRoom);
  const focus = room ? { x: room.i + room.w / 2, y: room.j + room.d / 2 } : { x: layout.spawn.x, y: layout.spawn.y };
  return {
    layout,
    entities,
    selfId: "",
    time: opts.time,
    fx: [],
    haunt,
    // Without a snapshot the Vault's state isn't known: it stays sealed.
    vaultOpen: !!view.enemies && view.enemies.liches.length === 0,
    visitor: false,
    keepers: {},
    portals: {},
    epoch: 0,
    hour: opts.hour,
    focus,
    memory: true,
  };
}

/** "Memory of 1a2b3c4 · 12 Nov 2026 · Add src/routes/" for the HUD banner. */
export function memoryTitle(view: Pick<ReplayView, "sha" | "date" | "message">, locale?: string): string {
  const date = new Date(view.date).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });
  return `Memory of ${view.sha.slice(0, 7)} · ${date} · ${view.message}`;
}

/** What the banner says about the enemies shown (Requirement 34.3). */
export function snapshotNote(view: { sha: string; snapshotSha?: string; hasEnemies: boolean }): string {
  if (!view.hasEnemies || !view.snapshotSha) return "No enemies were recorded at or before this commit: you see the Crypt's structure alone.";
  if (view.snapshotSha === view.sha) return "Enemies as they were recorded at this commit.";
  return `Enemies as last recorded before it, at ${view.snapshotSha.slice(0, 7)}.`;
}
