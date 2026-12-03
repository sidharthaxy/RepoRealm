import type { AreaKind, AreaLayout, BackWall, Facing, FloorKind, Prop, PropKind, RoomInfo, Theme, Zone } from "../types.ts";

/** Props that block movement on every tile of their footprint. */
const SOLID_PROPS: ReadonlySet<PropKind> = new Set<PropKind>([
  "table",
  "chair",
  "counter",
  "barrel",
  "crate",
  "fireplace",
  "cauldron",
  "firewood",
  "sign",
  "waystone",
  "board",
  "pillar",
  "grave",
  "chest",
  "brazier",
  "campfire",
  "tree",
  "pine",
  "deadtree",
  "rock",
  "hut",
  "fence",
  "lantern",
  "log",
  "candelabra",
  "bench",
  "plant",
  "crier",
  "scarecrow",
]);

export class LayoutBuilder {
  readonly floor: FloorKind[];
  readonly solid: number[];
  readonly wallH: number[];
  readonly props: Prop[] = [];
  readonly zones: Zone[] = [];
  readonly rooms: RoomInfo[] = [];
  readonly backWalls: BackWall[] = [];
  private counter = 0;

  constructor(
    readonly w: number,
    readonly h: number,
    fill: FloorKind,
  ) {
    this.floor = new Array<FloorKind>(w * h).fill(fill);
    this.solid = new Array<number>(w * h).fill(fill === "none" ? 1 : 0);
    this.wallH = new Array<number>(w * h).fill(0);
  }

  inBounds(i: number, j: number): boolean {
    return i >= 0 && j >= 0 && i < this.w && j < this.h;
  }

  idx(i: number, j: number): number {
    return j * this.w + i;
  }

  setFloor(i: number, j: number, kind: FloorKind): void {
    if (!this.inBounds(i, j)) return;
    const k = this.idx(i, j);
    this.floor[k] = kind;
    if (kind === "none") this.solid[k] = 1;
    else if (this.wallH[k] === 0) this.solid[k] = 0;
  }

  fillFloor(i0: number, j0: number, w: number, d: number, kind: FloorKind): void {
    for (let j = j0; j < j0 + d; j++) for (let i = i0; i < i0 + w; i++) this.setFloor(i, j, kind);
  }

  setSolid(i: number, j: number, v = 1): void {
    if (this.inBounds(i, j)) this.solid[this.idx(i, j)] = v;
  }

  isFloor(i: number, j: number): boolean {
    return this.inBounds(i, j) && this.floor[this.idx(i, j)] !== "none";
  }

  isFree(i: number, j: number): boolean {
    return this.inBounds(i, j) && this.solid[this.idx(i, j)] === 0;
  }

  prop(p: Omit<Prop, "id"> & { id?: string }, opts: { solid?: boolean } = {}): Prop {
    const prop: Prop = { ...p, id: p.id ?? `${p.kind}-${this.counter++}` };
    this.props.push(prop);
    const solid = opts.solid ?? SOLID_PROPS.has(p.kind);
    if (solid) {
      const w = Math.max(1, Math.round(p.w ?? 1));
      const d = Math.max(1, Math.round(p.d ?? 1));
      for (let j = Math.floor(p.j); j < Math.floor(p.j) + d; j++)
        for (let i = Math.floor(p.i); i < Math.floor(p.i) + w; i++) this.setSolid(i, j);
    }
    return prop;
  }

  /** A signpost beside a door, Portal, or exit, naming where it leads (Requirement 39.3). */
  signpost(zoneId: string, i: number, j: number, label: string): void {
    this.prop({ kind: "sign", i, j, label, signpost: zoneId });
  }

  /** A table made of one segment per tile, joined by connect masks, with seats around it. */
  table(
    id: string,
    i0: number,
    j0: number,
    w: number,
    d: number,
    seats: { i: number; j: number; facing: Facing }[],
    zone: { label: string; topic?: string },
    variant = 0,
  ): void {
    for (let j = j0; j < j0 + d; j++) {
      for (let i = i0; i < i0 + w; i++) {
        let connect = 0;
        if (i > i0) connect |= 1;
        if (i < i0 + w - 1) connect |= 2;
        if (j > j0) connect |= 4;
        if (j < j0 + d - 1) connect |= 8;
        this.prop({ kind: "table", i, j, connect, variant });
      }
    }
    for (const s of seats) this.prop({ kind: "chair", i: s.i, j: s.j, facing: s.facing, variant });
    const minI = Math.min(i0, ...seats.map((s) => s.i));
    const minJ = Math.min(j0, ...seats.map((s) => s.j));
    const maxI = Math.max(i0 + w - 1, ...seats.map((s) => s.i));
    const maxJ = Math.max(j0 + d - 1, ...seats.map((s) => s.j));
    this.zones.push({
      id,
      kind: "table",
      i: minI,
      j: minJ,
      w: maxI - minI + 1,
      d: maxJ - minJ + 1,
      label: zone.label,
      topic: zone.topic,
      seats: seats.map((s) => ({ x: s.i + 0.5, y: s.j + 0.5, facing: s.facing })),
    });
  }

  zone(z: Zone): void {
    this.zones.push(z);
  }

  build(meta: {
    id: string;
    kind: AreaKind;
    name: string;
    theme: Theme;
    spawn: { x: number; y: number };
    arrivals?: Record<string, { x: number; y: number }>;
    slabDepth?: number;
  }): AreaLayout {
    return {
      id: meta.id,
      kind: meta.kind,
      name: meta.name,
      theme: meta.theme,
      w: this.w,
      h: this.h,
      floor: this.floor,
      solid: this.solid,
      wallH: this.wallH,
      backWalls: this.backWalls,
      props: this.props,
      zones: this.zones,
      rooms: this.rooms,
      spawn: meta.spawn,
      arrivals: meta.arrivals ?? {},
      slabDepth: meta.slabDepth ?? 20,
    };
  }
}
