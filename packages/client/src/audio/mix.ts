/** Pure volume math for music and effects (no audio APIs, so it is unit-tested in Node). */

/** Loops crossfade over this many seconds on each change of track. */
export const CROSSFADE_S = 1.5;
/** Stingers lower the loop by 60 % while they play. */
export const DUCK_LEVEL = 0.4;
export const DUCK_ATTACK_S = 0.15;
export const DUCK_RELEASE_S = 0.6;
/** Only the first seconds of a stinger are used. */
export const STINGER_MAX_S = 4;
/** Tiles from a lit hearth or campfire at which its crackle fades out. */
export const HEARTH_RADIUS = 7;

export const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** Move `level` toward `target` at a rate that covers 0..1 in `seconds`. */
export function approach(level: number, target: number, dt: number, seconds: number): number {
  if (seconds <= 0) return target;
  const step = Math.max(0, dt) / seconds;
  return level < target ? Math.min(target, level + step) : Math.max(target, level - step);
}

/** A channel's gain from its slider and the mute switch. */
export function channelGain(volume: number, muted: boolean): number {
  return muted ? 0 : clamp01(volume);
}

/** The duck multiplier to aim for at `now` when stingers play until `duckUntil` (both seconds). */
export function duckTarget(now: number, duckUntil: number): number {
  return now < duckUntil ? DUCK_LEVEL : 1;
}

/** Step the duck multiplier: fast down under a stinger, slower back up. */
export function stepDuck(duck: number, target: number, dt: number): number {
  return approach(duck, target, dt, target < duck ? DUCK_ATTACK_S : DUCK_RELEASE_S);
}

/** A loop's gain: slider × mute × crossfade level × duck. */
export function loopGain(musicVolume: number, muted: boolean, fade: number, duck: number): number {
  return channelGain(musicVolume, muted) * clamp01(fade) * clamp01(duck);
}

/** How long a stinger plays (and ducks the loop): its length, at most 4 s. */
export function stingerSeconds(duration: number): number {
  return duration > 0 && Number.isFinite(duration) ? Math.min(STINGER_MAX_S, duration) : STINGER_MAX_S;
}

/** Hearth crackle loudness at `distance` tiles from the nearest lit fire (0 beyond the radius). */
export function hearthGain(distance: number): number {
  if (!Number.isFinite(distance) || distance >= HEARTH_RADIUS) return 0;
  const k = 1 - Math.max(0, distance) / HEARTH_RADIUS;
  return k * k;
}
