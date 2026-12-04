import type { KeeperView } from "@reporealm/shared";

/** The Keeper panel's words without React (Requirement 50). */
export function keeperWords(v: KeeperView): { ask: string; note: string } {
  const ask = v.locked ? "Ask the Keeper for GitHub access" : "Ask the Keeper";
  if (!v.keeper) return { ask, note: v.locked ? "This repository has no Keeper. Ask a Realm admin for access on GitHub." : "Nobody keeps this Crypt yet." };
  if (v.mine) return { ask, note: "You keep this Crypt: people ask you about it. It doesn't change what you or anyone can open." };
  if (!v.canAsk) return { ask, note: `${v.keeper.name} can't be reached right now.` };
  return { ask, note: v.locked ? "They'll get a card. Access itself is given on GitHub." : "They'll get a card and can let you come over." };
}
