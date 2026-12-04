import type { CardKind, JoinCard } from "@reporealm/shared";

/** The Join_Card queue and words without React (Requirement 42). */

/** A new card joins the end of the queue; one sent again (a reconnect) keeps its place. */
export function addCard(queue: readonly JoinCard[], card: JoinCard): JoinCard[] {
  const k = queue.findIndex((c) => c.id === card.id);
  return k < 0 ? [...queue, card] : queue.map((c, i) => (i === k ? card : c));
}

export function removeCard(queue: readonly JoinCard[], id: string): JoinCard[] {
  return queue.filter((c) => c.id !== id);
}

/** The line saying what kind of request it is. */
const TITLE: Record<CardKind, string> = { invite: "Invite", flare: "Signal Flare", knock: "Knock at your door", join: "Request to join you", meet: "Meet", call: "Private call" };

export function cardWords(c: JoinCard): { title: string; text: string; yes: string; no: string } {
  const text: Record<CardKind, string> = {
    invite: `${c.fromName} invites you to join them ${c.place}.`,
    flare: `${c.fromName} needs a hand ${c.place}.`,
    knock: `${c.fromName} is ${c.place} and would like to come in.`,
    join: c.about ? `${c.fromName} asks you, the Keeper of ${c.about.repo}, ${c.about.access ? "about GitHub access" : "for a hand"}. May they join you ${c.place}?` : `${c.fromName} would like to join you ${c.place}.`,
    meet: `${c.fromName} is gathering people ${c.place}.`,
    call: `${c.fromName} would like to talk with you privately. Only the two of you will hear each other.`,
  };
  return { title: c.about ? (c.about.access ? "Asks for GitHub access" : "Asks the Keeper") : TITLE[c.kind], text: text[c.kind], yes: c.kind === "call" ? "Talk" : "Accept", no: "Not now" };
}

/** Y and N answer the card on screen, unless a permission prompt needs them or the Player is typing. */
export function cardKey(key: string, queue: readonly JoinCard[], permissionOpen: boolean, modifier: boolean): { card: JoinCard; accept: boolean } | null {
  const card = queue[0];
  if (!card || permissionOpen || modifier || (key !== "y" && key !== "n")) return null;
  return { card, accept: key === "y" };
}
