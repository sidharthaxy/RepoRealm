/**
 * What E does next to someone, pure so it can be tested: a Tavern resident talks; next to a
 * signed-in teammate, E asks them for a private call (Requirement 65) when you can call, else it
 * opens their card.
 */
export type PersonAction = "talk" | "call" | "card";

export function personAction(e: { kind: string; guild?: string }, v: { allowed: boolean; inCall: boolean }): PersonAction {
  if (e.kind === "npc" && e.guild === "resident") return "talk";
  return e.kind === "player" && v.allowed && !v.inCall ? "call" : "card";
}

export function personPrompt(name: string, a: PersonAction): string {
  return a === "call" ? `Call ${name} privately` : a === "talk" ? `Talk to ${name}` : `See ${name}'s card`;
}
