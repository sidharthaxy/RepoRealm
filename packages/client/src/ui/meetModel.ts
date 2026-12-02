import { CONFIG, type ClientAction, type SpotRef } from "@reporealm/shared";

/** The Meet picker's logic without React (Requirement 41.1). */

/** Pick or drop a person; a full Meet takes no more. */
export function togglePerson(picked: readonly string[], id: string): string[] {
  if (picked.includes(id)) return picked.filter((x) => x !== id);
  return picked.length >= CONFIG.meetMaxPeople ? [...picked] : [...picked, id];
}

export function meetAction(spot: SpotRef | null, picked: readonly string[]): ClientAction | null {
  return spot && picked.length > 0 ? { type: "meet", spot, people: [...picked] } : null;
}

export function spotKey(s: SpotRef): string {
  return s.kind === "table" ? `table:${s.zoneId}` : s.kind === "warroom" ? `warroom:${s.id}` : `room:${s.repo}:${s.room}`;
}
