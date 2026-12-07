// TEST-PLAN.md's invariants I1–I7 as checks over a flight's answers in time
// order: what holds for any flight, the mock's or FlightAware's. The mock's
// spec (invariants.spec.ts) walks every scenario a minute at a time through
// them; `cli conformance` (conformance.ts) walks FlightAware's real answers,
// where a break is an edge case the mock doesn't make (TEST-PLAN.md, level 6).
//
// Each check is a plain function over the steps and says where it doesn't
// hold. Each reads AeroAPI's fields as optional: a stored record may not
// have them all.

/** What the invariants read of an AeroAPI flight record. */
export interface Answer {
  status?: string | null;
  cancelled?: boolean | null;
  progress_percent?: number | null;
  departure_delay?: number | null;
  arrival_delay?: number | null;
  scheduled_out?: string | null;
  scheduled_in?: string | null;
  estimated_out?: string | null;
  estimated_off?: string | null;
  estimated_on?: string | null;
  estimated_in?: string | null;
  actual_out?: string | null;
  actual_off?: string | null;
  actual_on?: string | null;
  actual_in?: string | null;
}

/** The answer at an instant: the flight's record first, a diversion's second after it. */
export interface Step {
  now: number;
  answers: Answer[];
}

/** Where an invariant didn't hold: the step's instant and what was wrong. */
export interface Broken {
  now: number;
  detail: string;
}

type InvariantId = 'I1' | 'I2' | 'I3' | 'I4' | 'I5' | 'I6' | 'I7';

export interface Invariant {
  id: InvariantId;
  /** The rule in words (TEST-PLAN.md). */
  says: string;
  check: (steps: Step[], landing?: number) => Broken[];
}

const MINUTE = 60_000;
const ACTUALS = ['actual_out', 'actual_off', 'actual_on', 'actual_in'] as const;
const known = <T>(value: T | null | undefined): value is T => value !== null && value !== undefined;
const ms = (value: string | null | undefined) =>
  value === null || value === undefined ? null : Date.parse(value);

/** How far along a status is, for I1; the end states (cancelled, diverted) are 9. */
function rankOf(status: string): number {
  const order = ['Scheduled', 'Taxiing', 'En Route', 'Landed', 'Arrived'];
  const index = order.findIndex((prefix) => status.startsWith(prefix));
  return index === -1 ? 9 : index;
}

/** Whether a flight may go from one status to another as time moves forward. */
export function allowedTransition(from: string, to: string): boolean {
  const [a, b] = [rankOf(from), rankOf(to)];
  if (a === 9) {
    return from === to;
  }
  if (b === 9) {
    // Cancelled before take-off; diverted in the air.
    return to === 'Cancelled' ? a <= 1 : a <= 2;
  }
  return b >= a;
}

/** I1: a status change the graph doesn't allow. */
export function backwardMoves(steps: Step[]): Broken[] {
  return steps.flatMap((step, index) => {
    const before = steps[index - 1]?.answers[0]?.status;
    const now = step.answers[0]?.status;
    if (before === undefined || before === null || now === undefined || now === null) {
      return [];
    }
    return before === now || allowedTransition(before, now)
      ? []
      : [{ now: step.now, detail: `${before} → ${now}` }];
  });
}

/** I2, I3: an actual time changed or forgotten, set before it happened, or out of order. */
export function actualsBroken(steps: Step[]): Broken[] {
  const seen = new Map<string, string>();
  const broken: Broken[] = [];
  for (const { now, answers } of steps) {
    const [answer] = answers;
    if (answer === undefined) {
      continue;
    }
    for (const field of ACTUALS) {
      const value = answer[field] ?? null;
      const earlier = seen.get(field);
      if (earlier !== undefined && value !== earlier) {
        broken.push({ now, detail: `${field} ${earlier} → ${String(value)}` });
      }
      if (value !== null) {
        seen.set(field, value);
        const at = Date.parse(value);
        if (Number.isNaN(at) || at > now) {
          broken.push({ now, detail: `${field} ${value} is in the future` });
        }
      }
    }
    const times = ACTUALS.map((field) => ms(answer[field])).filter((value) => value !== null);
    if (JSON.stringify(times) !== JSON.stringify(times.toSorted((a, b) => a - b))) {
      broken.push({ now, detail: 'actual times out of order' });
    }
  }
  return broken;
}

/** I4: an estimate that isn't the actual once it's known. */
export function estimatesOff(steps: Step[]): Broken[] {
  return steps.flatMap(({ now, answers: [answer] }) => {
    const off: Broken[] = [];
    if (answer === undefined) {
      return off;
    }
    const { actual_off: actualOff, actual_on: actualOn } = answer;
    if (known(actualOff) && answer.estimated_off !== actualOff) {
      off.push({ now, detail: `estimated_off ${String(answer.estimated_off)}` });
    }
    if (known(actualOn) && answer.estimated_on !== actualOn) {
      off.push({ now, detail: `estimated_on ${String(answer.estimated_on)}` });
    }
    return off;
  });
}

/** I5: progress off the ground before take-off, short of 100 after landing, or going back. */
export function progressWrong(steps: Step[]): Broken[] {
  const wrong: Broken[] = [];
  let last = 0;
  for (const { now, answers } of steps) {
    const [answer] = answers;
    const progress = answer?.progress_percent;
    if (answer === undefined || progress === null || progress === undefined) {
      continue;
    }
    // On the ground before off, then in the air, then landed.
    let fits = progress === 0;
    if (known(answer.actual_off)) {
      fits = known(answer.actual_on) ? progress === 100 : progress >= 0 && progress <= 99;
    }
    if (!fits || progress < (answer.cancelled === true ? 0 : last)) {
      wrong.push({ now, detail: `progress ${progress} (was ${last})` });
    }
    last = progress;
  }
  return wrong;
}

/**
 * I6: a landing estimate more than 2 minutes out in the last 10 before
 * landing: at `landing` when given (the mock's plan), else the last answer's
 * actual_on.
 */
export function landingFar(steps: Step[], landing?: number): Broken[] {
  const on = landing ?? ms(steps.at(-1)?.answers[0]?.actual_on);
  if (on === null) {
    return [];
  }
  return steps.flatMap(({ now, answers: [answer] }) => {
    if (answer === undefined || answer.cancelled === true || now < on - 10 * MINUTE || now >= on) {
      return [];
    }
    const off = Math.abs((ms(answer.estimated_on) ?? 0) - on);
    return off <= 2 * MINUTE
      ? []
      : [{ now, detail: `estimated_on ${String(answer.estimated_on)}` }];
  });
}

/** I7: a delay that isn't the time it's from less the scheduled one (records without delays are skipped). */
export function delaysWrong(steps: Step[]): Broken[] {
  return steps.flatMap(({ now, answers }) =>
    answers.flatMap((answer) => {
      const { departure_delay: departure, arrival_delay: arrival } = answer;
      if (!known(departure) || !known(arrival)) {
        return [];
      }
      const out = ms(answer.actual_out ?? answer.estimated_out) ?? 0;
      const arrive = ms(answer.actual_in ?? answer.estimated_in) ?? 0;
      const departs = out - (ms(answer.scheduled_out) ?? 0);
      const arrives = arrive - (ms(answer.scheduled_in) ?? 0);
      return departure * 1000 === departs && arrival * 1000 === arrives
        ? []
        : [{ now, detail: `delays ${departure}/${arrival} s` }];
    }),
  );
}

/** Whether any answer has the delays I7 reads: the stored records don't keep them. */
export const hasDelays = (steps: Step[]): boolean =>
  steps.some(({ answers }) =>
    answers.some((answer) => known(answer.departure_delay) && known(answer.arrival_delay)),
  );

export const INVARIANTS: Invariant[] = [
  { id: 'I1', says: 'status moves forward along the graph only', check: backwardMoves },
  {
    id: 'I2',
    says: 'an actual time is never changed or forgotten, set early, or out of order (I2, I3)',
    check: actualsBroken,
  },
  { id: 'I4', says: 'the estimate is the actual once it’s known', check: estimatesOff },
  {
    id: 'I5',
    says: 'progress is 0 on the ground, 100 from landing, and never goes back',
    check: progressWrong,
  },
  {
    id: 'I6',
    says: 'the landing estimate is within 2 minutes in the last 10',
    check: landingFar,
  },
  { id: 'I7', says: 'delays match the times they’re from', check: delaysWrong },
];
