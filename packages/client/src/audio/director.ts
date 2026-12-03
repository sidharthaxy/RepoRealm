import { useUi } from "../store/ui.ts";
import type { LoopTrack } from "./tracks.ts";

/** What the director needs to know to choose the loop. */
export interface DirectorState {
  screen: "title" | "world" | "device";
  /** Empty until the first Area snapshot arrives. */
  areaId: string;
  /** An Area kind; kinds without a track (or added later without one) are silent. */
  areaKind: string;
  /** Merge_Liches in the Player's current Area. */
  liches: number;
  /** Main is red in this Crypt: its Banshee wails (Requirement 43.3). */
  redMain: boolean;
  /** A Blood_Moon_Hunt is running for this Area's Guild. */
  hunt: boolean;
  /** The History_Slider is open. */
  replaying: boolean;
}

const AREA_TRACKS: Record<string, LoopTrack> = {
  tavern: "tavern",
  hall: "guild-hall",
  crypt: "crypt",
  forest: "forest",
  warroom: "war-room",
  "war-room": "war-room",
};

/** The loop for a state, or null for silence. Pure. */
export function pickTrack(s: DirectorState): LoopTrack | null {
  if (s.screen !== "world" || !s.areaId) return "title";
  if (s.replaying) return "history";
  // A Banshee is as tense as a Lich.
  if (s.areaKind === "crypt" && (s.liches > 0 || s.redMain)) return "lich-fight";
  if (s.areaKind === "forest" && s.hunt) return "blood-moon";
  return Object.hasOwn(AREA_TRACKS, s.areaKind) ? AREA_TRACKS[s.areaKind]! : null;
}

type Ui = ReturnType<typeof useUi.getState>;

export function directorState(u: Ui): DirectorState {
  return { screen: u.screen, areaId: u.areaId, areaKind: u.areaKind, liches: u.counts.liches, redMain: u.redMain, hunt: !!u.hunt, replaying: u.replaying };
}

export interface MusicTarget {
  playLoop(name: LoopTrack | null): void;
  setVolume(volume: number, muted: boolean): void;
}

/** Follow the store: change the loop when the chosen track changes, and apply volume at once. */
export function startDirector(music: MusicTarget): () => void {
  let track: LoopTrack | null | undefined;
  let vol = -1;
  let muted: boolean | undefined;
  const apply = (u: Ui) => {
    const st = u.settings;
    if (st.musicVolume !== vol || st.muted !== muted) {
      vol = st.musicVolume;
      muted = st.muted;
      music.setVolume(vol, muted);
    }
    const next = pickTrack(directorState(u));
    if (next !== track) {
      track = next;
      music.playLoop(next);
    }
  };
  apply(useUi.getState());
  return useUi.subscribe(apply);
}
