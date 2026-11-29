import { hex, ramp } from "./color.ts";

/** Material ramps, dark → light. Mirrors design/art-direction.md section 4. */
export const P = {
  ink: hex("#1a1220"),
  glint: hex("#fff6d8"),
  void: hex("#0b0a10"),

  warmStone: ramp("#3b302c", "#5a4a40", "#7d6a5a", "#a08a72", "#c2ab8c", "#dcc8a6"),
  coldStone: ramp("#151824", "#232838", "#343b50", "#4a536b", "#636e88", "#8590a8"),
  wood: ramp("#2a1810", "#4a2a18", "#6b3e22", "#8c5530", "#ad6f40", "#c98e58"),
  darkWood: ramp("#1c100a", "#2e1a10", "#45281a", "#5e3824", "#77492e"),
  plaster: ramp("#6e604f", "#8a7a68", "#b8a68c", "#d6c6a8", "#e8dcc0"),
  crimson: ramp("#3a1018", "#6a1c22", "#922a2a", "#b8443a", "#d86a4a"),
  violet: ramp("#1e1430", "#3a2456", "#5a3a82", "#7e58ae", "#a884d4"),
  grass: ramp("#0f1a12", "#1a2c18", "#26401f", "#355628", "#4a6e30", "#62883c"),
  leaf: ramp("#0e1c14", "#173222", "#21472c", "#2f5f34", "#457a3a", "#62963f", "#86b04a"),
  autumn: ramp("#2a1208", "#5a2410", "#8c3a14", "#c05a1a", "#e08a2a", "#f4b648"),
  dirt: ramp("#241a12", "#3a2a1c", "#52402a", "#6a5434", "#846a42", "#9e8452"),
  thatch: ramp("#3e2a12", "#6b4a1e", "#8f6a2c", "#b28a3c", "#cfa850", "#e6c56a"),
  fire: ramp("#7a1e0e", "#c8401a", "#f07a22", "#ffb444", "#ffe28a", "#fff6d0"),
  ghost: ramp("#2a4a5a", "#5a8a9a", "#9ad0d8", "#d8f4f4", "#ffffff"),
  gremlin: ramp("#14240f", "#2e4e1e", "#4a7a2a", "#6ea23a", "#9ccb52"),
  bone: ramp("#3a3328", "#6a604e", "#a29678", "#cdc2a2", "#ece2c8"),
  soulfire: ramp("#0e2a5a", "#1a5aa8", "#3aa0f0", "#9ae4ff", "#e8faff"),
  /** Mana pips (XP progress). */
  mana: ramp("#14205a", "#2a5ad0", "#4aa0ff", "#9ad8ff", "#e8faff"),
  /** Kiro purple (#9046ff at index 3), used for the Familiar and everything agent-related. */
  kiro: ramp("#1e0a4a", "#3e1a8a", "#6a2fd8", "#9046ff", "#b88aff", "#e2d2ff"),
  /** The Kiro ghost's body: white with lavender shading. */
  kiroBody: ramp("#a68cf0", "#c9b8ff", "#e4dcff", "#ffffff"),
  iron: ramp("#14141c", "#262632", "#3c3c4c", "#5a5a6e", "#8484a0", "#b4b4cc"),
  gold: ramp("#4a2a08", "#8a5a10", "#c88a1a", "#e8b83a", "#ffe27a", "#fff6c8"),
  brass: ramp("#3a2a10", "#6a4a1a", "#a07a2a", "#d0a848", "#f0d47a"),
  glass: ramp("#0e1430", "#1a2850", "#2a4478", "#4a6ea8", "#8ab0d8", "#d0e4f4"),
  paper: ramp("#6e5236", "#a8875a", "#cdb07a", "#e8d5a8", "#f4e6c0"),
  green: ramp("#0e2a14", "#1e4a22", "#2e7a32", "#4aa848", "#86d46a"),
  blue: ramp("#101a3a", "#1e3466", "#2e5a9a", "#4a86c8", "#8abce8"),
  teal: ramp("#0e2a2a", "#1a4a46", "#2a7a6a", "#4aaa8a", "#7ad4b0"),
  pumpkin: ramp("#4a1a08", "#8a3410", "#c85a18", "#f08a2a", "#ffb850"),
  moss: ramp("#141e10", "#22341a", "#344a22", "#4a6230"),
  snow: ramp("#8a9ab8", "#c0cce0", "#eef2fa"),
} as const;

export type MaterialRamp = keyof typeof P;
