import { alternateFor, type Airport } from './airports.js';
import type { Announcement, Physical } from './model.js';
import { type Rng, rngFrom } from './rng.js';
import { minutes } from './time.js';

// Scenarios: how a flight goes. Each makes a plan from the schedule: the
// physical times (with jitter, from the seed; without, exactly as
// scheduled) and the announcements, each at the instant the data source hears it.

export const SCENARIOS = {
  'on-time': 'Leaves and arrives as scheduled (give or take, with jitter).',
  delayed:
    'Two delays announced before departure: +25 min at S − 90 min, +20 min more at S − 35 min.',
  'late-delay': 'Nothing said until 5 minutes after it should have left; then +30 min.',
  early: 'Pushes back 5 minutes early and flies 20 minutes faster than scheduled.',
  'gate-change':
    'Departure gate changes at S − 45 min; arrival gate changes halfway through the flight.',
  cancelled: 'Cancelled at S − 2 h; never leaves.',
  diverted:
    'Diverts at 60% of the flight to the nearest other airport, landing there 30 minutes later.',
  'runway-only': 'FlightAware sees only take-off and landing: no gate out or in.',
} as const;

export type Scenario = keyof typeof SCENARIOS;

export const isScenario = (name: string): name is Scenario => Object.hasOwn(SCENARIOS, name);

/** How often each turns up on a timetable line with no scenario of its own. */
const RANDOM: readonly (readonly [Scenario, number])[] = [
  ['on-time', 62],
  ['delayed', 14],
  ['early', 8],
  ['gate-change', 6],
  ['late-delay', 5],
  ['cancelled', 3],
  ['diverted', 1],
  ['runway-only', 1],
];

export interface Schedule {
  faFlightId: string;
  scheduledOut: number;
  scheduledOff: number;
  scheduledOn: number;
  scheduledIn: number;
  origin: Airport;
  destination: Airport;
}

export interface Plan {
  scenario: Scenario;
  physical: Physical;
  announcements: Announcement[];
  gates: Gates;
}

interface Gates {
  terminalOrigin: string | null;
  gateOrigin: string | null;
  terminalDestination: string | null;
  gateDestination: string | null;
  baggageClaim: string | null;
}

/**
 * A gate in one of an airport's terminals: one it really has, where it lists
 * them (airports.ts's `gates`: JFK's), else a letter and a number. One draw
 * either way.
 */
function gateIn(airport: Airport, terminal: string | null, rng: Rng): string {
  const real = terminal === null ? undefined : airport.gates?.[terminal];
  if (real !== undefined && real.length > 0) {
    return real[rng.int(0, real.length - 1)] ?? '';
  }
  const letter = terminal === null ? '' : (airport.terminals[terminal] ?? '');
  return `${letter}${String(rng.int(1, 60))}`;
}

/** A gate at an airport: one of its terminals, and a gate in it. */
function gateAt(airport: Airport, rng: Rng): { terminal: string; gate: string } {
  const terminals = Object.keys(airport.terminals);
  // An airport with no terminals listed: terminal 1, gates with no letter.
  const terminal = terminals[rng.int(0, terminals.length - 1)] ?? '1';
  return { terminal, gate: gateIn(airport, terminal, rng) };
}

/** Another gate in the same terminal. */
function otherGate(
  airport: Airport,
  terminal: string | null,
  gate: string | null,
  rng: Rng,
): string {
  for (;;) {
    const next = gateIn(airport, terminal, rng);
    if (next !== gate) {
      return next;
    }
  }
}

function gatesFor(schedule: Schedule, rng: Rng): Gates {
  const out = gateAt(schedule.origin, rng);
  const inn = gateAt(schedule.destination, rng);
  return {
    terminalOrigin: out.terminal,
    gateOrigin: out.gate,
    terminalDestination: inn.terminal,
    gateDestination: inn.gate,
    baggageClaim: String(rng.int(1, 12)),
  };
}

const at = (base: number, offsetMinutes: number) => base + minutes(offsetMinutes);

/** The scheduled minutes from one instant to another. */
const minutesFrom = (from: number, to: number) => (to - from) / 60_000;

/** How the flight really goes before its scenario has its say: as scheduled, give or take with jitter. */
function physicalFor(schedule: Schedule, jitter: boolean, rng: Rng): Physical {
  const taxiOut = minutesFrom(schedule.scheduledOut, schedule.scheduledOff);
  const air = minutesFrom(schedule.scheduledOff, schedule.scheduledOn);
  const taxiIn = minutesFrom(schedule.scheduledOn, schedule.scheduledIn);
  return jitter
    ? {
        pushback: rng.int(-3, 8),
        taxiOut: Math.max(5, taxiOut + rng.int(-3, 8)),
        air: Math.max(20, air + rng.int(-15, 5)),
        taxiIn: Math.max(2, taxiIn + rng.int(-3, 6)),
        estimateBias: rng.int(-10, 2),
        drift: rng.int(3, 10),
        runwayOnly: false,
        divertAir: 30,
        outSeenAfter: rng.int(30, 300),
        inSeenAfter: rng.int(30, 360),
        inEstimateError: rng.int(-8, 3),
        baggage: rng.next() < 0.8,
      }
    : {
        pushback: 0,
        taxiOut,
        air,
        taxiIn,
        estimateBias: 0,
        drift: 0,
        runwayOnly: false,
        divertAir: 30,
        outSeenAfter: 0,
        inSeenAfter: 0,
        inEstimateError: 0,
        baggage: true,
      };
}

/** A plan being made: a scenario changes its physical times and announces what the data source hears. */
interface Making {
  schedule: Schedule;
  physical: Physical;
  gates: Gates;
  jitter: boolean;
  rng: Rng;
  announce: (item: Omit<Announcement, 'source'>) => void;
}

/** Take-off, as the plan has it. */
const offOf = ({ schedule, physical }: Making) =>
  schedule.scheduledOut + minutes(physical.pushback + physical.taxiOut);

/** gate-change: the departure gate at S − 45 min, the arrival gate halfway through the flight. */
function changeGates(plan: Making): void {
  const { schedule, physical, gates, rng, announce } = plan;
  announce({
    at: at(schedule.scheduledOut, -45),
    kind: 'gate_origin',
    gate: otherGate(schedule.origin, gates.terminalOrigin, gates.gateOrigin, rng),
  });
  announce({
    at: offOf(plan) + minutes(Math.round(physical.air / 2)),
    kind: 'gate_destination',
    gate: otherGate(schedule.destination, gates.terminalDestination, gates.gateDestination, rng),
  });
}

/** diverted: at 60% of the flight, to the nearest other airport. */
function divert(plan: Making): void {
  const { schedule, physical, jitter, rng, announce } = plan;
  if (jitter) {
    physical.divertAir = rng.int(20, 45);
  }
  announce({
    at: offOf(plan) + minutes(Math.round(physical.air * 0.6)),
    kind: 'divert',
    to: alternateFor(schedule.destination, schedule.origin).icao,
  });
}

/** What a scenario does to the plan. */
function play(scenario: Scenario, plan: Making): void {
  const { schedule, physical, jitter, rng, announce } = plan;
  const S = schedule.scheduledOut;
  switch (scenario) {
    case 'delayed':
      announce({
        at: at(S, jitter ? -rng.int(80, 120) : -90),
        kind: 'delay',
        minutes: jitter ? rng.int(15, 40) : 25,
      });
      announce({
        at: at(S, jitter ? -rng.int(20, 45) : -35),
        kind: 'delay',
        minutes: jitter ? rng.int(10, 30) : 20,
      });
      break;
    case 'late-delay':
      physical.pushback = Math.max(0, physical.pushback);
      announce({ at: at(S, 5), kind: 'delay', minutes: jitter ? rng.int(20, 60) : 30 });
      break;
    case 'early':
      physical.pushback = jitter ? rng.int(-8, -3) : -5;
      physical.air =
        minutesFrom(schedule.scheduledOff, schedule.scheduledOn) - (jitter ? rng.int(12, 25) : 20);
      break;
    case 'gate-change':
      changeGates(plan);
      break;
    case 'cancelled':
      announce({ at: at(S, jitter ? -rng.int(30, 240) : -120), kind: 'cancel' });
      break;
    case 'diverted':
      divert(plan);
      break;
    case 'runway-only':
      physical.runwayOnly = true;
      break;
    case 'on-time':
      break;
  }
}

/**
 * A flight's plan from its schedule. `seed` with the flight's id makes it
 * the same every time; `jitter` off makes every number the scenario's own,
 * for tests that check exact values.
 */
export function planFor(
  schedule: Schedule,
  wanted: Scenario | 'random',
  jitter: boolean,
  seed: string,
): Plan {
  const rng = rngFrom(`${seed}|${schedule.faFlightId}`);
  const scenario = wanted === 'random' ? rng.pick(RANDOM) : wanted;
  const gates = gatesFor(schedule, rng);
  const physical = physicalFor(schedule, jitter, rng);
  const announcements: Announcement[] = [];
  const announce = (item: Omit<Announcement, 'source'>) => {
    announcements.push({ ...item, source: 'scenario' });
  };
  play(scenario, { schedule, physical, gates, jitter, rng, announce });
  return {
    scenario,
    physical,
    announcements: announcements.toSorted((a, b) => a.at - b.at),
    gates,
  };
}
