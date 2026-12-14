import type { Layout } from './layout.js';
import { namesWithGates } from './terminals.js';

// Whether an airport's layout is good enough to serve: the same rules for
// every airport, worked out from OpenStreetMap's data as normalized
// (normalize.ts). A layout that isn't is kept as checked, with why, and
// never served (docs/airport-layouts.md, "Good enough"). A plain function
// (verdict.spec.ts), which `cli layouts check` prints too.

/** The fewest gates with a ref a usable layout has. */
const MIN_GATES = 10;
/** The least share of its gates that must be in (or near) a terminal. */
const MIN_PLACED = 0.7;

export interface Verdict {
  usable: boolean;
  /** Why not, in words; null when usable. */
  why: string | null;
  gates: number;
  /** Gates in (or near) a terminal. */
  placed: number;
}

/**
 * Usable when it has at least 10 gates with a ref, at least 70% of them in
 * or near a terminal, and at least one terminal with gates. Why not: every
 * rule it fails, in order.
 */
export function verdictOf(layout: Layout): Verdict {
  const gates = layout.gates.length;
  const placed = layout.gates.filter((gate) => gate.terminal !== null).length;
  const share = gates === 0 ? 0 : placed / gates;
  const terminalNames = new Set(layout.terminals.flatMap((area) => area.name ?? []));
  const withGates = [...namesWithGates(layout)].filter((name) => terminalNames.has(name));
  const failures = [
    gates < MIN_GATES ? `${String(gates)} gate(s) with a ref, under ${String(MIN_GATES)}` : null,
    gates > 0 && share < MIN_PLACED
      ? `${String(Math.round(share * 100))}% of gates in a terminal, under ${String(MIN_PLACED * 100)}%`
      : null,
    withGates.length === 0 ? 'no terminal has gates' : null,
  ].filter((failure) => failure !== null);
  return {
    usable: failures.length === 0,
    why: failures.length === 0 ? null : failures.join('; '),
    gates,
    placed,
  };
}
