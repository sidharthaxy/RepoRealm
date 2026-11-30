import { readFileSync } from "node:fs";
import { RealmSim } from "@reporealm/shared";
import { describe, expect, it } from "vitest";
import { runSteps, STEP, type Command } from "../src/runtime/gameLoop.ts";
import { MAX_CLIENT_COMMANDS, RealmRuntime, type Scheduler } from "../src/runtime/RealmRuntime.ts";

const SOURCE = readFileSync(new URL("../src/runtime/gameLoop.ts", import.meta.url), "utf8");
/** The code without comments, so documentation that mentions "sockets" doesn't count. */
const CODE = SOURCE.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

describe("Game_Loop (architecture rule 1)", () => {
  it("imports nothing but the shared package", () => {
    const specifiers = [...SOURCE.matchAll(/(?:import|export)[^"']*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|require\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
    expect(specifiers.length).toBeGreaterThan(0);
    for (const s of specifiers) expect(s, `gameLoop.ts imports ${s}`).toBe("@reporealm/shared");
  });

  it("does no I/O: no fetch, files, sockets, database, timers, or logging", () => {
    for (const banned of [/\bfetch\s*\(/, /\bprisma\b/i, /\bnode:/, /\bsocket/i, /\bsetTimeout\b|\bsetInterval\b/, /\bconsole\./, /\bprocess\./, /\bDate\.now\b/]) {
      expect(CODE, `found ${banned}`).not.toMatch(banned);
    }
  });

  it("advances in fixed steps, carries the remainder, and caps a long stall", () => {
    const sim = new RealmSim({ rng: () => 0.5 });
    const inbox: Command[] = [];
    let carry = runSteps(sim, inbox, 0, STEP * 2.5);
    expect(sim.time).toBeCloseTo(STEP * 2, 9);
    expect(carry).toBeCloseTo(STEP * 0.5, 9);
    // Half a step more completes the third step.
    carry = runSteps(sim, inbox, carry, STEP * 0.5);
    expect(sim.time).toBeCloseTo(STEP * 3, 9);
    // A 10 s stall (laptop asleep) advances at most 0.25 s.
    const before = sim.time;
    runSteps(sim, inbox, 0, 10);
    expect(sim.time - before).toBeLessThanOrEqual(0.25 + 1e-9);
  });

  it("applies queued commands in arrival order, once", () => {
    const sim = new RealmSim({ rng: () => 0.5 });
    sim.join({ id: "p", name: "P", guild: "frontend", isGuest: true, appearance: { cls: "bard", seed: "p" } });
    sim.drain();
    const inbox: Command[] = [
      { kind: "act", playerId: "p", action: { type: "chat", body: "one" } },
      { kind: "act", playerId: "p", action: { type: "chat", body: "two" } },
    ];
    runSteps(sim, inbox, 0, STEP);
    expect(inbox).toHaveLength(0);
    const chats = sim.drain().flatMap((m) => ((m.to === "player" || m.to === "area") && m.notify.kind === "chat" && m.notify.from === "P" ? [m.notify.body] : []));
    expect(chats).toEqual(["one", "two"]);
  });
});

describe("RealmRuntime command inbox", () => {
  it("holds at most MAX_CLIENT_COMMANDS client commands between steps, and always keeps WorldCommands", () => {
    let t = 0;
    const scheduler: Scheduler = { now: () => t, every: () => () => undefined, later: () => () => undefined };
    const rt = new RealmRuntime(scheduler);
    rt.start();
    for (let k = 0; k < MAX_CLIENT_COMMANDS + 500; k++) rt.input("p", { seq: k, x: 1, y: 1, fence: 0 });
    for (let k = 0; k < 100; k++) rt.act("p", { type: "stand" });
    expect(rt.pending).toBe(MAX_CLIENT_COMMANDS);
    // A WorldCommand carries state that is already persisted: never dropped.
    let applied = false;
    rt.command(() => void (applied = true));
    expect(rt.pending).toBe(MAX_CLIENT_COMMANDS + 1);
    t += STEP;
    rt.loop();
    expect(applied).toBe(true);
    expect(rt.pending).toBe(0);
    // After a step, clients have room again.
    rt.act("p", { type: "stand" });
    expect(rt.pending).toBe(1);
    rt.stop();
  });
});
