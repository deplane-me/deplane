// A flight's terminal, as FlightAware names it ("4", "T4", "Terminal 4"),
// found among its airport's layout's terminal names (when answering: never
// stored with the layout). A plain function (terminals.spec.ts), beside the
// gate matcher (gates.ts).

type TerminalMatch = 'EXACT' | 'NUMBERED' | 'CONTAINS' | 'GATE';

/** The layout's name for a flight's terminal, the names of the areas that make it up, and how it was found. */
export interface TerminalPlace {
  /** The one to show: the layout's name, or "Terminal <x>" when several make it up. */
  name: string;
  /** Every layout name that makes it up (the areas to light). */
  names: string[];
  match: TerminalMatch;
}

/**
 * The names of a layout's terminals with gates: those a gate's `terminal`
 * is. The others (cargo, an FBO, a connector) are buildings, not terminals
 * a flight leaves from.
 */
export const namesWithGates = (layout: {
  gates: readonly { terminal: string | null }[];
}): Set<string> => new Set(layout.gates.flatMap((gate) => gate.terminal ?? []));

/** A name compared as one: lower case, spaces collapsed. */
const comparable = (name: string): string => name.trim().replaceAll(/\s+/gu, ' ').toLowerCase();

// A leading "Terminal", "Term" or "T", with or without a space: T4, Term 4.
const PREFIX = /^(?:terminal|term|t)\s*(?=\S)/iu;

const escaped = (text: string): string => text.replaceAll(/[.*+?^${}()|[\]\\]/gu, '\\$&');

/** The names holding "Terminal <x>" as whole words: Harvey Milk Terminal 1, Terminal A - East; not Terminal 10 for 1. */
function containing(names: readonly string[], x: string): string[] {
  const words = escaped(x).replaceAll(' ', '\\s+');
  const pattern = new RegExp(`(?:^|[^a-z0-9])terminal\\s+${words}(?=[^a-z0-9]|$)`, 'iu');
  return names.filter((name) => pattern.test(name));
}

// FlightAware's I and D at airports whose terminals are named for what they
// serve: Auckland's "I" is its International Terminal.
const KINDS: Readonly<Record<string, string>> = {
  i: 'International',
  intl: 'International',
  international: 'International',
  d: 'Domestic',
  dom: 'Domestic',
  domestic: 'Domestic',
};

/** The names holding the word a terminal's kind is (I: International), as whole words. */
function ofKind(names: readonly string[], x: string): { word: string; found: string[] } | null {
  const word = KINDS[x.toLowerCase()];
  if (word === undefined) {
    return null;
  }
  const pattern = new RegExp(`(?:^|[^a-z])${word}(?=[^a-z]|$)`, 'iu');
  return { word, found: names.filter((name) => pattern.test(name)) };
}

/** By name: EXACT, NUMBERED, then CONTAINS (Terminal <x>, else the kind I or D names); null when none. */
function byName(names: readonly string[], terminal: string): TerminalPlace | null {
  const wanted = comparable(terminal);
  const exact = names.find((name) => comparable(name) === wanted);
  if (exact !== undefined) {
    return { name: exact, names: [exact], match: 'EXACT' };
  }
  const x = terminal.trim().replaceAll(/\s+/gu, ' ').replace(PREFIX, '');
  const numbered = names.find((name) => comparable(name) === comparable(`Terminal ${x}`));
  if (numbered !== undefined) {
    return { name: numbered, names: [numbered], match: 'NUMBERED' };
  }
  const found = containing(names, x);
  const [only] = found;
  if (only !== undefined) {
    return { name: found.length === 1 ? only : `Terminal ${x}`, names: found, match: 'CONTAINS' };
  }
  const kind = ofKind(names, x);
  const [one] = kind?.found ?? [];
  if (kind === null || one === undefined) {
    return null;
  }
  return {
    name: kind.found.length === 1 ? one : `${kind.word} Terminal`,
    names: kind.found,
    match: 'CONTAINS',
  };
}

/**
 * The terminal a flight's end is at, among the layout's names of terminals
 * with gates, in order: a name the same as the flight's terminal (EXACT,
 * case and spacing aside); "Terminal <it>", with any "Terminal"/"Term"/"T"
 * it starts with taken off (NUMBERED: 4 and T4 are Terminal 4, never New
 * Terminal 1 for 1); the names holding "Terminal <it>" as whole words
 * (CONTAINS: Harvey Milk Terminal 1; Terminal A - East and Terminal A - West
 * together, as Terminal A); else the matched gate's terminal (GATE); else
 * null. The flight's terminal wins over its gate's: it's what the airline
 * says.
 */
export function matchTerminal(
  names: readonly string[],
  terminal: string | null,
  gateTerminal: string | null,
): TerminalPlace | null {
  const found = terminal === null || terminal.trim() === '' ? null : byName(names, terminal);
  if (found !== null) {
    return found;
  }
  return gateTerminal === null
    ? null
    : { name: gateTerminal, names: [gateTerminal], match: 'GATE' };
}
