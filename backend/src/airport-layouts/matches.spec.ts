import { OVERPASS_FIXTURE } from '../../test/support/overpass-fixture.js';
import { gateOutcome, shapeOf, terminalOutcome } from './matches.js';
import { normalizeLayout } from './normalize.js';

const { layout } = normalizeLayout(OVERPASS_FIXTURE);

describe('shapeOf', () => {
  it.each([
    ['A-12', 'A-99'],
    ['07', '99'],
    ['T1', 'A9'],
    [' 31A ', '99A'],
    ['Gate B 4', 'AAAA A 9'],
    ['', ''],
  ])('%j → %j', (value, shape) => {
    expect(shapeOf(value)).toBe(shape);
  });
});

describe('outcomes', () => {
  it('gives a gate’s match, or none and its shape', () => {
    expect(gateOutcome(layout, 'B24')).toEqual({ field: 'gate', outcome: 'EXACT', shape: '' });
    expect(gateOutcome(layout, '31')).toMatchObject({ outcome: 'SPLIT' });
    expect(gateOutcome(layout, '41')).toMatchObject({ outcome: 'STAND' });
    expect(gateOutcome(layout, 'Q-17')).toEqual({ field: 'gate', outcome: 'none', shape: 'A-99' });
  });

  it('gives a terminal’s match, by its gate when its name finds none', () => {
    expect(terminalOutcome(layout, '4', null)).toMatchObject({ outcome: 'NUMBERED' });
    expect(terminalOutcome(layout, 'Z', 'B24')).toMatchObject({ outcome: 'GATE' });
    expect(terminalOutcome(layout, 'Z', null, 'usual-terminal')).toEqual({
      field: 'usual-terminal',
      outcome: 'none',
      shape: 'A',
    });
  });
});
