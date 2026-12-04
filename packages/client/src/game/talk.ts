/**
 * What E does next to someone (Requirement 63), pure so it can be tested: a Tavern resident
 * talks; next to a teammate, E starts voice when there is voice to start, else opens their card.
 */
export type PersonAction = "talk" | "voice" | "card";

export function personAction(e: { kind: string; guild?: string }, v: { allowed: boolean; off: boolean }): PersonAction {
  if (e.kind === "npc" && e.guild === "resident") return "talk";
  return e.kind === "player" && v.allowed && v.off ? "voice" : "card";
}

export function personPrompt(name: string, a: PersonAction): string {
  return a === "voice" ? `Talk to ${name} (voice)` : a === "talk" ? `Talk to ${name}` : `See ${name}'s card`;
}
