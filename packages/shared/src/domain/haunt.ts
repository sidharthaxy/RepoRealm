/** Room health: 0 = clean (torches lit), 1 = fully haunted (dark and foggy). Pure. */
export function roomHaunt(counts: { ghosts: number; gremlins: number; spikes: number }): number {
  return Math.min(1, (counts.ghosts + counts.gremlins + counts.spikes) / 4);
}
