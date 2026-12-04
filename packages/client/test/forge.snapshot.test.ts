import { createHash } from "node:crypto";
import { generateHallLayout, generateTavernLayout, type AreaLayout, type ClassName, type Facing, type FamiliarPose, type Pose, type Prop, type PropKind, type View } from "@reporealm/shared";
import { describe, expect, it } from "vitest";
import { drawCharacter, lookFor, POSE_FRAMES } from "../src/forge/characters.ts";
import { moonShaft, spikeTrap, wisp } from "../src/forge/fx.ts";
import { surroundTile } from "../src/forge/surroundings.ts";
import { bakeBackdrop, BAKED_PROPS } from "../src/forge/ground.ts";
import { propArt } from "../src/forge/index.ts";
import { banshee, horseman, HORSEMAN_FRAMES, mummy } from "../src/forge/haunts.ts";
import { bat, creature, familiar, ghost, gremlin, lich, witchFlying } from "../src/forge/monsters.ts";
import type { PixelBuffer } from "../src/forge/pixel.ts";
import { fireplace, sconce } from "../src/forge/props/tavern.ts";

/**
 * Task 7.6: snapshot hashes of the Sprite Forge's pixel buffers for every prop, every Class
 * in every pose and view, and every monster pose (Requirement 22.1). The art is drawn in
 * code, so a hash change means the drawing changed: review the sprite, then run
 * `pnpm vitest run --project client -u` to accept it.
 */

/** sha256 of the raw RGBA bytes, with the size and anchor so a shifted sprite also shows. */
function hashBuf(buf: PixelBuffer, ax = 0, ay = 0, mayBeEmpty = false): string {
  if (!mayBeEmpty) expect(buf.data.some((c) => c >>> 24 > 0), "sprite has no visible pixels").toBe(true);
  const bytes = Buffer.from(buf.data.buffer, buf.data.byteOffset, buf.data.byteLength);
  return `${buf.w}x${buf.h}@${ax},${ay} ${createHash("sha256").update(bytes).digest("hex")}`;
}

const hashArt = (a: { buf: PixelBuffer; ax: number; ay: number }) => hashBuf(a.buf, a.ax, a.ay);

/** Hash every case twice to catch hidden randomness or shared mutable state. */
function hashAll(cases: Record<string, () => string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, make] of Object.entries(cases)) {
    out[k] = make();
    expect(make(), `${k} is not deterministic`).toBe(out[k]);
  }
  return out;
}

/* ---------- Props ---------- */

const FACINGS: Facing[] = ["+i", "-i", "+j", "-j"];
const range = (n: number) => [...Array(n).keys()];

function layoutWith(props: Prop[], theme: AreaLayout["theme"] = "tavern"): AreaLayout {
  return { id: "test", kind: "tavern", name: "Test", theme, w: 8, h: 8, floor: [], solid: [], wallH: [], backWalls: [], props, zones: [], rooms: [], spawn: { x: 0, y: 0 }, arrivals: {}, slabDepth: 0 };
}

interface PropCase {
  label: string;
  prop: Omit<Prop, "id" | "kind" | "i" | "j">;
  state?: { lit?: boolean; open?: boolean };
  /** Stand it on a table or counter on the same tile (surface height). */
  on?: "table" | "counter";
  theme?: AreaLayout["theme"];
}

const variants = (n: number): PropCase[] => range(n).map((v) => ({ label: `v${v}`, prop: { variant: v } }));
const facings = (extra: Omit<Prop, "id" | "kind" | "i" | "j"> = {}, tag = ""): PropCase[] => FACINGS.map((f) => ({ label: `${f}${tag}`, prop: { ...extra, facing: f } }));
const lit = (base: PropCase[]): PropCase[] => base.flatMap((c) => [true, false].map((l) => ({ ...c, label: `${c.label}${l ? "" : ":unlit"}`, state: { ...c.state, lit: l } })));
const one: PropCase[] = [{ label: "default", prop: {} }];

/** Every prop kind, with every variant, facing, connection, and state propArt draws differently. */
const PROP_CASES: Record<Exclude<PropKind, "rug" | "fireplace" | "sconce">, PropCase[]> = {
  table: range(16).flatMap((connect) => [0, 1].map((v) => ({ label: `c${connect}:v${v}`, prop: { connect, variant: v } }))),
  chair: [0, 1].flatMap((v) => facings({ variant: v }, `:v${v}`)),
  stool: one,
  counter: range(16).map((connect) => ({ label: `c${connect}`, prop: { connect } })),
  barrel: variants(3),
  crate: variants(3),
  candle: [{ label: "floor", prop: {} }, { label: "on-table", prop: {}, on: "table" }, { label: "on-counter", prop: {}, on: "counter" }],
  food: [...variants(8).map((c) => ({ ...c, on: "table" as const })), { label: "v0:on-counter", prop: { variant: 0 }, on: "counter" }],
  cauldron: one,
  firewood: one,
  sign: [{ label: "post", prop: {} }],
  waystone: one,
  board: one,
  torch: lit(facings()),
  pillar: one,
  grave: variants(3),
  bones: variants(3),
  cobweb: variants(2),
  chest: [false, true].map((open) => ({ label: open ? "open" : "closed", prop: {}, state: { open } })),
  vault: [false, true].map((open) => ({ label: open ? "open" : "closed", prop: {}, state: { open } })),
  brazier: one,
  campfire: [{ label: "tavern", prop: {} }, { label: "forest-with-pot", prop: {}, theme: "forest" }],
  tree: variants(4),
  pine: variants(4),
  deadtree: variants(4),
  bush: variants(3),
  rock: variants(3),
  mushroom: variants(3),
  pumpkin: [...lit(variants(6)), { label: "v3:on-table", prop: { variant: 3 }, on: "table" }],
  fence: [0, 1].flatMap((v) => facings({ variant: v }, `:v${v}`)),
  hut: lit(variants(3)),
  lantern: lit(one),
  log: facings(),
  rope: facings(),
  candelabra: one,
  bench: one,
  plant: one,
  archway: variants(2),
  broom: one,
  crier: one,
  scarecrow: one,
};

function propHash(kind: PropKind, c: PropCase): string {
  const p: Prop = { id: `${kind}-1`, kind, i: 3, j: 2, ...c.prop };
  const props = [p];
  if (c.on) props.unshift({ id: "under", kind: c.on, i: 3, j: 2 });
  const art = propArt(p, layoutWith(props, c.theme), c.state);
  expect(art, `${kind} ${c.label} has no art`).not.toBeNull();
  return hashArt(art!);
}

describe("Sprite Forge props", () => {
  for (const [kind, cases] of Object.entries(PROP_CASES) as [PropKind, PropCase[]][]) {
    it(kind, () => {
      expect(new Set(cases.map((c) => c.label)).size).toBe(cases.length);
      expect(hashAll(Object.fromEntries(cases.map((c) => [c.label, () => propHash(kind, c)])))).toMatchSnapshot();
    });
  }

  it("leaves baked props and wall signs to the backdrop", () => {
    for (const kind of BAKED_PROPS) expect(propArt({ id: "x", kind, i: 1, j: 1 }, layoutWith([]))).toBeNull();
    expect(propArt({ id: "x", kind: "sign", i: 1, j: 1, facing: "+j" }, layoutWith([]))).toBeNull();
  });

  it("fireplace", () => {
    expect(hashAll({ default: () => hashArt(fireplace()) })).toMatchSnapshot();
  });

  it("sconce", () => {
    expect(hashAll(Object.fromEntries(FACINGS.map((f) => [f, () => hashArt(sconce(f))])))).toMatchSnapshot();
  });

  // Rugs (and the fireplace and sconces in place) are baked into the floor backdrop.
  it("baked backdrops: Tavern and Guild Hall", () => {
    const tavern = generateTavernLayout("snapshot");
    const hall = generateHallLayout({ guildId: "web", guildName: "Web", color: "#4aa0ff", crypts: [{ repo: "spellbook", color: "#4aa0ff" }] });
    for (const l of [tavern, hall]) expect(l.props.some((p) => p.kind === "rug")).toBe(true);
    const bake = (l: AreaLayout) => () => {
      const b = bakeBackdrop(l);
      return [hashBuf(b.buf, b.ox, b.oy), ...b.overlays.flatMap((o) => o.frames.map((f) => hashBuf(f, o.x, o.y, true)))].join(" | ");
    };
    expect(hashAll({ tavern: bake(tavern), hall: bake(hall) })).toMatchSnapshot();
  });
});

/* ---------- Classes ---------- */

const CLASSES: ClassName[] = ["ghost-hunter", "illusionist", "warlock", "artificer", "bard", "oracle"];
const POSES = Object.keys(POSE_FRAMES) as Pose[];
const VIEWS: View[] = ["front", "back"];

function poseCases(look: ReturnType<typeof lookFor>): Record<string, () => string> {
  const cases: Record<string, () => string> = {};
  for (const view of VIEWS) for (const pose of POSES) for (const f of range(POSE_FRAMES[pose])) cases[`${view}:${pose}:${f}`] = () => hashBuf(drawCharacter(look, view, pose, f));
  return cases;
}

describe("Sprite Forge Classes", () => {
  it("covers every pose", () => {
    expect(POSES).toEqual(["idle", "walk", "sit", "cast", "cheer", "wave"]);
  });

  for (const cls of CLASSES) {
    it(cls, () => {
      expect(hashAll(poseCases(lookFor({ cls, seed: "snapshot" })))).toMatchSnapshot();
    });
  }

  it("each Class looks different in every pose", () => {
    const all = CLASSES.map((cls) => hashAll(poseCases(lookFor({ cls, seed: "snapshot" }))));
    for (const key of Object.keys(all[0]!)) expect(new Set(all.map((h) => h[key])).size, key).toBe(CLASSES.length);
  });

  it("named characters", () => {
    const presets = ["hero", "barkeep", "hazel", "morwen"] as const;
    expect(hashAll(Object.fromEntries(presets.map((preset) => [preset, () => hashBuf(drawCharacter(lookFor({ preset, cls: "bard", seed: preset }), "front", "idle", 0))])))).toMatchSnapshot();
  });
});

/* ---------- Monsters ---------- */

const FAMILIAR_POSES: FamiliarPose[] = ["idle", "ask", "study", "cast", "attack"];

describe("Sprite Forge monsters", () => {
  const frames = (n: number, draw: (f: number) => { buf: PixelBuffer; ax: number; ay: number }) => Object.fromEntries(range(n).map((f) => [`f${f}`, () => hashArt(draw(f))]));

  it("ghost", () => expect(hashAll(frames(4, ghost))).toMatchSnapshot());
  it("gremlin", () => expect(hashAll(frames(2, gremlin))).toMatchSnapshot());
  it("horseman", () => expect(hashAll(frames(HORSEMAN_FRAMES, horseman))).toMatchSnapshot());
  it("moonlight", () => expect(hashAll({ z40: () => hashArt(moonShaft(40)) })).toMatchSnapshot());
  it("wisp", () => expect(hashAll(frames(4, wisp))).toMatchSnapshot());
  it("banshee", () => expect(hashAll(frames(4, banshee))).toMatchSnapshot());
  it("mummy", () => expect(hashAll(frames(2, mummy))).toMatchSnapshot());
  it("lich", () => expect(hashAll(frames(2, lich))).toMatchSnapshot());
  it("familiar", () => {
    const cases: Record<string, () => string> = {};
    for (const pose of FAMILIAR_POSES) for (const f of range(3)) cases[`${pose}:f${f}`] = () => hashArt(familiar(f, pose));
    expect(hashAll(cases)).toMatchSnapshot();
  });
  it("creature", () => {
    const cases: Record<string, () => string> = {};
    for (const size of ["S", "M", "L"] as const) for (const f of range(2)) cases[`${size}:f${f}`] = () => hashArt(creature(size, f));
    expect(hashAll(cases)).toMatchSnapshot();
  });
  it("witch", () => expect(hashAll(frames(2, witchFlying))).toMatchSnapshot());
  it("bat", () => expect(hashAll(frames(2, bat))).toMatchSnapshot());
  it("spike trap", () => expect(hashAll(frames(3, spikeTrap))).toMatchSnapshot());
});

describe("Sprite Forge surroundings (Requirement 54)", () => {
  const THEMES = ["tavern", "hall", "crypt", "forest", "warroom"] as const;

  it("a ground tile per theme, and lava only around a Crypt", () => {
    expect(hashAll(Object.fromEntries(THEMES.map((t) => [t, () => hashBuf(surroundTile(t).ground)])))).toMatchSnapshot();
    expect(hashAll({ crypt: () => hashBuf(surroundTile("crypt").lava!) })).toMatchSnapshot();
    for (const t of THEMES) if (t !== "crypt") expect(surroundTile(t).lava).toBeNull();
  });

  it("is opaque everywhere and wraps without a seam", () => {
    for (const t of THEMES) {
      const { ground } = surroundTile(t);
      expect(ground.data.every((c) => c >>> 24 === 255), t).toBe(true);
      // Neighbouring pixels across the wrap differ about as often as anywhere else.
      const differ = (a: number, b: number) => (a === b ? 0 : 1);
      let across = 0;
      let inside = 0;
      for (let y = 0; y < ground.h; y++) {
        across += differ(ground.get(ground.w - 1, y), ground.get(0, y));
        inside += differ(ground.get(ground.w / 2 - 1, y), ground.get(ground.w / 2, y));
      }
      expect(across, t).toBeLessThanOrEqual(inside * 1.6 + 8);
    }
  });
});
