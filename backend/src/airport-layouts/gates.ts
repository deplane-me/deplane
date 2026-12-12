import type { Layout, LayoutGate, LonLat } from './layout.js';

// A flight's gate, as FlightAware names it, found on its airport's layout
// (when answering: never stored with the layout). Plain functions (gates.spec.ts).

type GateMatch = 'EXACT' | 'SPLIT' | 'STAND';

/** Where a flight's gate is: the gate (or stand) it matched, and how. */
export interface GatePlace {
  ref: string;
  terminal: string | null;
  coordinates: LonLat;
  match: GateMatch;
}

/** A gate's or stand's ref, or a flight's gate, compared as one: trimmed, no leading "Gate ", upper case, no spaces. */
export const normalizeRef = (ref: string): string =>
  ref
    .trim()
    .replace(/^gate\s+/iu, '')
    .toUpperCase()
    .replaceAll(/\s+/gu, '');

// A ref that names a gate's lettered positions at once: 31A,B,C,D (from
// "31 A,B,C,D"), 3A-B, 6A/B.
const LETTERED = /^(?<base>.*\d)(?<first>[A-Z])(?<rest>(?:[,/][A-Z])+|-[A-Z])$/u;

/**
 * The gate names a ref stands for: itself, or, for one naming several
 * lettered positions (31A,B,C,D), each of them (31A, 31B, 31C, 31D).
 */
export function namesOf(ref: string): string[] {
  const groups = LETTERED.exec(ref)?.groups;
  if (groups === undefined) {
    return [ref];
  }
  const base = groups['base'] ?? '';
  const first = groups['first'] ?? '';
  const rest = groups['rest'] ?? '';
  let letters: string[];
  if (rest.startsWith('-')) {
    const from = first.codePointAt(0) ?? 0;
    const to = rest.codePointAt(1) ?? 0;
    letters = Array.from({ length: Math.max(0, to - from + 1) }, (_, index) =>
      String.fromCodePoint(from + index),
    );
  } else {
    letters = [first, ...rest.split(/[,/]/u).filter((letter) => letter !== '')];
  }
  // A backwards range (3B-A) stands for nothing more than itself.
  return letters.length === 0 ? [ref] : letters.map((letter) => `${base}${letter}`);
}

const placeOf = (gate: LayoutGate, ref: string, match: GateMatch): GatePlace => ({
  ref,
  terminal: gate.terminal,
  coordinates: gate.coordinates,
  match,
});

/**
 * Where a flight's gate is on the layout, in order: a gate of that ref
 * (EXACT); else a gate of that ref and one letter more, the lowest (SPLIT:
 * JFK's 31 is 31A to 31D); else a parking stand of that ref (STAND); else
 * null.
 */
export function matchGate(layout: Layout, gate: string): GatePlace | null {
  const wanted = normalizeRef(gate);
  if (wanted === '') {
    return null;
  }
  const exact =
    layout.gates.find((candidate) => candidate.ref === wanted) ??
    layout.gates.find((candidate) => namesOf(candidate.ref).includes(wanted));
  if (exact !== undefined) {
    return placeOf(exact, wanted, 'EXACT');
  }
  const split = layout.gates
    .flatMap((candidate) =>
      namesOf(candidate.ref)
        .filter((name) => name.length === wanted.length + 1 && name.startsWith(wanted))
        .filter((name) => /[A-Z]$/u.test(name))
        .map((name) => ({ candidate, name })),
    )
    .toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .at(0);
  if (split !== undefined) {
    return placeOf(split.candidate, split.name, 'SPLIT');
  }
  const stand = layout.stands.find((candidate) => candidate.ref === wanted);
  return stand === undefined ? null : placeOf(stand, wanted, 'STAND');
}
