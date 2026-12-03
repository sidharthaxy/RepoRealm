import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CONFIG } from "../src/config.ts";
import { applyPullFact, applyReview, applySuite, creaturesAt, EMPTY_CREATURES, type CreatureFacts, type PullFactEvent, type ReviewEvent, type SuiteEvent } from "../src/domain/creatures.ts";
import { generateCryptLayout } from "../src/layout/crypt.ts";
import { drawnCreatures } from "../src/layout/haunts.ts";

/**
 * Property 19: Creatures follow GitHub facts exactly.
 * Validates: Requirements 43.1, 43.2, 43.3, 43.6
 */

const T0 = 1_800_000_000_000;
const H = 3_600_000;
const time = fc.integer({ min: 0, max: 200 }).map((h) => T0 + h * H);

type Ev = { k: "pull"; e: PullFactEvent } | { k: "review"; e: ReviewEvent } | { k: "suite"; e: SuiteEvent };

const author = fc.constantFrom("ada", "bo", "dependabot[bot]", "renovate[bot]", "other[bot]");
/** A pull request's life: one author, opened once, then changes at later, distinct moments. */
const pull = fc
  .record({
    number: fc.integer({ min: 1, max: 6 }),
    author,
    createdAt: time,
    steps: fc.uniqueArray(fc.record({ after: fc.integer({ min: 0, max: 150 }), open: fc.boolean(), draft: fc.boolean(), ready: fc.boolean() }), { selector: (s) => s.after, minLength: 1, maxLength: 5 }),
  })
  .map(({ number, author: a, createdAt, steps }) =>
    steps.map((s): Ev => ({ k: "pull", e: { number, title: `PR ${number}`, url: `u/${number}`, author: a, open: s.open, draft: s.ready ? false : s.draft, createdAt, updatedAt: createdAt + s.after * H, ...(s.ready ? { markedReady: true } : {}) } })),
  );
const pulls = fc.uniqueArray(pull, { selector: (p) => (p[0] as Extract<Ev, { k: "pull" }>).e.number, maxLength: 5 }).map((p) => p.flat());
const reviews = fc.array(fc.record({ number: fc.integer({ min: 1, max: 6 }), submittedAt: time }).map((e): Ev => ({ k: "review", e })), { maxLength: 5 });
const suites = fc.uniqueArray(fc.record({ id: fc.integer({ min: 1, max: 99 }), at: time, conclusion: fc.constantFrom("success", "failure", "timed_out", "startup_failure", "cancelled", "neutral", "skipped") }), { selector: (s) => s.id, maxLength: 5 }).map((xs) => xs.map((e): Ev => ({ k: "suite", e })));
const events = fc.tuple(pulls, reviews, suites).map(([p, r, s]) => [...p, ...r, ...s]);
/** The events, then the same ones shuffled with some repeated. */
const deliveries = events.chain((es) => fc.record({ es: fc.constant(es), shuffled: fc.tuple(fc.shuffledSubarray(es, { minLength: es.length }), fc.subarray(es)).chain(([a, b]) => fc.shuffledSubarray([...a, ...b], { minLength: a.length + b.length })) }));

const apply = (es: Ev[]): CreatureFacts => es.reduce((s, x) => (x.k === "pull" ? applyPullFact(s, x.e) : x.k === "review" ? applyReview(s, x.e) : applySuite(s, x.e)), EMPTY_CREATURES);

/** From the requirements, written independently of the reducers. */
function oracle(es: Ev[], now: number) {
  const prs = [...new Set(es.flatMap((x) => (x.k === "pull" ? [x.e.number] : [])))].sort((a, b) => a - b);
  const horsemen: number[] = [];
  const mummies: number[] = [];
  for (const n of prs) {
    const mine = es.flatMap((x) => (x.k === "pull" && x.e.number === n ? [x.e] : [])).sort((a, b) => a.updatedAt - b.updatedAt);
    const last = mine.at(-1)!;
    if (!last.open) continue;
    if (last.author === "dependabot[bot]" || last.author === "renovate[bot]") mummies.push(n);
    const ready = Math.max(last.createdAt, ...mine.filter((m) => m.markedReady).map((m) => m.updatedAt));
    // Not a draft, ready for the whole period, and not reviewed since it was last ready.
    const reviewed = es.some((x) => x.k === "review" && x.e.number === n && x.e.submittedAt >= ready);
    if (!last.draft && now - ready >= CONFIG.reviewPeriodMs && !reviewed) horsemen.push(n);
  }
  const verdicts = es.flatMap((x) => (x.k === "suite" && ["success", "failure", "timed_out", "startup_failure"].includes(x.e.conclusion) ? [x.e] : [])).sort((a, b) => a.at - b.at || a.id - b.id);
  return { horsemen, mummies, banshee: verdicts.length > 0 && verdicts.at(-1)!.conclusion !== "success" };
}

describe("Property 19: creatures", () => {
  it("exist exactly when GitHub's facts say so, whatever order (and how often) events arrive", () => {
    fc.assert(
      fc.property(deliveries, fc.integer({ min: 0, max: 400 }), ({ es, shuffled }, h) => {
        const now = T0 + h * H;
        const c = creaturesAt(apply(shuffled), now);
        expect({ horsemen: c.horsemen.map((x) => x.pr), mummies: c.mummies.map((x) => x.pr), banshee: c.banshee }).toEqual(oracle(es, now));
        expect(creaturesAt(apply(es), now)).toEqual(c);
      }),
      { numRuns: 500 },
    );
  });

  it("applying an event again changes nothing", () => {
    fc.assert(
      fc.property(deliveries, ({ shuffled }) => {
        const s = apply(shuffled);
        expect(apply([...shuffled, ...shuffled])).toEqual(s);
      }),
    );
  });

  it("draws at most three in a Room and one Horseman in a Hall", () => {
    const layout = generateCryptLayout({ repo: "r", files: ["src/a.ts", "lib/b.ts", "x.ts"].map((path) => ({ path, bytes: 4000, lastModified: T0 })), at: T0 });
    const ref = (pr: number) => ({ repo: "r", pr, title: "t", url: "" });
    fc.assert(
      fc.property(fc.uniqueArray(fc.integer({ min: 1, max: 99 }), { maxLength: 12 }), fc.boolean(), fc.double({ min: 0, max: 1000, noNaN: true }), (prs, banshee, t) => {
        const all = { horsemen: prs.map(ref), mummies: prs.map(ref), banshee };
        const drawn = drawnCreatures(layout, all, t);
        expect(drawn.length).toBe(Math.min(CONFIG.creaturesPerRoomMax, prs.length + (banshee ? 1 : 0)));
        expect(drawnCreatures({ ...layout, kind: "hall" }, all, t).length).toBe(Math.min(CONFIG.horsemenPerHallMax, prs.length));
      }),
    );
  });
});
