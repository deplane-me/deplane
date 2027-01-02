import { emptyTimes } from '../providers/observation.js';
import { taxiingSince } from './ground-track.js';

const out = new Date('2026-11-27T20:00:00Z');
const off = new Date('2026-11-27T20:15:00Z');
const on = new Date('2026-11-28T01:00:00Z');
const inn = new Date('2026-11-28T01:08:00Z');

describe('since when a flight has been taxiing', () => {
  it('is its gate-out, then its wheels-on, and never at a gate or in the air', () => {
    const times = emptyTimes();
    expect(taxiingSince('scheduled', times)).toBeNull();
    times.actualOut = out;
    expect(taxiingSince('departed', times)).toEqual(out);
    times.actualOff = off;
    expect(taxiingSince('en_route', times)).toBeNull();
    times.actualOn = on;
    expect(taxiingSince('landed', times)).toEqual(on);
    times.actualIn = inn;
    expect(taxiingSince('arrived', times)).toBeNull();
  });

  it('goes by the times for a diverted flight, and is never for a cancelled one', () => {
    const times = { ...emptyTimes(), actualOut: out, actualOff: off, actualOn: on };
    expect(taxiingSince('diverted', times)).toEqual(on);
    expect(taxiingSince('cancelled', { ...emptyTimes(), actualOut: out })).toBeNull();
  });
});
