import { daylightAt, describeSky, RESIDENTS, type Prop, type Zone } from "@reporealm/shared";
import { openAlmanac } from "../calendar/index.ts";
import { useUi } from "../store/ui.ts";
import type { CharacterEntity, Entity } from "../world/model.ts";
import type { Game } from "./Game.ts";

import { personAction, personPrompt } from "./talk.ts";

/** Proximity voice is for signed-in Players on the Server; Guests and the offline demo have none. */
const voiceNow = () => ({ allowed: ui().entry?.kind === "player" && ui().connection !== "offline", off: ui().voice.status === "off" });

export interface Interaction {
  label: string;
  run: () => void;
}

const ui = () => useUi.getState();

function entityLabel(e: Entity): string | null {
  switch (e.kind) {
    case "ghost":
      return "Inspect Ghost";
    case "gremlin":
      return `Inspect Gremlin #${e.number}`;
    case "lich":
      return `Inspect the Merge Lich (${e.hp}/${e.maxHp} HP)`;
    case "spike":
      return "Inspect spike trap";
    case "horseman":
      return e.pulls.length > 1 ? `${e.pulls.length} pull requests wait for a review` : `Headless Horseman: PR #${e.pulls[0]?.pr ?? ""} waits for a review`;
    case "mummy":
      return `Mummy: dependency update PR #${e.pulls[0]?.pr ?? ""}`;
    case "banshee":
      return "The Banshee wails: main is red";
    case "creature":
      return `Encounter: ${e.size} creature`;
    case "npc":
    case "player":
      // A LIVE character (Terminal_Stream, Requirement 32): E watches what they're running.
      if (e.live && ui().stream?.id !== e.live) return `Watch ${e.name}'s stream`;
      // E starts voice next to a teammate; in voice already (or without voice) it opens their card.
      return personPrompt(e.kind === "npc" ? (RESIDENTS[e.id] ?? e.name) : e.name, personAction(e, voiceNow()));
    case "chest":
      return e.opened ? null : "Open the loot chest";
    default:
      return null;
  }
}

function zoneLabel(z: Zone): string | null {
  switch (z.kind) {
    case "waystone":
      return "Open the Realm Map";
    case "crier":
      return "Hear the Town Crier";
    case "board":
      if (z.id === "forest-scarecrow") return "Ask the Scarecrow for a quest";
      return "Read the Bounty Board";
    case "table":
      return `Sit at ${z.label} · ${z.topic ?? "open"}`;
    case "notice":
      return "Read the notice board";
    case "keeper":
      return "Read the Keeper's plaque";
    case "leaderboard":
      return "Read the Guild leaderboard";
    case "vault":
      return "Inspect the Vault";
    case "door":
    case "portal":
    case "exit":
      if (z.locked) return "Locked: private repository · Keeper";
      return z.target ? `Enter: ${z.label}` : null;
    default:
      return null;
  }
}

function inZone(z: Zone, x: number, y: number, pad: number): boolean {
  return x >= z.i - pad && x <= z.i + z.w + pad && y >= z.j - pad && y <= z.j + z.d + pad;
}

/** The nearest thing the Player can act on, and what E does. Prompts are computed locally; effects go to the host. */
export function describePrompt(game: Game, me: CharacterEntity): Interaction | null {
  const s = game.state;
  // Standing at the Keeper's plaque, the plaque comes before the Lich looming beside it.
  const plaque = s.layout.zones.find((z) => z.kind === "keeper" && inZone(z, me.x, me.y, 0.1));
  if (plaque) return { label: "Read the Keeper's plaque", run: () => runZone(game, plaque) };
  // This runs every frame: find the winner first, and make its Interaction only once.
  let bestE: Entity | null = null;
  let bestLabel = "";
  let bestD = Infinity;
  for (const e of s.entities.values()) {
    if (e.id === me.id || e.kind === "familiar") continue;
    const reach = e.kind === "lich" || e.kind === "horseman" ? 2.6 : 1.6;
    const d = Math.hypot(e.x - me.x, e.y - me.y);
    if (d > reach) continue;
    if (bestE && d >= bestD) continue;
    const label = entityLabel(e);
    if (!label) continue;
    bestE = e;
    bestLabel = label;
    bestD = d;
  }
  if (bestE) {
    const e = bestE;
    return { label: bestLabel, run: () => runEntity(game, e) };
  }
  // Pillars (big files) and Gravestones (stale files) in a Crypt: E shows the file and its latest change (Requirement 33).
  if (game.areaId.startsWith("crypt:")) {
    let near: Prop | null = null;
    let nearD = Infinity;
    for (const p of s.layout.props) {
      if ((p.kind !== "pillar" && p.kind !== "grave") || !p.path) continue;
      const d = Math.hypot(p.i + 0.5 - me.x, p.j + 0.5 - me.y);
      if (d > 1.6 || (near && nearD <= d)) continue;
      near = p;
      nearD = d;
    }
    if (near) {
      const repo = game.areaId.slice(6);
      const path = near.path!;
      const prop = near.kind as "pillar" | "grave";
      return { label: prop === "pillar" ? `Inspect the Pillar · ${near.label ?? path}` : `Read the Gravestone · ${near.label ?? path}`, run: () => ui().set({ panel: { kind: "file", repo, path, prop } }) };
    }
  }
  // Windows: walk up to one to see the time of day outside (the clock is the viewer's own).
  for (const wall of s.layout.backWalls)
    for (const d of wall.decor) {
      if (d.kind !== "window") continue;
      const mid = d.at + d.width / 2;
      const wx = wall.side === "j0" ? mid : 0.6;
      const wy = wall.side === "j0" ? 0.6 : mid;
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
  // The trophy wall in a Guild Hall (Requirement 10.5).
  for (const wall of s.layout.backWalls)
    for (const d of wall.decor) {
      if (d.kind !== "trophies") continue;
      const mid = d.at + d.width / 2;
      const wx = wall.side === "j0" ? mid : 0.6;
      const wy = wall.side === "j0" ? 0.6 : mid;
      if (Math.hypot(me.x - wx, me.y - wy) > 2) continue;
      return { label: "Look at the trophy wall", run: () => ui().set({ panel: { kind: "trophies" } }) };
    }
  // A Portal's signpost, right beside it: the Crypt's Keeper (Requirement 50.3).
  for (const p of s.layout.props) {
    if (!p.signpost || Math.hypot(p.i + 0.5 - me.x, p.j + 0.5 - me.y) > 1.25) continue;
    const place = s.layout.zones.find((z) => z.id === p.signpost && z.kind === "portal")?.target?.id;
    const keeper = place === undefined ? undefined : s.keepers[place];
    if (keeper) return { label: `Keeper: ${keeper.name}`, run: () => ui().set({ panel: { kind: "keeper", place: place! } }) };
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
  // The wall calendar in a Guild Hall opens the Almanac (Requirement 36.3). It comes after the
  // zones so the leaderboard signpost beside it keeps its own prompt.
  for (const wall of s.layout.backWalls)
    for (const d of wall.decor) {
      if (d.kind !== "calendar") continue;
      const mid = d.at + d.width / 2;
      const wx = wall.side === "j0" ? mid : 0.6;
      const wy = wall.side === "j0" ? 0.6 : mid;
      if (Math.hypot(me.x - wx, me.y - wy) > 1.8) continue;
      return { label: "Read the Almanac", run: openAlmanac };
    }
  return null;
}

function runEntity(game: Game, e: Entity): void {
  if ((e.kind === "npc" || e.kind === "player") && e.live && ui().stream?.id !== e.live) {
    game.act({ type: "stream:watch", streamId: e.live });
    return;
  }
  if (e.kind === "npc" && e.guild === "resident") {
    game.act({ type: "talk", id: e.id });
    return;
  }
  if (personAction(e, voiceNow()) === "voice") {
    // Loaded when first needed: the voice code is only for signed-in Players.
    void import("../voice/index.ts").then(({ voice }) => voice.join());
    return;
  }
  if (e.kind === "npc" || e.kind === "player") {
    ui().set({ panel: { kind: "card", personId: e.id } });
    return;
  }
  if (e.kind === "chest") {
    game.act({ type: "chest", id: e.id });
    return;
  }
  if (e.kind === "horseman" || e.kind === "mummy") {
    // A creature opens its pull request on GitHub (Requirement 43.5); a list when there are more.
    const [only] = e.pulls;
    if (e.pulls.length === 1 && only?.url) window.open(only.url, "_blank", "noopener,noreferrer");
    else ui().set({ panel: { kind: "creature", creature: e.kind, pulls: e.pulls } });
    return;
  }
  if (e.kind === "banshee") {
    ui().toast(`The latest checks on ${e.repo}'s main branch failed. She leaves when they pass.`, "lich");
    return;
  }
  game.state.highlight = e.id;
  ui().set({ panel: { kind: "inspect", id: e.id } });
}

function runZone(game: Game, z: Zone): void {
  switch (z.kind) {
    case "waystone":
      ui().set({ panel: { kind: "map", tab: "realm" } });
      break;
    case "board":
      ui().set({ panel: { kind: "bounty" } });
      break;
    case "table":
      game.act({ type: "sit", zoneId: z.id });
      break;
    case "crier":
      ui().set({ panel: { kind: "crier" } });
      break;
    case "notice":
      ui().set({ panel: { kind: "notices" } });
      break;
    case "keeper":
      ui().set({ panel: { kind: "keeper", place: game.areaId.slice(6) } });
      break;
    case "leaderboard":
      ui().set({ panel: { kind: "leaderboard", guildId: game.areaId.startsWith("hall:") ? game.areaId.slice(5) : "" } });
      break;
    case "vault":
      if (game.state.vaultOpen) ui().toast("The Vault is open: main is green and ready to merge.", "star");
      else ui().toast("The Vault is sealed while the Merge Lich stands. Make the PR's tests pass.", "lich");
      break;
    default:
      if (z.locked && z.target) ui().set({ panel: { kind: "keeper", place: z.target.id } });
      else if (z.target) game.act({ type: "travel", to: z.target });
  }
}
