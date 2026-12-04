import { CONFIG } from "../config.ts";
import { hashString, hash3 } from "../hash.ts";
import type { AreaLayout, RepoFile, RoomInfo } from "../types.ts";
import { LayoutBuilder } from "./builder.ts";

export interface CryptConfig {
  maxDepth: number;
  staleDays: number;
  tallWall: number;
  lowWall: number;
}

export const DEFAULT_CRYPT_CONFIG: CryptConfig = { maxDepth: CONFIG.maxDepth, staleDays: CONFIG.staleDays, tallWall: 34, lowWall: 10 };

const IGNORED = new Set(["node_modules", "dist", "build", "coverage", ".git", ".next"]);

interface DirNode {
  path: string;
  name: string;
  depth: number;
  files: RepoFile[];
  children: DirNode[];
  side: number;
  span: number;
  i0: number;
  j0: number;
}

function dirOf(path: string): string {
  const k = path.lastIndexOf("/");
  return k < 0 ? "" : path.slice(0, k);
}

function baseName(path: string): string {
  const k = path.lastIndexOf("/");
  return k < 0 ? path : path.slice(k + 1);
}

/** The Room id for a file: its directory, merged into the ancestor at maxDepth. */
export function roomIdForFile(filePath: string, maxDepth = DEFAULT_CRYPT_CONFIG.maxDepth): string {
  const parts = dirOf(filePath).split("/").filter(Boolean);
  return parts.slice(0, maxDepth).join("/");
}

/** The deepest existing Room for a file path. */
export function findRoomForFile(rooms: RoomInfo[], filePath: string): RoomInfo | undefined {
  let dir = roomIdForFile(filePath);
  for (;;) {
    const hit = rooms.find((r) => r.id === dir);
    if (hit) return hit;
    if (dir === "") return rooms.find((r) => r.id === "");
    dir = dirOf(dir);
  }
}

function buildTree(files: RepoFile[], cfg: CryptConfig): DirNode {
  const nodes = new Map<string, DirNode>();
  const get = (path: string): DirNode => {
    const found = nodes.get(path);
    if (found) return found;
    const depth = path === "" ? 0 : path.split("/").length;
    const node: DirNode = { path, name: path === "" ? "/" : baseName(path), depth, files: [], children: [], side: 0, span: 0, i0: 0, j0: 0 };
    nodes.set(path, node);
    if (path !== "") {
      const parent = get(dirOf(path));
      parent.children.push(node);
    }
    return node;
  };
  get("");
  for (const f of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    const parts = f.path.split("/");
    if (parts.some((p) => IGNORED.has(p))) continue;
    get(roomIdForFile(f.path, cfg.maxDepth)).files.push(f);
  }
  for (const n of nodes.values()) n.children.sort((a, b) => a.path.localeCompare(b.path));
  return get("");
}

const GAP_J = 3;
const LAYER_GAP = 4;

function measure(n: DirNode): void {
  // Rooms got a little roomier on 4 Dec (owner's request): Lobby 16, others 9 to 14 tiles a side.
  n.side = n.depth === 0 ? 16 : Math.min(14, Math.max(9, Math.ceil(Math.sqrt(n.files.length) * 2) + 7));
  for (const c of n.children) measure(c);
  const kids = n.children.reduce((s, c) => s + c.span, 0) + GAP_J * Math.max(0, n.children.length - 1);
  n.span = Math.max(n.side, kids);
}

function place(n: DirNode, jStart: number, layerStart: number[]): void {
  n.i0 = layerStart[n.depth] ?? 0;
  const kids = n.children.reduce((s, c) => s + c.span, 0) + GAP_J * Math.max(0, n.children.length - 1);
  let j = jStart + Math.floor((n.span - kids) / 2);
  for (const c of n.children) {
    place(c, j, layerStart);
    j += c.span + GAP_J;
  }
  if (n.children.length > 0) {
    const first = n.children[0]!;
    const last = n.children[n.children.length - 1]!;
    const centre = (first.j0 + last.j0 + last.side) / 2;
    n.j0 = Math.round(centre - n.side / 2);
    n.j0 = Math.max(jStart, Math.min(jStart + n.span - n.side, n.j0));
  } else {
    n.j0 = jStart + Math.floor((n.span - n.side) / 2);
  }
}

function walk(n: DirNode, out: DirNode[]): DirNode[] {
  out.push(n);
  for (const c of n.children) walk(c, out);
  return out;
}

/**
 * Generate a Crypt from a repository file list. Pure and deterministic: the same files,
 * time, and config give the same layout.
 */
export function generateCryptLayout(
  input: { repo: string; files: RepoFile[]; at: number },
  cfg: CryptConfig = DEFAULT_CRYPT_CONFIG,
): AreaLayout {
  const root = buildTree(input.files, cfg);
  measure(root);
  const all = walk(root, []);
  const depthCount = Math.max(...all.map((n) => n.depth)) + 1;
  const maxSide: number[] = new Array<number>(depthCount).fill(0);
  for (const n of all) maxSide[n.depth] = Math.max(maxSide[n.depth] ?? 0, n.side);
  const margin = 3;
  const layerStart: number[] = [];
  let acc = margin;
  for (let d = 0; d < depthCount; d++) {
    layerStart.push(acc);
    acc += (maxSide[d] ?? 0) + LAYER_GAP;
  }
  place(root, margin, layerStart);

  const W = acc - LAYER_GAP + margin;
  const H = root.span + margin * 2;
  const b = new LayoutBuilder(W, H, "none");

  // Rooms.
  for (const n of all) {
    b.fillFloor(n.i0, n.j0, n.side, n.side, "crypt");
    b.rooms.push({ id: n.path, label: n.depth === 0 ? input.repo : n.name, i: n.i0, j: n.j0, w: n.side, d: n.side });
  }

  // Corridors (2 tiles wide): parent +i side → shared trunk → child -i side.
  for (const n of all) {
    if (n.children.length === 0) continue;
    const e = (layerStart[n.depth] ?? 0) + (maxSide[n.depth] ?? 0);
    const mid = e + 1;
    for (const c of n.children) {
      const cj = Math.max(c.j0, Math.min(c.j0 + c.side - 2, c.j0 + Math.floor(c.side / 2) - 1));
      const pj = Math.max(n.j0 + 1, Math.min(n.j0 + n.side - 3, cj));
      for (let i = n.i0 + n.side; i <= mid + 1; i++) {
        b.setFloor(i, pj, "crypt");
        b.setFloor(i, pj + 1, "crypt");
      }
      const ja = Math.min(pj, cj);
      const jb = Math.max(pj, cj) + 1;
      for (let j = ja; j <= jb; j++) {
        b.setFloor(mid, j, "crypt");
        b.setFloor(mid + 1, j, "crypt");
      }
      for (let i = mid; i < c.i0; i++) {
        b.setFloor(i, cj, "crypt");
        b.setFloor(i, cj + 1, "crypt");
      }
    }
  }

  // Walls around every floor tile: tall behind the floor, low in front of it.
  const isF = (i: number, j: number) => b.isFloor(i, j);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      if (isF(i, j)) continue;
      let near = false;
      for (let dj = -1; dj <= 1 && !near; dj++) for (let di = -1; di <= 1 && !near; di++) if (isF(i + di, j + dj)) near = true;
      if (!near) continue;
      const behind = isF(i + 1, j) || isF(i, j + 1) || isF(i + 1, j + 1);
      const k = b.idx(i, j);
      b.wallH[k] = behind ? cfg.tallWall : cfg.lowWall;
      b.solid[k] = 1;
    }
  }

  const occupied = new Set<string>();
  const key = (i: number, j: number) => `${i},${j}`;
  const tallWall = (i: number, j: number) => b.inBounds(i, j) && b.wallH[b.idx(i, j)] === cfg.tallWall;

  // Lobby: the Vault on its top-right wall, the entrance on its top-left wall.
  const vc = root.i0 + Math.floor(root.side / 2) - 1;
  b.prop({ kind: "vault", i: vc, j: root.j0 - 1, w: 3, d: 1, facing: "+j" }, { solid: false });
  for (let i = vc; i < vc + 3; i++) occupied.add(key(i, root.j0 - 1));
  // The Keeper's plaque on the same wall, clear of the Vault and its braziers (Requirement 50.3).
  const pi = [vc + 3, vc - 1, vc + 4, vc - 2].find((i) => i >= root.i0 && i < root.i0 + root.side && tallWall(i, root.j0 - 1) && !occupied.has(key(i, root.j0 - 1)));
  if (pi !== undefined) {
    b.prop({ kind: "sign", i: pi, j: root.j0 - 1, facing: "+j", label: "Keeper", plaque: true }, { solid: false });
    occupied.add(key(pi, root.j0 - 1));
    b.zone({ id: "crypt-keeper", kind: "keeper", i: pi, j: root.j0, w: 1, d: 1, label: "Keeper" });
  }
  b.zone({ id: "vault", kind: "vault", i: vc, j: root.j0, w: 3, d: 3, label: "The Vault (main)" });
  b.prop({ kind: "brazier", i: vc - 2, j: root.j0 + 1, room: "" });
  b.prop({ kind: "brazier", i: vc + 4, j: root.j0 + 1, room: "" });
  const ej = root.j0 + 2;
  b.prop({ kind: "archway", i: root.i0 - 1, j: ej, w: 1, d: 2, facing: "+i", label: "Guild Hall" }, { solid: false });
  occupied.add(key(root.i0 - 1, ej));
  occupied.add(key(root.i0 - 1, ej + 1));
  b.zone({ id: "crypt-exit", kind: "exit", i: root.i0, j: ej, w: 1, d: 2, label: "Back to the Guild Hall", target: { kind: "hall", id: "home" } });

  // The entrance's signpost, a jack-o'-lantern across from it; a pumpkin pile sits in the Lobby's front corner.
  for (const [pi, pj, v] of [
    [root.i0, ej - 1, 3],
    [root.i0 + root.side - 1, root.j0 + root.side - 1, 5],
  ] as [number, number, number][]) {
    if (b.isFree(pi, pj)) {
      b.prop({ kind: "pumpkin", i: pi, j: pj, variant: v }, { solid: true });
      occupied.add(key(pi, pj));
    }
  }

  b.signpost("crypt-exit", root.i0, ej + 2, "Guild Hall");
  occupied.add(key(root.i0, ej + 2));

  const staleBefore = input.at - cfg.staleDays * 86_400_000;
  let chestPlaced = false;

  for (const n of all) {
    const seed = hashString(`${input.repo}/${n.path}`);
    const r = { i0: n.i0, j0: n.j0, i1: n.i0 + n.side, j1: n.j0 + n.side };

    // Torches on the two tall back walls, every 4 tiles.
    for (let j = r.j0 + 1; j < r.j1 - 1; j += 4) {
      if (tallWall(r.i0 - 1, j) && !occupied.has(key(r.i0 - 1, j))) {
        b.prop({ kind: "torch", i: r.i0 - 1, j, facing: "+i", room: n.path }, { solid: false });
        occupied.add(key(r.i0 - 1, j));
      }
    }
    for (let i = r.i0 + 1; i < r.i1 - 1; i += 4) {
      if (tallWall(i, r.j0 - 1) && !occupied.has(key(i, r.j0 - 1))) {
        b.prop({ kind: "torch", i, j: r.j0 - 1, facing: "+j", room: n.path }, { solid: false });
        occupied.add(key(i, r.j0 - 1));
      }
    }
    // Room sign on the top-right wall.
    if (n.depth > 0) {
      let si = r.i0 + Math.floor(n.side / 2);
      if (occupied.has(key(si, r.j0 - 1))) si += 1;
      if (tallWall(si, r.j0 - 1)) {
        b.prop({ kind: "sign", i: si, j: r.j0 - 1, facing: "+j", label: n.name }, { solid: false });
        occupied.add(key(si, r.j0 - 1));
      }
    }
    // Cobweb in the back corner.
    b.prop({ kind: "cobweb", i: r.i0, j: r.j0, variant: seed % 2 }, { solid: false });

    // Pillars for the biggest files.
    const slots: [number, number][] = [
      [r.i0 + 2, r.j0 + 2],
      [r.i1 - 3, r.j1 - 3],
      [r.i1 - 3, r.j0 + 2],
      [r.i0 + 2, r.j1 - 3],
    ];
    const big = n.files.filter((f) => f.bytes >= 6000).sort((a, b2) => b2.bytes - a.bytes || a.path.localeCompare(b2.path));
    const pillarCount = n.depth === 0 ? 0 : Math.min(2, big.length);
    for (let k = 0; k < pillarCount; k++) {
      const [pi, pj] = slots[k]!;
      b.prop({ kind: "pillar", i: pi, j: pj, label: baseName(big[k]!.path), room: n.path, path: big[k]!.path });
      occupied.add(key(pi, pj));
    }

    // Gravestones for stale files, along the bottom-left edge of the Room.
    const stale = n.files.filter((f) => f.lastModified < staleBefore).slice(0, 3);
    stale.forEach((f, k) => {
      const gi = r.i0 + 1 + k * 2;
      const gj = r.j1 - 1;
      if (b.isFree(gi, gj)) {
        b.prop({ kind: "grave", i: gi, j: gj, label: baseName(f.path), variant: hashString(f.path) % 3, path: f.path });
        occupied.add(key(gi, gj));
      }
    });

    // A few bones and a crate, placed by hash.
    for (let k = 0; k < 3; k++) {
      const bi = r.i0 + 1 + Math.floor(hash3(k, 1, seed) * (n.side - 2));
      const bj = r.j0 + 1 + Math.floor(hash3(k, 2, seed) * (n.side - 2));
      if (b.isFree(bi, bj) && !occupied.has(key(bi, bj))) {
        b.prop({ kind: "bones", i: bi, j: bj, variant: k % 3 }, { solid: false });
        occupied.add(key(bi, bj));
      }
    }
    const ci = r.i1 - 1;
    const cj = r.j0;
    if (b.isFree(ci, cj) && !occupied.has(key(ci, cj))) {
      b.prop({ kind: seed % 2 === 0 ? "crate" : "barrel", i: ci, j: cj, variant: seed % 3 });
      occupied.add(key(ci, cj));
    }
    if (!chestPlaced && n.children.length === 0 && n.depth > 0) {
      const xi = r.i1 - 2;
      const xj = r.j1 - 2;
      if (b.isFree(xi, xj)) {
        b.prop({ kind: "chest", i: xi, j: xj, facing: "+j" });
        chestPlaced = true;
      }
    }
  }

  return b.build({
    id: `crypt:${input.repo}`,
    kind: "crypt",
    name: `Crypt of ${input.repo}`,
    theme: "crypt",
    spawn: { x: root.i0 + 1.3, y: ej + 1 },
    arrivals: { "from:hall": { x: root.i0 + 1.3, y: ej + 1 } },
    slabDepth: 18,
  });
}

/**
 * A free floor spot inside a Room for an enemy, chosen by hash of `key`. Avoids walls,
 * solid props, and the spots in `taken`.
 */
export function roomSlot(layout: AreaLayout, roomId: string, slotKey: string, taken: Set<string>): { x: number; y: number } {
  const room = layout.rooms.find((r) => r.id === roomId) ?? layout.rooms[0]!;
  const h = hashString(slotKey);
  const cells: [number, number][] = [];
  for (let j = room.j + 2; j < room.j + room.d - 2; j++)
    for (let i = room.i + 2; i < room.i + room.w - 2; i++) {
      if (layout.solid[j * layout.w + i] === 0 && !taken.has(`${i},${j}`)) cells.push([i, j]);
    }
  if (cells.length === 0) return { x: room.i + room.w / 2, y: room.j + room.d / 2 };
  const [ci, cj] = cells[h % cells.length]!;
  taken.add(`${ci},${cj}`);
  return { x: ci + 0.5, y: cj + 0.5 };
}
