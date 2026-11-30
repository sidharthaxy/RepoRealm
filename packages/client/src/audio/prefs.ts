/** Audio settings kept on this device (only these three; nothing else is stored). */

export interface AudioPrefs {
  musicVolume: number;
  effectsVolume: number;
  muted: boolean;
}

export const AUDIO_PREFS_KEY = "rr.audio";
export const DEFAULT_AUDIO: AudioPrefs = { musicVolume: 0.6, effectsVolume: 0.8, muted: false };

const unit = (v: unknown, fallback: number): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1 ? v : fallback);

/** Read stored prefs; anything missing or invalid falls back to the default. */
export function parseAudioPrefs(raw: string | null): AudioPrefs {
  if (!raw) return { ...DEFAULT_AUDIO };
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_AUDIO };
  }
  if (!v || typeof v !== "object") return { ...DEFAULT_AUDIO };
  const o = v as Record<string, unknown>;
  return {
    musicVolume: unit(o.musicVolume, DEFAULT_AUDIO.musicVolume),
    effectsVolume: unit(o.effectsVolume, DEFAULT_AUDIO.effectsVolume),
    muted: typeof o.muted === "boolean" ? o.muted : DEFAULT_AUDIO.muted,
  };
}

export function pickAudioPrefs(p: AudioPrefs): AudioPrefs {
  return { musicVolume: p.musicVolume, effectsVolume: p.effectsVolume, muted: p.muted };
}

export function loadAudioPrefs(): AudioPrefs {
  try {
    return parseAudioPrefs(globalThis.localStorage?.getItem(AUDIO_PREFS_KEY) ?? null);
  } catch {
    return { ...DEFAULT_AUDIO };
  }
}

export function saveAudioPrefs(p: AudioPrefs): void {
  try {
    globalThis.localStorage?.setItem(AUDIO_PREFS_KEY, JSON.stringify(pickAudioPrefs(p)));
  } catch {
    // Storage can be full or blocked (private mode); the setting still applies for this visit.
  }
}
