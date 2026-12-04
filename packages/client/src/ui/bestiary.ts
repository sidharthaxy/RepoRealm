import { spikeTrap, wisp } from "../forge/fx.ts";
import { banshee, horseman, mummy } from "../forge/haunts.ts";
import { creature, familiar, ghost, gremlin, lich } from "../forge/monsters.ts";
import type { PixelBuffer } from "../forge/pixel.ts";

/** The Bestiary (Requirement 45.4): everything that haunts the world, and what it means in code. */
export interface Beast {
  id: string;
  name: string;
  means: string;
  draw: () => PixelBuffer;
}

export const BESTIARY: readonly Beast[] = [
  { id: "ghost", name: "Ghost", means: "A failing test. A passing run banishes it.", draw: () => ghost(0).buf },
  { id: "gremlin", name: "Gremlin", means: "An open issue. It leaves when the issue is closed.", draw: () => gremlin(0).buf },
  { id: "spike", name: "Spike Trap", means: "Lint errors in a file. Fix and save to retract them.", draw: () => spikeTrap(2).buf },
  { id: "lich", name: "Merge Lich", means: "A pull request with failing tests; its HP is how many.", draw: () => lich(0).buf },
  { id: "horseman", name: "Headless Horseman", means: "A pull request with no review for 3 days, in its Crypt. A review sends it away.", draw: () => horseman(0).buf },
  { id: "mummy", name: "Mummy", means: "An open dependency update from Dependabot or Renovate, in its Crypt.", draw: () => mummy(0).buf },
  { id: "banshee", name: "Banshee", means: "The latest checks on main failed. It wails by its Crypt's Vault.", draw: () => banshee(0).buf },
  { id: "creature", name: "Forest Creature", means: "An open bug or ghost anyone in the Guild can pick up.", draw: () => creature("M", 0).buf },
  { id: "wisp", name: "Will-o'-Wisp", means: "Shows the way to what you claimed or whom you agreed to meet.", draw: () => wisp(0).buf },
  { id: "familiar", name: "Familiar", means: "A teammate's Kiro agent at work. It never changes an enemy.", draw: () => familiar(0, "idle").buf },
];
