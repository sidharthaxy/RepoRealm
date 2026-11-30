import { CONFIG, type ClientAction, type InputMsg, type RealmSim } from "@reporealm/shared";

/**
 * The Game_Loop (architecture rule 1): it drains its command inbox and advances the
 * simulation in fixed steps. It does no I/O: no database, network, sockets, or files.
 * The Broadcaster turns the resulting state into messages.
 */

export type Command =
  | { kind: "input"; playerId: string; msg: InputMsg }
  | { kind: "act"; playerId: string; action: ClientAction }
  /** A WorldCommand from an event handler, pushed after its changes were persisted (rule 4). */
  | { kind: "world"; apply: (sim: RealmSim) => void };

export const STEP = 1 / CONFIG.tickHz;

/** Apply queued commands one at a time, in arrival order (the Realm's serial Event_Queue). */
export function drainInbox(sim: RealmSim, inbox: Command[]): void {
  for (const c of inbox.splice(0)) {
    if (c.kind === "input") sim.input(c.playerId, c.msg);
    else if (c.kind === "act") sim.act(c.playerId, c.action);
    else c.apply(sim);
  }
}

/** Advance by real elapsed time in fixed steps; returns the time carried to the next call. */
export function runSteps(sim: RealmSim, inbox: Command[], carry: number, elapsed: number): number {
  let acc = carry + Math.min(elapsed, 0.25);
  // The epsilon keeps rounding (e.g. 0.5 + 0.5 steps) from delaying a step by a frame.
  while (acc >= STEP - 1e-9) {
    drainInbox(sim, inbox);
    sim.tick(STEP);
    acc -= STEP;
  }
  return acc;
}
