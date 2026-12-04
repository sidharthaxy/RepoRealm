import type { VoicePeer } from "@reporealm/shared";

/**
 * Proximity voice decisions that need no browser (Requirement 25), kept apart so they can be
 * unit-tested: who makes the offer, how loud a peer plays, and what changed in the peer list.
 */

/** The lower id makes the offer, so two peers never both offer at once (no glare). */
export function makesOffer(selfId: string, peerId: string): boolean {
  return selfId < peerId;
}

/**
 * The GainNode value for a peer: the simulation's gain (1 at a Table, falling with distance)
 * times this browser's voice volume, clamped to [0, 1]. Anything not a number is silence.
 */
export function nodeGain(simGain: number, volume = 1): number {
  const g = simGain * volume;
  return Number.isFinite(g) ? Math.max(0, Math.min(1, g)) : 0;
}

/** Whether the microphone track should send: never while muted or in a Sealed_Chamber (Requirement 25.3). */
export function micLive(muted: boolean, sealed: boolean): boolean {
  return !muted && !sealed;
}

/** The voice state the simulation should show over this Player's head. */
export function voiceState(joined: boolean, muted: boolean): "off" | "on" | "muted" {
  return !joined ? "off" : muted ? "muted" : "on";
}

/** Peers to connect, to hang up, and whose volume to set, going from `current` to `next`. */
export function diffPeers(current: Iterable<string>, next: readonly VoicePeer[]): { add: VoicePeer[]; remove: string[]; keep: VoicePeer[] } {
  const have = new Set(current);
  const want = new Set(next.map((p) => p.id));
  return {
    add: next.filter((p) => !have.has(p.id)),
    remove: [...have].filter((id) => !want.has(id)),
    keep: next.filter((p) => have.has(p.id)),
  };
}

/** Speaking detection threshold: RMS of the time-domain signal (samples −1…1). */
export const SPEAKING_RMS = 0.02;
/** How long the speaking mark stays after the level drops, so it doesn't flicker between words (ms). */
export const SPEAKING_HOLD_MS = 350;

/** RMS level of byte time-domain samples (128 is silence), as an AnalyserNode gives them. */
export function rmsOf(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let k = 0; k < samples.length; k++) {
    const v = (samples[k]! - 128) / 128;
    sum += v * v;
  }
  return Math.sqrt(sum / samples.length);
}

/** Whether someone counts as speaking: loud enough now, or loud within the hold time. */
export function isSpeaking(rms: number, now: number, lastLoudAt: number): boolean {
  return rms >= SPEAKING_RMS || now - lastLoudAt < SPEAKING_HOLD_MS;
}

/** A friendly reason a microphone couldn't be opened (getUserMedia's error names). */
export function micErrorMessage(err: unknown): { status: "denied" | "error"; message: string } {
  const name = (err as { name?: string } | null)?.name ?? "";
  if (name === "NotAllowedError" || name === "SecurityError") return { status: "denied", message: "Microphone access was blocked. Allow it in the browser's site settings, then Join voice again." };
  if (name === "NotFoundError" || name === "OverconstrainedError") return { status: "error", message: "No microphone was found. Plug one in or pick another in Settings → Voice." };
  if (name === "NotReadableError") return { status: "error", message: "The microphone is busy in another app." };
  if (name === "Insecure") return { status: "error", message: "Voice needs a secure (https) page." };
  return { status: "error", message: "Couldn't start voice. Try again in a moment." };
}

/** What the Room voice switch says (Requirement 66): On hears and speaks, Off does neither. */
export function roomVoiceHint(on: boolean, callWith?: string | null): string {
  if (!on) return "Off: you can't hear or be heard. Turn on to talk with the people near you.";
  return callWith ? `On: in a private call with ${callWith}. Turn off to hang up and close voice.` : "On: you hear the people near you, and they hear you. Turn off to close voice both ways.";
}
