/**
 * The guided tour (Requirement 62): a spotlight and an arrow on one thing at a time, a short
 * explanation, and Back, Next, and Skip. It replaces the Demo guide panel. Steps with `demo`
 * play one of the Demo_Realm's scripted moments, so they are for Guests in the Demo_Realm only.
 */

export type TourTarget = { hud: string } | { world: "self" | "board" | "ghost" | "lich" | "familiar" } | null;

export interface TourStep {
  title: string;
  text: string;
  target: TourTarget;
  /** A Demo_Realm moment (`DEMO_STEPS` index) played by "Show me". */
  demo?: number;
  /** After "Show me", the arrow moves here. */
  after?: TourTarget;
}

export const TOUR: readonly TourStep[] = [
  { title: "Welcome to RepoRealm", text: "Your team's GitHub, turned into a world you can walk around. This short tour shows you how it works. Skip it any time.", target: null },
  { title: "This is you", text: "Click the floor to walk there, or use W A S D. Drag or scroll to look around; pinch, or the + and − buttons, to zoom.", target: { world: "self" } },
  { title: "Doors have name boards", text: "Every door and Portal says where it goes. Click a board to go straight there.", target: { world: "board" } },
  { title: "The Realm Map", text: "Every place, what haunts it, and who's there. One click to travel. Tab opens it too.", target: { hud: "map" } },
  { title: "A failing test raises a Ghost", text: "When a test fails, a Ghost appears in the Crypt room where that code lives, and the room goes dark.", target: { world: "self" }, demo: 0, after: { world: "ghost" } },
  { title: "Fix it, banish it", text: "Claim the Ghost and push a fix: it's banished and the torches light up again.", target: { world: "ghost" }, demo: 1, after: { world: "self" } },
  { title: "A failing pull request", text: "The Merge Lich seals the Vault until the pull request's tests pass.", target: { world: "self" }, demo: 2, after: { world: "lich" } },
  { title: "Every passing test hits the Lich", text: "Fix the pull request's tests one by one and watch it fall.", target: { world: "lich" }, demo: 3, after: { world: "self" } },
  { title: "Your Familiar is Kiro", text: "Press F to summon it: Kiro working on this repository, shown in the world. You approve what it runs.", target: { hud: "F" }, demo: 4, after: { world: "familiar" } },
  { title: "The Haunted Tavern", text: "Where everyone meets: chance encounters, high-fives, and Tables to sit at.", target: { world: "board" }, demo: 5, after: { world: "self" } },
  { title: "Ask to join someone", text: "From the map or their card. Nothing moves until they say yes.", target: { hud: "T" }, demo: 8 },
  { title: "Meets", text: "Gather up to 8 people at a Table, a Crypt room, or a War Room. Invitations arrive as cards.", target: { hud: "Meet" }, demo: 9 },
  { title: "Your Portal", text: "Your roles, teams, and what you manage: admins and project managers run the company from here.", target: { hud: "Portal" } },
  { title: "Chat", text: "Press Enter to talk to everyone in the same room.", target: { hud: "chat" } },
  { title: "You're all set", text: "Explore on your own. Take this tour again from Settings.", target: null },
];

/** The steps for this viewer: the scripted moments only for a Guest in the Demo_Realm. */
export const tourFor = (guestInDemo: boolean): TourStep[] => TOUR.filter((s) => guestInDemo || s.demo === undefined);

export const TOUR_DONE_KEY = "reporealm.tourDone";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Where the bubble goes: below its target when there is room, else above, with the arrow on
 * the side that faces the target and pointing at its middle; centred when there is no target.
 */
export function placeBubble(t: Rect | null, vw: number, vh: number, bw: number, bh: number): { x: number; y: number; arrow: "up" | "down" | null; ax: number } {
  const M = 8;
  const GAP = 22;
  if (!t) return { x: Math.round((vw - bw) / 2), y: Math.round((vh - bh) / 2), arrow: null, ax: 0 };
  const below = t.y + t.h + GAP;
  const fitsBelow = below + bh <= vh - M;
  const y = fitsBelow ? below : Math.max(M, t.y - GAP - bh);
  const x = Math.min(Math.max(M, t.x + t.w / 2 - bw / 2), Math.max(M, vw - bw - M));
  const ax = Math.min(Math.max(18, t.x + t.w / 2 - x), bw - 18);
  return { x: Math.round(x), y: Math.round(y), arrow: fitsBelow ? "up" : "down", ax: Math.round(ax) };
}
