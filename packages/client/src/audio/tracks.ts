/** Music files, served from repo-root `assets/audio/music/` at `/audio/music/` (see vite.config.ts). */

export const LOOP_TRACKS = ["title", "tavern", "guild-hall", "crypt", "forest", "war-room", "lich-fight", "blood-moon", "history"] as const;
export const STINGERS = ["stinger-vault-open", "stinger-banish", "stinger-lich-defeated", "stinger-level-up"] as const;

export type LoopTrack = (typeof LOOP_TRACKS)[number];
export type Stinger = (typeof STINGERS)[number];
export type TrackName = LoopTrack | Stinger;

export const MUSIC_PATH = "/audio/music/";
/** Lists the files that exist, so the Client never requests a missing one. */
export const MUSIC_MANIFEST = `${MUSIC_PATH}index.json`;

export const trackUrl = (name: TrackName): string => `${MUSIC_PATH}${name}.mp3`;

const KNOWN = new Set<string>([...LOOP_TRACKS, ...STINGERS]);

/** The known track names in a manifest body (`{ "tracks": [...] }`); anything else is ignored. */
export function parseManifest(body: unknown): TrackName[] {
  if (!body || typeof body !== "object" || !Array.isArray((body as { tracks?: unknown }).tracks)) return [];
  return (body as { tracks: unknown[] }).tracks.filter((t): t is TrackName => typeof t === "string" && KNOWN.has(t));
}
