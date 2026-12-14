import { matchGate } from './gates.js';
import type { Layout } from './layout.js';
import { matchTerminal, namesWithGates } from './terminals.js';

// How a flight end's gate or terminal fares on its airport's layout, as the
// match counts keep it (match-counter.service.ts, `cli layouts matches`):
// the matcher's outcome, and, for one it couldn't place, the value's shape,
// never the value itself. Plain functions (matches.spec.ts).

/** What's counted: a gate, a terminal, or a usual terminal (at its look). */
export type MatchField = 'gate' | 'terminal' | 'usual-terminal';

export interface Outcome {
  field: MatchField;
  /** The matcher's: EXACT, SPLIT, STAND for a gate; EXACT, NUMBERED, CONTAINS, GATE for a terminal; else none. */
  outcome: string;
  /** For none, the value's shape (shapeOf); '' otherwise. */
  shape: string;
}

/** A value's shape: each digit 9, each letter A, anything else as it is ("A-12" → "A-99", "T1" → "A9"). */
export const shapeOf = (value: string): string =>
  value
    .trim()
    .replaceAll(/\p{Nd}/gu, '9')
    .replaceAll(/\p{L}/gu, 'A');

const none = (field: MatchField, value: string): Outcome => ({
  field,
  outcome: 'none',
  shape: shapeOf(value),
});

/** The names of the layout's terminals with gates, as terminalPlace matches against. */
const terminalNames = (layout: Layout): string[] => {
  const withGates = namesWithGates(layout);
  return [...new Set(layout.terminals.flatMap((area) => area.name ?? []))].filter((name) =>
    withGates.has(name),
  );
};

/** A gate's outcome. */
export function gateOutcome(layout: Layout, gate: string): Outcome {
  const place = matchGate(layout, gate);
  return place === null ? none('gate', gate) : { field: 'gate', outcome: place.match, shape: '' };
}

/** A terminal's outcome, with the end's gate (if any) for GATE, as terminalPlace has it. */
export function terminalOutcome(
  layout: Layout,
  terminal: string,
  gate: string | null,
  field: MatchField = 'terminal',
): Outcome {
  const gateTerminal = gate === null ? null : (matchGate(layout, gate)?.terminal ?? null);
  const place = matchTerminal(terminalNames(layout), terminal, gateTerminal);
  return place === null ? none(field, terminal) : { field, outcome: place.match, shape: '' };
}
