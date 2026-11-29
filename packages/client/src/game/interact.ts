import { daylightAt, describeSky, type Zone } from "@reporealm/shared";
import { RESIDENTS, SELF_GUILD } from "../demo/sim.ts";
import { useUi } from "../store/ui.ts";
import type { CharacterEntity, Entity } from "../world/model.ts";
import type { Game } from "./Game.ts";

export interface Interaction {
  label: string;
  run: () => void;
}

const ui = () => useUi.getState();

function entityLabel(e: Entity, game: Game): string | null {
  switch (e.kind) {
    case "ghost":
      return "Inspect Ghost";
    case "gremlin":
      return `Inspect Gremlin #${e.number}`;
    case "lich":
      return `Inspect the Merge Lich (${e.hp}/${e.maxHp} HP)`;
    case "spike":
      return "Inspect spike trap";
    case "creature":
      return `Encounter: ${e.size} creature`;
    case "npc": {
      const p = game.realm.people.get(e.id);
      const resident = RESIDENTS[e.id];
      return p ? `Talk to ${p.name}` : resident ? `Talk to ${resident}` : null;
    }
    case "chest":
      return e.opened ? null : "Open the loot chest";
    default:
      return null;
  }
}

function zoneLabel(z: Zone): string | null {
  switch (z.kind) {
    case "waystone":
      return "Use the Waystone";
    case "board":
      return "Read the Bounty Board";
    case "table":
      return `Sit at ${z.label} · ${z.topic ?? "open"}`;
    case "notice":
      return "Read the notice board";
    case "vault":
      return "Inspect the Vault";
    case "door":
    case "portal":
    case "exit":
      return z.target ? `Enter: ${z.label}` : null;
    default:
      return null;
  }
}

function inZone(z: Zone, x: number, y: number, pad: number): boolean {
  return x >= z.i - pad && x <= z.i + z.w + pad && y >= z.j - pad && y <= z.j + z.d + pad;
}

/** The nearest thing the player can act on, and what E does. */
export function describePrompt(game: Game, me: CharacterEntity): Interaction | null {
  const s = game.state;
  let best: { d: number; it: Interaction } | null = null;
  for (const e of s.entities.values()) {
    if (e.id === me.id || e.kind === "familiar") continue;
    const reach = e.kind === "lich" ? 2.6 : 1.6;
    const d = Math.hypot(e.x - me.x, e.y - me.y);
    if (d > reach) continue;
    const label = entityLabel(e, game);
    if (!label) continue;
    if (!best || d < best.d) best = { d, it: { label, run: () => runEntity(game, e) } };
  }
  if (best) return best.it;
  // Windows: walk up to one to see the time of day outside.
  for (const wall of s.layout.backWalls)
    for (const d of wall.decor) {
      if (d.kind !== "window") continue;
      const mid = d.at + d.width / 2;
      const [wx, wy] = wall.side === "j0" ? [mid, 0.6] : [0.6, mid];
      if (Math.hypot(me.x - wx, me.y - wy) > 1.9) continue;
      return {
        label: "Look out of the window",
        run: () => {
          const text = describeSky(s.hour);
          ui().toast(text, daylightAt(s.hour).sun > 0.5 ? "sun" : "moon");
          ui().say({ channel: ui().channel, from: "Window", body: text, tone: "system" });
        },
      };
    }
  for (const z of s.layout.zones) {
    const pad = z.kind === "table" ? 0.4 : z.kind === "portal" || z.kind === "door" || z.kind === "exit" ? 0.6 : 0.2;
    if (!inZone(z, me.x, me.y, pad)) continue;
    if (z.kind === "table" && me.seat?.zone === z.id) continue;
    if (z.kind === "foyer") continue;
    const label = zoneLabel(z);
    if (!label) continue;
    return { label, run: () => runZone(game, z) };
  }
  return null;
}

function runEntity(game: Game, e: Entity): void {
  if (e.kind === "npc") {
    if (e.id === "moss") {
      e.bubble = { kind: "heart", until: game.state.time + 3 };
      ui().say({ channel: "#tavern", from: "Old Moss", body: "One pumpkin ale, on the house. The Tables have topic signs, sit where you like.", tone: "person" });
      return;
    }
    if (e.id === "hazel") {
      // Her fortune reads real state (read-only): counts and one open bug from the pool.
      const c = game.realm.guildCounts(SELF_GUILD);
      const pool = game.realm.openPool(SELF_GUILD, SELF_GUILD);
      const pick = pool[Math.floor(game.state.time) % Math.max(1, pool.length)];
      e.bubble = { kind: "dots", until: game.state.time + 3 };
      const tail = pick ? ` The bubbles favour ${pick.title} (size ${pick.size}).` : " The bubbles are clear tonight.";
      ui().say({ channel: "#tavern", from: "Hazel the Hedge Witch", body: `*stirs the cauldron* ${c.ghosts} Ghosts and ${c.gremlins} Gremlins stir in your Crypts.${tail}`, tone: "person" });
      return;
    }
    if (e.id === "morwen") {
      e.bubble = { kind: "question", until: game.state.time + 3 };
      ui().say({ channel: ui().channel, from: "Morwen of the Wood", body: "Lost, little Ghost Hunter? Let the bones choose your quest.", tone: "person" });
      ui().set({ panel: { kind: "bounty" } });
      return;
    }
    ui().set({ panel: { kind: "card", personId: e.id } });
    return;
  }
  if (e.kind === "chest") {
    e.opened = true;
    game.fx("sparkle", e.x, e.y, "+5 XP");
    ui().set({ xp: ui().xp + 5 });
    ui().toast("Loot chest: +5 XP and a 2-minute speed buff", "xp");
    return;
  }
  game.state.highlight = e.id;
  ui().set({ panel: { kind: "inspect", id: e.id } });
}

function runZone(game: Game, z: Zone): void {
  switch (z.kind) {
    case "waystone":
      ui().set({ panel: { kind: "directory" } });
      break;
    case "board":
      ui().set({ panel: { kind: "bounty" } });
      break;
    case "table":
      game.sitAt(z);
      break;
    case "notice":
      ui().say({ channel: "#tavern", from: "Notice board", body: "Recent wins: Frontend banished 6 Ghosts this week · Backend defeated the Merge Lich on PR #58 · Platform cleared every spike trap in infra.", tone: "system" });
      break;
    case "vault":
      if (game.state.vaultOpen) ui().toast("The Vault is open: main is green and ready to merge.", "star");
      else ui().toast("The Vault is sealed while the Merge Lich stands. Make the PR's tests pass.", "lich");
      break;
    default:
      game.followZone(z);
  }
}
