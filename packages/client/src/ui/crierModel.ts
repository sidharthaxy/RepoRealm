import type { Digest } from "@reporealm/shared";
import type { IconName } from "../forge/ui.ts";

/** The Town Crier's lines without React (Requirement 46.1): only what there is to say. */
export interface CrierLine {
  icon: IconName;
  text: string;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function pair(icon: IconName, up: number, upWord: string, down: number, downWord: string, one: string, many: string): CrierLine[] {
  if (up + down === 0) return [];
  const parts = [...(up ? [`${count(up, one, many)} ${upWord}`] : []), ...(down ? [`${up ? down : count(down, one, many)} ${downWord}`] : [])];
  return [{ icon, text: `${parts.join(", ")}.` }];
}

export function crierLines(d: Digest): CrierLine[] {
  const here = [...(d.horsemen ? [count(d.horsemen, "Headless Horseman", "Headless Horsemen")] : []), ...(d.mummies ? [count(d.mummies, "Mummy", "Mummies")] : []), ...(d.banshees ? [count(d.banshees, "Banshee", "Banshees")] : [])];
  return [
    ...pair("ghost", d.ghostsRisen, "rose", d.ghostsBanished, "banished", "Ghost", "Ghosts"),
    ...pair("gremlin", d.gremlinsOpened, "came in", d.gremlinsClosed, "sent off", "Gremlin", "Gremlins"),
    ...pair("lich", d.lichesSummoned, "summoned", d.lichesDefeated, "defeated", "Merge Lich", "Merge Liches"),
    ...(here.length ? [{ icon: "creature" as const, text: `Here now: ${here.join(", ")}.` }] : []),
  ];
}
