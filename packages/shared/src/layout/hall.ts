import type { AreaLayout, WallDecor } from "../types.ts";
import { LayoutBuilder } from "./builder.ts";

export interface HallInput {
  guildId: string;
  guildName: string;
  /** Guild banner colour (hex). */
  color: string;
  /** Repositories this Guild can open, one Portal each. */
  crypts: { repo: string; color: string }[];
  /** The War_Rooms of this Guild's manual Alliances (Requirement 31.2): one door each. */
  warRooms?: { id: string; name: string }[];
}

/** Crypts in the order of their Portals along the back wall. The Realm_Map uses the same order. */
export function portalOrder<T extends { repo: string }>(crypts: readonly T[]): T[] {
  return [...crypts].sort((a, b) => a.repo.localeCompare(b.repo));
}

/** War_Rooms in the order of their doors on the left wall. The Realm_Map uses the same order. */
export function warDoorOrder<T extends { id: string; name: string }>(wars: readonly T[]): T[] {
  return [...wars].sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** How a repository someone can't read is shown to them (Requirement 50.5). */
export const PRIVATE_REPO = "Private repository";

/** The opaque Crypt id of a Guild's k-th Portal for someone who can't read it: "/" is in no repository's name. */
export const privateCryptId = (guildId: string, k: number): string => `private/${guildId}/${k}`;

/** A Hall as one viewer may see it: Portals to repositories they can't read are locked and name nothing. */
export function lockPortals(layout: AreaLayout, guildId: string, canRead: (repo: string) => boolean): AreaLayout {
  const portals = layout.zones.filter((z) => z.kind === "portal");
  const locked = new Map<string, number>();
  portals.forEach((z, k) => z.target && !canRead(z.target.id) && locked.set(z.target.id, k));
  if (locked.size === 0) return layout;
  const byZone = new Map([...locked].map(([repo, k]) => [`portal-${repo}`, k]));
  return {
    ...layout,
    zones: layout.zones.map((z) => (byZone.has(z.id) ? { ...z, id: `portal-private-${byZone.get(z.id)}`, label: PRIVATE_REPO, locked: true, target: { kind: "crypt", id: privateCryptId(guildId, byZone.get(z.id)!) } } : z)),
    props: layout.props.map((p) => (p.signpost && byZone.has(p.signpost) ? { ...p, signpost: `portal-private-${byZone.get(p.signpost)}`, label: PRIVATE_REPO } : p)),
    backWalls: layout.backWalls.map((w) => ({ ...w, decor: w.decor.map((d) => (d.kind === "portal" && locked.has(d.label ?? "") ? { ...d, label: PRIVATE_REPO, color: "#5d5868" } : d)) })),
    arrivals: Object.fromEntries(Object.entries(layout.arrivals).filter(([k]) => !(k.startsWith("from:crypt:") && locked.has(k.slice(11))))),
  };
}

/** Where War_Room door `k` starts on the top-left wall, below the Forest gate. */
const warDoorAt = (k: number) => 12 + 3 * k;

/**
 * A Guild Hall. Portals to the Guild's Crypts line the top-right wall (sorted by repo
 * name), then the trophy wall and the wall calendar; the Tavern door and the Forest gate
 * are on the top-left wall, then a door per War_Room (sorted by name) in place of the window,
 * the Hall growing deeper for more than one; the Foyer for visitors is the front corner
 * behind a velvet rope.
 */
export function generateHallLayout(input: HallInput): AreaLayout {
  const crypts = portalOrder(input.crypts);
  const wars = warDoorOrder(input.warRooms ?? []);
  const W = Math.max(22, 6 + crypts.length * 4 + 8);
  const H = Math.max(19, warDoorAt(wars.length) + 3);
  const b = new LayoutBuilder(W, H, "hallwood");
  b.fillFloor(W - 8, 11, 8, 5, "stone");

  const j0Decor: WallDecor[] = [];
  crypts.forEach((c, k) => {
    const at = 2 + k * 4;
    j0Decor.push({ kind: "portal", at, width: 2, z0: 0, z1: 52, color: c.color, label: c.repo });
    j0Decor.push({ kind: "banner", at: at + 2.55, width: 0.9, z0: 26, z1: 66, color: input.color, variant: 2 });
    b.zone({
      id: `portal-${c.repo}`,
      kind: "portal",
      i: at,
      j: 0,
      w: 2,
      d: 1,
      label: c.repo,
      target: { kind: "crypt", id: c.repo },
    });
  });
  const afterPortals = 2 + crypts.length * 4;
  j0Decor.push({ kind: "trophies", at: afterPortals, width: 3, z0: 20, z1: 62 });
  // The wall calendar (it opens the Almanac), past the leaderboard signpost and left of the window.
  j0Decor.push({ kind: "calendar", at: afterPortals + 4.25, width: 1.5, z0: 22, z1: 56 });
  j0Decor.push({ kind: "window", at: W - 3, width: 1.6, z0: 16, z1: 62 });
  j0Decor.push({ kind: "garland", at: 0, width: W, z0: 58, z1: 70 });
  b.backWalls.push({ side: "j0", from: 0, to: W, height: 72, thickness: 0.5, decor: j0Decor });

  b.backWalls.push({
    side: "i0",
    from: -0.5,
    to: H,
    height: 72,
    thickness: 0.5,
    decor: [
      { kind: "door", at: 3, width: 2, z0: 0, z1: 46, label: "Tavern" },
      { kind: "banner", at: 6.6, width: 0.9, z0: 26, z1: 66, color: input.color, variant: 2 },
      { kind: "gate", at: 9, width: 2, z0: 0, z1: 46, label: "Forest" },
      // War_Room doors take the window's place.
      ...(wars.length ? wars.map((w, k): WallDecor => ({ kind: "door", at: warDoorAt(k), width: 2, z0: 0, z1: 46, label: `War Room: ${w.name}` })) : [{ kind: "window", at: 13, width: 1.6, z0: 16, z1: 62 } satisfies WallDecor]),
      { kind: "garland", at: 0, width: H, z0: 58, z1: 70 },
    ],
  });

  // Every way out has a signpost on one side and a jack-o'-lantern on the other.
  for (const j of [2, 8]) b.prop({ kind: "pumpkin", i: 0, j, variant: j % 2 === 0 ? 3 : 4 }, { solid: true });
  crypts.forEach((_, k) => {
    const i = 2 + k * 4 + 2;
    if (i < W - 1) b.prop({ kind: "pumpkin", i, j: 0, variant: 3 }, { solid: true });
    b.signpost(`portal-${crypts[k]!.repo}`, i - 3, 0, crypts[k]!.repo);
  });
  b.signpost("hall-tavern-door", 0, 5, "The Haunted Tavern");
  b.signpost("hall-forest-gate", 0, 11, "The Haunted Forest");

  b.zone({ id: "hall-tavern-door", kind: "door", i: 0, j: 3, w: 1, d: 2, label: "The Haunted Tavern", target: { kind: "tavern", id: "realm" } });
  b.zone({ id: "hall-forest-gate", kind: "door", i: 0, j: 9, w: 1, d: 2, label: "The Haunted Forest", target: { kind: "forest", id: input.guildId } });
  wars.forEach((w, k) => {
    b.signpost(`hall-warroom-${w.id}`, 0, warDoorAt(k) + 2, `War Room: ${w.name}`);
    b.zone({ id: `hall-warroom-${w.id}`, kind: "door", i: 0, j: warDoorAt(k), w: 1, d: 2, label: `War Room: ${w.name}`, target: { kind: "warroom", id: w.id } });
  });

  // Centre: rug runner, Waystone, Bounty Board.
  const cx = Math.floor(W / 2) - 1;
  b.prop({ kind: "rug", i: 2, j: 6, w: W - 4, d: 3, variant: 1, color: input.color }, { solid: false });
  b.prop({ kind: "waystone", i: cx, j: 7 });
  b.zone({ id: "hall-waystone", kind: "waystone", i: cx - 1, j: 6, w: 3, d: 3, label: "Waystone" });
  b.prop({ kind: "board", i: cx + 4, j: 3, w: 2, d: 1 });
  b.zone({ id: "hall-board", kind: "board", i: cx + 3, j: 3, w: 4, d: 2, label: "Bounty Board" });
  // The Guild leaderboard's signpost, beside the trophy wall (Requirement 29.1).
  const li = afterPortals + 3;
  b.prop({ kind: "sign", i: li, j: 1, label: "Leaderboard" });
  b.zone({ id: "hall-leaderboard", kind: "leaderboard", i: li - 1, j: 1, w: 3, d: 1, label: "Leaderboard" });

  // Candelabras, benches, plants.
  b.prop({ kind: "candelabra", i: 1, j: 1 });
  b.prop({ kind: "candelabra", i: W - 2, j: 1 });
  // Out of the first War_Room door's way when there is one.
  b.prop({ kind: "candelabra", i: 1, j: wars.length ? H - 1 : 13 });
  b.prop({ kind: "bench", i: 3, j: 11, w: 2, d: 1 });
  b.prop({ kind: "bench", i: cx - 1, j: 11, w: 2, d: 1 });
  b.prop({ kind: "plant", i: W - 1, j: 5 });
  b.prop({ kind: "plant", i: 1, j: 6 });
  b.prop({ kind: "barrel", i: W - 1, j: 0 });

  // Foyer: the front corner, behind a velvet rope (members walk through it).
  const fi = W - 8;
  for (let i = fi; i < W; i++) b.prop({ kind: "rope", i, j: 11, facing: "+j" }, { solid: false });
  for (let j = 11; j < H; j++) b.prop({ kind: "rope", i: fi, j, facing: "+i" }, { solid: false });
  b.zone({ id: "hall-foyer", kind: "foyer", i: fi, j: 11, w: 8, d: H - 11, label: "Foyer" });
  b.prop({ kind: "pumpkin", i: W - 1, j: H - 1, variant: 5 }, { solid: true });

  const arrivals: Record<string, { x: number; y: number }> = {
    "from:tavern": { x: 1.5, y: 4.0 },
    "from:forest": { x: 1.5, y: 10.0 },
    "from:waystone": { x: cx + 0.5, y: 9.4 },
    "from:foyer": { x: W - 4, y: 13.5 },
  };
  crypts.forEach((c, k) => {
    arrivals[`from:crypt:${c.repo}`] = { x: 2 + k * 4 + 1, y: 1.5 };
  });
  wars.forEach((w, k) => {
    arrivals[`from:warroom:${w.id}`] = { x: 1.5, y: warDoorAt(k) + 1 };
  });

  return b.build({
    id: `hall:${input.guildId}`,
    kind: "hall",
    name: `${input.guildName} Guild Hall`,
    theme: "hall",
    spawn: { x: cx + 0.5, y: 9.4 },
    arrivals,
  });
}
