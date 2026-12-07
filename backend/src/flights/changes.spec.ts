import { emptyTimes } from '../providers/observation.js';
import { type ChangeContext, diff, type Projectable, project } from './changes.js';

const context: ChangeContext = {
  originTimeZone: 'America/Los_Angeles',
  destinationTimeZone: 'Australia/Melbourne',
  airportName: (icao) => (icao === 'KOAK' ? 'Oakland (OAK)' : icao),
  aircraftName: (code) => (code === 'B77W' ? 'Boeing 777-300ER' : code),
};

const base: Projectable = {
  phase: 'scheduled',
  actualDestIcao: null,
  times: {
    ...emptyTimes(),
    scheduledOut: new Date('2026-11-28T06:55:00Z'),
    scheduledIn: new Date('2026-11-29T00:35:00Z'),
  },
  depTerminal: 'I',
  depGate: 'G98',
  arrTerminal: null,
  arrGate: null,
  baggage: null,
  aircraftRegistration: 'N27965',
  aircraftTypeCode: 'B789',
};

const after = (changes: Partial<Projectable>, times = {}): Projectable => ({
  ...base,
  ...changes,
  times: { ...base.times, ...times },
});

const estimate = (iso: string) => project(after({}, { estimatedOut: new Date(iso) }));

describe('the changes diff', () => {
  it('says nothing when nothing changed', () => {
    expect(diff(project(base), project(base), context).changes).toEqual([]);
  });

  it('tells a gate change as the contract says it', () => {
    const { changes } = diff(project(base), project(after({ depGate: 'G94' })), context);
    expect(changes).toEqual([
      { field: 'departure.gate', old: 'G98', new: 'G94', text: 'Gate changed from G98 to G94' },
    ]);
  });

  it('tells new gates, belts and terminals', () => {
    const { changes } = diff(
      project(base),
      project(after({ arrGate: 'F12', baggage: '4' })),
      context,
    );
    expect(changes.map((change) => change.text)).toEqual(['Arrival gate F12', 'Baggage belt 4']);
  });

  it('tells times in the zone of the airport they’re at', () => {
    const { changes } = diff(
      project(base),
      project(after({}, { actualOut: new Date('2026-11-28T07:02:00Z') })),
      context,
    );
    expect(changes).toEqual([
      expect.objectContaining({ field: 'departure.actualOut', text: 'Left the gate at 11:02 PM' }),
    ]);
    const landed = diff(
      project(base),
      project(after({}, { actualOn: new Date('2026-11-29T00:20:00Z') })),
      context,
    ).changes;
    expect(landed[0]?.text).toBe('Landed at 11:20 AM');
  });

  it('keeps quiet about small moves in an estimate, until they add up', () => {
    let reported = project(base);
    // The first estimate, on time: not news.
    let result = diff(reported, estimate('2026-11-28T06:55:00Z'), context);
    expect(result.changes).toEqual([]);
    reported = result.reported;
    // Three minutes late: still not.
    result = diff(reported, estimate('2026-11-28T06:58:00Z'), context);
    expect(result.changes).toEqual([]);
    reported = result.reported;
    // Six minutes late in all: now it is.
    result = diff(reported, estimate('2026-11-28T07:01:00Z'), context);
    expect(result.changes.map((change) => change.text)).toEqual([
      'Departure now expected at 11:01 PM',
    ]);
  });

  it('tells a cancellation and a diversion, but not ordinary phase steps', () => {
    expect(
      diff(project(base), project(after({ phase: 'cancelled' })), context).changes.map(
        (change) => change.text,
      ),
    ).toEqual(['Cancelled']);
    expect(
      diff(
        project(base),
        project(after({ phase: 'diverted', actualDestIcao: 'KOAK' })),
        context,
      ).changes.map((change) => change.text),
    ).toEqual(['Diverted', 'Diverted to Oakland (OAK)']);
    expect(diff(project(base), project(after({ phase: 'departed' })), context).changes).toEqual([]);
    expect(
      diff(project(after({ phase: 'cancelled' })), project(base), context).changes[0]?.text,
    ).toBe('No longer cancelled');
  });

  it('tells a swapped aircraft', () => {
    const { changes } = diff(
      project(base),
      project(after({ aircraftRegistration: 'N2749U', aircraftTypeCode: 'B77W' })),
      context,
    );
    expect(changes.map((change) => change.text)).toEqual([
      'Aircraft changed from N27965 to N2749U',
      'Aircraft changed to a Boeing 777-300ER',
    ]);
  });

  it('tells a gate taken away, and a removed time', () => {
    const { changes } = diff(
      project(after({}, { actualOut: new Date('2026-11-28T07:02:00Z') })),
      project(after({ depGate: null })),
      context,
    );
    expect(changes.map((change) => change.text)).toEqual([
      'Departure gate G98 removed',
      'Actual gate departure time withdrawn',
    ]);
  });
});
