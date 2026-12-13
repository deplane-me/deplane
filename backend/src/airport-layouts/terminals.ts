// A flight's terminal, as FlightAware names it ("4", "T4", "Terminal 4"),
// found among its airport's layout's terminal names (when answering: never
// stored with the layout). A plain function (terminals.spec.ts), beside the
// gate matcher (gates.ts).

type TerminalMatch = 'EXACT' | 'NUMBERED' | 'GATE';

/** The layout's name for a flight's terminal, and how it was found. */
export interface TerminalPlace {
  name: string;
  match: TerminalMatch;
}

/** A name compared as one: lower case, spaces collapsed. */
const comparable = (name: string): string => name.trim().replaceAll(/\s+/gu, ' ').toLowerCase();

// A leading "Terminal", "Term" or "T", with or without a space: T4, Term 4.
const PREFIX = /^(?:terminal|term|t)\s*(?=\S)/iu;

/**
 * The terminal a flight's end is at, by the layout's name for it, in order:
 * a name the same as the flight's terminal (EXACT, case and spacing aside);
 * "Terminal <it>", with any "Terminal"/"Term"/"T" it starts with taken off
 * (NUMBERED: 4 and T4 are Terminal 4, never New Terminal 1 for 1); else the
 * matched gate's terminal (GATE); else null. The flight's terminal wins over
 * its gate's: it's what the airline says.
 */
export function matchTerminal(
  names: readonly string[],
  terminal: string | null,
  gateTerminal: string | null,
): TerminalPlace | null {
  const wanted = terminal === null ? '' : comparable(terminal);
  if (wanted !== '') {
    const exact = names.find((name) => comparable(name) === wanted);
    if (exact !== undefined) {
      return { name: exact, match: 'EXACT' };
    }
    const numbered = comparable(`Terminal ${wanted.replace(PREFIX, '')}`);
    const found = names.find((name) => comparable(name) === numbered);
    if (found !== undefined) {
      return { name: found, match: 'NUMBERED' };
    }
  }
  return gateTerminal === null ? null : { name: gateTerminal, match: 'GATE' };
}
