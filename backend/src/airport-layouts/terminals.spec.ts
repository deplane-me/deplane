import { matchTerminal } from './terminals.js';

// Terminal names as layouts might have them (made up, in the styles OSM's
// US hubs use).
const JFK_LIKE = ['Terminal 1', 'New Terminal 1', 'Terminal 4', 'Terminal 5', 'Terminal 8'];
const VARIED = [
  'Harvey Milk Terminal 1',
  'Terminal 3 (Building #8)',
  'Terminal 5 - International',
  'Terminal A - East',
  'Terminal A - West',
  'Terminal 2 East',
  'Terminal 2 West',
  'Terminal 10',
  'Concourse B',
];

describe('matchTerminal', () => {
  it.each([
    ['Terminal 4', 'Terminal 4', 'EXACT'],
    ['terminal  4', 'Terminal 4', 'EXACT'],
    ['New Terminal 1', 'New Terminal 1', 'EXACT'],
    ['4', 'Terminal 4', 'NUMBERED'],
    ['T4', 'Terminal 4', 'NUMBERED'],
    ['t 4', 'Terminal 4', 'NUMBERED'],
    ['Term 5', 'Terminal 5', 'NUMBERED'],
    // NUMBERED before CONTAINS: never New Terminal 1.
    ['1', 'Terminal 1', 'NUMBERED'],
    ['8', 'Terminal 8', 'NUMBERED'],
  ])('%s is %s (%s)', (terminal, name, match) => {
    expect(matchTerminal(JFK_LIKE, terminal, null)).toEqual({ name, names: [name], match });
  });

  it.each([
    ['1', 'Harvey Milk Terminal 1'],
    ['3', 'Terminal 3 (Building #8)'],
    ['T5', 'Terminal 5 - International'],
  ])('finds %s in a longer name: %s (CONTAINS)', (terminal, name) => {
    expect(matchTerminal(VARIED, terminal, null)).toEqual({
      name,
      names: [name],
      match: 'CONTAINS',
    });
  });

  it('takes a terminal split in several as one, named Terminal <x>', () => {
    expect(matchTerminal(VARIED, 'A', null)).toEqual({
      name: 'Terminal A',
      names: ['Terminal A - East', 'Terminal A - West'],
      match: 'CONTAINS',
    });
    expect(matchTerminal(VARIED, '2', null)).toEqual({
      name: 'Terminal 2',
      names: ['Terminal 2 East', 'Terminal 2 West'],
      match: 'CONTAINS',
    });
  });

  it('finds I and D by the word the terminal is named for: International, Domestic', () => {
    const kinds = [
      'International Terminal',
      'Northern Domestic Terminal',
      'Swissport Jet Terminal',
    ];
    expect(matchTerminal(kinds, 'I', null)).toEqual({
      name: 'International Terminal',
      names: ['International Terminal'],
      match: 'CONTAINS',
    });
    expect(matchTerminal(kinds, 'd', null)).toMatchObject({ name: 'Northern Domestic Terminal' });
    expect(matchTerminal(kinds, 'Intl', null)).toMatchObject({ name: 'International Terminal' });
    expect(matchTerminal(['Domestic Pier 1', 'Domestic Pier 2'], 'D', null)).toEqual({
      name: 'Domestic Terminal',
      names: ['Domestic Pier 1', 'Domestic Pier 2'],
      match: 'CONTAINS',
    });
    // A terminal named for its letter comes first: Terminal D is D.
    expect(matchTerminal(['Terminal D', 'Domestic Terminal'], 'D', null)).toMatchObject({
      name: 'Terminal D',
      match: 'NUMBERED',
    });
    // Whole words only: Internationale isn't International.
    expect(matchTerminal(['Internationale'], 'I', null)).toBeNull();
    expect(matchTerminal(kinds, 'X', null)).toBeNull();
  });

  it('matches whole words only: Terminal 10 isn’t terminal 1', () => {
    expect(matchTerminal(['Terminal 10'], '1', null)).toBeNull();
    expect(matchTerminal(['Terminal 10'], '10', null)).toMatchObject({ match: 'NUMBERED' });
    expect(matchTerminal(['Subterminal 1'], '1', null)).toBeNull();
  });

  it('falls back to the matched gate’s terminal when the flight’s names none', () => {
    const gate = { name: 'Terminal 4', names: ['Terminal 4'], match: 'GATE' };
    expect(matchTerminal(JFK_LIKE, null, 'Terminal 4')).toEqual(gate);
    expect(matchTerminal(JFK_LIKE, ' ', 'Terminal 4')).toEqual(gate);
    expect(matchTerminal(JFK_LIKE, '7', 'Terminal 8')).toMatchObject({
      name: 'Terminal 8',
      match: 'GATE',
    });
  });

  it('takes the flight’s terminal over its gate’s when they disagree', () => {
    expect(matchTerminal(JFK_LIKE, '8', 'Terminal 4')).toMatchObject({
      name: 'Terminal 8',
      match: 'NUMBERED',
    });
  });

  it('is null when nothing matches', () => {
    expect(matchTerminal(JFK_LIKE, '7', null)).toBeNull();
    expect(matchTerminal(JFK_LIKE, null, null)).toBeNull();
    expect(matchTerminal(JFK_LIKE, 'T', null)).toBeNull();
    expect(matchTerminal([], '4', null)).toBeNull();
    expect(matchTerminal(VARIED, 'B', null)).toBeNull();
  });
});
