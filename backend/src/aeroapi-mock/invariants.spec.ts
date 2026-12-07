import { newFlight } from './flights.js';
import {
  actualsBroken,
  backwardMoves,
  type Broken,
  delaysWrong,
  estimatesOff,
  landingFar,
  progressWrong,
  type Step,
} from './invariants.js';
import { recordsAt, timelineOf } from './lifecycle.js';
import { SCENARIOS } from './scenarios.js';
import { iso, MINUTE } from './time.js';

// TEST-PLAN.md, level 2: what holds for every scenario, every minute, over
// many seeds, with jitter on. The invariants are invariants.ts's checks, the
// same ones `cli conformance` runs over FlightAware's real answers (level 6);
// a test expects none to break.

const SEEDS = 50;

function walk(scenario: string, seed: string) {
  const { flight, announcements } = newFlight(
    seed,
    {
      airline: 'DAL',
      number: '9001',
      origin: 'KATL',
      destination: 'KLAX',
      departure: '2026-12-01T14:00:00Z',
      scenario,
      jitter: true,
    },
    0,
  );
  const timeline = timelineOf(flight, announcements);
  const from = flight.scheduledOut - 3 * 60 * MINUTE;
  const to = Math.max(timeline.in, timeline.divert?.in ?? 0) + 60 * MINUTE;
  const steps: Step[] = [];
  for (let now = from; now <= to; now += MINUTE) {
    steps.push({ now, answers: recordsAt(flight, announcements, now) });
  }
  // Where it lands: at the diversion's airport when it diverts.
  const landing = timeline.divert?.on ?? timeline.on;
  return { seed, flight, announcements, timeline, steps, landing };
}

type Run = ReturnType<typeof walk>;

/** Where each break happened: the run's seed and the minute. */
const where = (run: Run, broken: Broken[]) =>
  broken.map(({ now, detail }) => `${run.seed} at ${iso(new Date(now))}: ${detail}`);

describe.each(Object.keys(SCENARIOS))('%s, every minute, over 50 seeds', (scenario) => {
  const runs = Array.from({ length: SEEDS }, (_, index) => walk(scenario, `seed-${index}`));

  it('moves forward along the status graph only (I1)', () => {
    expect(runs.flatMap((run) => where(run, backwardMoves(run.steps)))).toEqual([]);
  });

  it('never changes or forgets an actual time, sets none early, and keeps their order (I2, I3)', () => {
    expect(runs.flatMap((run) => where(run, actualsBroken(run.steps)))).toEqual([]);
  });

  it('estimates the actual once it’s known (I4)', () => {
    expect(runs.flatMap((run) => where(run, estimatesOff(run.steps)))).toEqual([]);
  });

  it('keeps progress 0 on the ground, 100 from landing, and never going back (I5)', () => {
    expect(runs.flatMap((run) => where(run, progressWrong(run.steps)))).toEqual([]);
  });

  it('narrows the landing estimate to within 2 minutes in the last 10 (I6)', () => {
    expect(runs.flatMap((run) => where(run, landingFar(run.steps, run.landing)))).toEqual([]);
  });

  it('gives delays that match the times they’re from (I7)', () => {
    expect(runs.flatMap((run) => where(run, delaysWrong(run.steps)))).toEqual([]);
  });
});

describe('determinism', () => {
  it('answers the same for the same seed, flight and now (I8)', () => {
    const [a, b] = [walk('on-time', 'same'), walk('on-time', 'same')];
    expect(JSON.stringify(a.steps)).toBe(JSON.stringify(b.steps));
    const plans = new Set(
      Array.from({ length: 10 }, (_, index) =>
        JSON.stringify(walk('on-time', `other-${index}`).flight.physical),
      ),
    );
    expect(plans.size).toBeGreaterThan(1);
  });

  it('answers an earlier now with the earlier answer (I9)', () => {
    const { flight, announcements } = walk('delayed', 'rewind');
    const t = flight.scheduledOut;
    const first = JSON.stringify(recordsAt(flight, announcements, t));
    recordsAt(flight, announcements, t + 60 * MINUTE);
    expect(JSON.stringify(recordsAt(flight, announcements, t))).toBe(first);
  });
});
