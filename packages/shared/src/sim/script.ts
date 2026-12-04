import { SCRIPTED_GHOST } from "../demo/data.ts";
import type { CharacterEntity } from "../entities.ts";
import type { RealmSim, SimPlayer } from "./realm.ts";

/** The Demo_Realm's scripted moments, played by the guided tour's "Show me" buttons (Requirement 62). */
export const DEMO_STEPS = [
  { title: "Save a broken test", hint: "A Ghost rises and its Room goes dark" },
  { title: "Claim it and push the fix", hint: "The Ghost is banished, torches light up" },
  { title: "Open a failing pull request", hint: "The Merge Lich seals the Vault" },
  { title: "Fix the PR's tests", hint: "Each passing test hits the Lich" },
  { title: "Summon your Familiar", hint: "Approve its test run in the world" },
  { title: "Walk into the Tavern", hint: "One door, chance encounters, high-fives" },
  { title: "Roll the Dice in the Forest", hint: "Pick up a small open bug" },
  { title: "Open the Realm Map", hint: "Tab: every place, what haunts it, one click to go" },
  { title: "Ask to join a teammate", hint: "Nothing moves until Juno says yes" },
  { title: "Answer a Meet", hint: "Mira's card arrives: Y sits you at the Table" },
] as const;

const WEB = "hollowmere-web";
const WEB_CRYPT = `crypt:${WEB}`;

/**
 * Play one demo moment for a Player, through the same paths real events take: scripted
 * Test_Runs and pull request runs, travel, and the Familiar.
 */
export function runDemoStep(sim: RealmSim, p: SimPlayer, step: number): void {
  const chat = (from: string, body: string) => sim.notify(p.id, { kind: "chat", channel: p.channel, from, body, tone: "system" });
  const me = () => sim.area(p.areaId).entities.get(p.id) as CharacterEntity | undefined;

  const ensureCrypt = (): boolean => {
    if (p.areaId === WEB_CRYPT) return true;
    return sim.travel(p, { kind: "crypt", id: WEB });
  };

  const goRoom = (roomId: string) => {
    const layout = sim.area(p.areaId).layout;
    const room = layout.rooms.find((r) => r.id === roomId);
    if (!room) return;
    for (let k = 0; k < room.w * room.d; k++) {
      const i = room.i + 1 + (k % (room.w - 2));
      const j = room.j + room.d - 2 - Math.floor(k / (room.w - 2));
      if (layout.solid[j * layout.w + i] === 0) {
        sim.blink(p, i + 0.5, j + 0.5);
        return;
      }
    }
  };

  const g = SCRIPTED_GHOST;
  switch (step) {
    case 0:
      if (!ensureCrypt()) return;
      goRoom("src/lib");
      sim.after(0.6, () => {
        sim.ingestTestRun({ repo: g.repo, testFiles: [g.testFile], results: [{ testId: g.testId, testFile: g.testFile, status: "fail", message: g.message }] });
        chat("Kiro hook", "Saved src/lib/brew.test.ts → pnpm rr test --changed (1 failing)");
      });
      return;
    case 1: {
      if (!ensureCrypt()) return;
      const id = `ghost:${g.repo}:${g.testId}`;
      if (!sim.area(WEB_CRYPT).entities.has(id)) {
        sim.notify(p.id, { kind: "toast", text: "Run step 1 first to raise the Ghost.", icon: "ghost" });
        return;
      }
      goRoom("src/lib");
      sim.claim(p, id);
      sim.after(1.6, () => {
        sim.ingestTestRun({ repo: g.repo, testFiles: [g.testFile], results: [{ testId: g.testId, testFile: g.testFile, status: "pass" }] });
        chat("Kiro hook", "Saved src/lib/brew.ts → pnpm rr test --changed (all passing)");
      });
      return;
    }
    case 2: {
      if (!ensureCrypt()) return;
      const lich = sim.summonLich();
      sim.blink(p, lich.x - 1, lich.y + 2.4);
      return;
    }
    case 3: {
      if (!ensureCrypt()) return;
      const lich = sim.lich;
      if (!lich) {
        sim.notify(p.id, { kind: "toast", text: "No Merge Lich right now. Run step 3 to open a failing PR.", icon: "lich" });
        return;
      }
      const m = me();
      if (m && Math.hypot(m.x - lich.x, m.y - lich.y) > 5) sim.blink(p, lich.x - 1, lich.y + 2.4);
      const fixed = Math.min(2, lich.failing.length);
      sim.ingestPrRun(lich.failing.slice(fixed), p.id);
      chat("CI", `PR #${lich.pr}: ${Math.max(0, lich.failing.length)} failing after the latest push.`);
      return;
    }
    case 4: {
      if (!ensureCrypt()) return;
      const ghost = [...sim.area(WEB_CRYPT).entities.values()].find((e) => e.kind === "ghost" && (!e.claimant || e.claimant === p.id));
      if (ghost) sim.blink(p, ghost.x - 1.6, ghost.y + 1.6);
      sim.after(0.4, () => p.familiar.summon(ghost?.id));
      return;
    }
    case 5: {
      if (p.areaId !== `hall:${p.guild}`) sim.travel(p, { kind: "hall", id: "home" }, { arrival: "from:tavern" });
      sim.blink(p, 3, 4.5);
      const door = sim.area(p.areaId).layout.zones.find((z) => z.id === "hall-tavern-door");
      if (door) sim.after(0.3, () => sim.notify(p.id, { kind: "walkTo", x: door.i + 0.5, y: door.j + 1 }));
      return;
    }
    case 6:
      if (!p.areaId.startsWith("forest:")) sim.travel(p, { kind: "forest", id: "home" });
      sim.after(0.6, () => sim.notify(p.id, { kind: "panel", panel: "bounty" }));
      return;
    case 7:
      sim.notify(p.id, { kind: "panel", panel: "map" });
      return;
    case 8:
      sim.cards.join(p, "juno");
      return;
    case 9:
      sim.cards.castMeet(p, "mira", { kind: "table", zoneId: "table-5" });
      return;
  }
}
