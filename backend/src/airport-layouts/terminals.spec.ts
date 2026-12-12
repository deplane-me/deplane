import { matchTerminal } from './terminals.js';

// Terminal names as a layout might have them (made up, in JFK's style).
const NAMES = ['Terminal 1', 'New Terminal 1', 'Terminal 4', 'Terminal 5', 'Terminal 8'];

describe('matchTerminal', () => {
  it.each([
    ['Terminal 4', 'Terminal 4', 'EXACT'],
    ['terminal  4', 'Terminal 4', 'EXACT'],
    ['New Terminal 1', 'New Terminal 1', 'EXACT'],
    ['4', 'Terminal 4', 'NUMBERED'],
    ['T4', 'Terminal 4', 'NUMBERED'],
    ['t 4', 'Terminal 4', 'NUMBERED'],
    ['Term 5', 'Terminal 5', 'NUMBERED'],
    ['1', 'Terminal 1', 'NUMBERED'],
    ['8', 'Terminal 8', 'NUMBERED'],
  ])('%s is %s (%s)', (terminal, name, match) => {
    expect(matchTerminal(NAMES, terminal, null)).toEqual({ name, match });
  });

  it('falls back to the matched gate’s terminal when the flight’s names none', () => {
    expect(matchTerminal(NAMES, null, 'Terminal 4')).toEqual({ name: 'Terminal 4', match: 'GATE' });
    expect(matchTerminal(NAMES, '7', 'Terminal 8')).toEqual({ name: 'Terminal 8', match: 'GATE' });
    expect(matchTerminal(NAMES, ' ', 'Terminal 8')).toEqual({ name: 'Terminal 8', match: 'GATE' });
  });

  it('takes the flight’s terminal over its gate’s when they disagree', () => {
    expect(matchTerminal(NAMES, '8', 'Terminal 4')).toEqual({
      name: 'Terminal 8',
      match: 'NUMBERED',
    });
  });

  it('is null when nothing matches', () => {
    expect(matchTerminal(NAMES, '7', null)).toBeNull();
    expect(matchTerminal(NAMES, null, null)).toBeNull();
    expect(matchTerminal(NAMES, 'T', null)).toBeNull();
    expect(matchTerminal([], '4', null)).toBeNull();
  });
});
