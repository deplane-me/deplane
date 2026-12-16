import {
  billingNote,
  callStatus,
  callTime,
  capUses,
  dayName,
  monthCapLine,
  monthName,
  monthSoFar,
  purposeLabel,
  spendSeries,
  spendStrip,
  spent,
  stackedDays,
  stripAxis,
} from './spend.ts';

// The Overview's spend strip and the Spend page's chart, caps and calls.
// (The projection and the headline: overview.spec.ts, after the Mac's.)

/** 2026-11-28T15:30:00Z: 10:30 AM in New York. */
const now = new Date('2026-11-28T15:30:00Z');
const zone = 'America/New_York';

const day = (date: string, spentUsd: number, purposes: [string, number][] = []) => ({
  date,
  calls: purposes.length,
  spentUsd,
  purposes: purposes.map(([purpose, cost]) => ({
    purpose,
    label: purpose.toUpperCase(),
    spentUsd: cost,
  })),
});

describe('the spend by day', () => {
  const days = [
    day('2026-10-31', 0.5),
    day('2026-11-01', 0.03),
    day('2026-11-02', 0),
    day('2026-11-03', 0.04),
  ];

  it('names a day, and keeps the month so far', () => {
    expect(dayName('2026-11-01')).toBe('Nov 1');
    expect(dayName('2026-12-01T00:00:00Z')).toBe('Dec 1');
    expect(monthName('2026-11')).toBe('November');
    expect(monthCapLine(1.42, 5)).toBe('$1.42 of the $5 monthly cap');
    expect(monthCapLine(1.42, 0)).toBe('$1.42 this month, no cap');
    expect(monthSoFar(days).map((each) => each.date)).toEqual([
      '2026-11-01',
      '2026-11-02',
      '2026-11-03',
    ]);
    expect(monthSoFar([])).toEqual([]);
  });

  it('makes the strip’s bars, today last, and its axis', () => {
    const month = monthSoFar(days);
    expect(spendStrip(month)).toEqual([
      { value: 0.03, label: 'Nov 1: $0.03', today: false },
      { value: 0, label: 'Nov 2: nothing spent', today: false },
      { value: 0.04, label: 'Nov 3: $0.04', today: true },
    ]);
    expect(stripAxis(month)).toEqual(['NOV 1', 'NOV 2', 'TODAY $0.04']);
    expect(stripAxis(month.slice(0, 2))).toEqual(['NOV 1', 'TODAY $0.00']);
    expect(stripAxis(month.slice(0, 1))).toEqual(['TODAY $0.03']);
    expect(stripAxis([])).toEqual([]);
  });

  it('stacks the biggest three purposes, the rest as Other', () => {
    const month = [
      day('2026-11-01', 0.06, [
        ['track', 0.03],
        ['search', 0.02],
        ['conditions', 0.01],
      ]),
      day('2026-11-02', 0.025, [
        ['track', 0.01],
        ['reference', 0.005],
        ['position', 0.01],
        ['refresh', 0],
      ]),
    ];
    const series = spendSeries(month);
    expect(series).toEqual([
      { key: 'track', label: 'TRACK' },
      { key: 'search', label: 'SEARCH' },
      { key: 'conditions', label: 'CONDITIONS' },
      { key: 'other', label: 'Other' },
    ]);
    expect(stackedDays(month, series)).toEqual([
      {
        date: '2026-11-01',
        name: 'Nov 1',
        total: 0.06,
        today: false,
        spent: { track: 0.03, search: 0.02, conditions: 0.01, other: 0 },
      },
      {
        date: '2026-11-02',
        name: 'Nov 2',
        total: 0.025,
        today: true,
        spent: { track: 0.01, search: 0, conditions: 0, other: 0.015 },
      },
    ]);
    // Three or fewer: no Other; nothing spent: no series.
    expect(spendSeries(month.slice(0, 1)).map((each) => each.key)).toEqual([
      'track',
      'search',
      'conditions',
    ]);
    expect(spendSeries([day('2026-11-01', 0, [['track', 0]]), day('2026-11-02', 0)])).toEqual([]);
  });
});

describe('the caps', () => {
  const usage = {
    spentUsd: 1.42,
    hourSpentUsd: 0.02,
    daySpentUsd: 0.21,
    caps: { monthlyCapUsd: 5, dailyCapUsd: 0.25, hourlyCapUsd: 0.1 },
    monthResetsAt: '2026-12-01T00:00:00Z',
    hourFreesAt: '2026-11-28T15:58:00Z',
    dayFreesAt: '2026-11-29T14:00:00Z',
  };

  it('says each cap’s use and when it frees up', () => {
    expect(capUses(usage, now, zone)).toEqual([
      {
        label: 'Last hour',
        used: 0.02,
        cap: 0.1,
        text: '$0.02 of $0.10',
        note: 'Frees up from 10:58 AM',
      },
      {
        label: 'Last 24 hours',
        used: 0.21,
        cap: 0.25,
        text: '$0.21 of $0.25',
        note: 'Frees up from Sun 9 AM',
      },
      {
        label: 'This month',
        used: 1.42,
        cap: 5,
        text: '$1.42 of $5',
        note: 'Starts over Dec 1',
      },
    ]);
  });

  it('says when there’s no cap, or nothing spent in it', () => {
    const [hour, day24] = capUses(
      {
        ...usage,
        caps: { ...usage.caps, hourlyCapUsd: 0 },
        hourFreesAt: null,
        dayFreesAt: null,
      },
      now,
      zone,
    );
    expect(hour).toMatchObject({ text: '$0.02, no cap', note: 'No cap' });
    expect(capUses({ ...usage, spentUsd: 0 }, now, zone)[2]?.text).toBe('$0.00 of $5');
    expect(spent(0.005)).toBe('$0.005');
    expect(day24?.note).toBe('Nothing spent in it');
  });
});

describe('the calls', () => {
  it('says when, today’s by the clock and earlier ones with the day', () => {
    expect(callTime('2026-11-28T14:58:02Z', now, zone)).toBe('9:58 AM');
    expect(callTime('2026-11-27T02:40:00Z', now, zone)).toBe('Nov 26, 9:40 PM');
  });

  it('tags a call that’s pending or failed, and says who pays', () => {
    expect(callStatus('OK')).toBeUndefined();
    expect(callStatus('PENDING')).toEqual({ text: 'PENDING', tone: 'late' });
    expect(callStatus('ERROR')).toEqual({ text: 'ERROR', tone: 'broken' });
    expect(billingNote({ flightData: { name: 'FlightAware', madeUp: false } })).toBe(
      'FlightAware bills you directly',
    );
    expect(
      billingNote({
        flightData: { name: 'Made-up flights', madeUp: true },
        keyProvider: 'FlightAware',
      }),
    ).toBe('Flights are made up (and free) until you add a FlightAware key');
  });

  it('says what a call was for in the month’s words', () => {
    const known = [{ purpose: 'track', label: 'Tracking saved flights' }];
    expect(purposeLabel('track', known)).toBe('Tracking saved flights');
    expect(purposeLabel('position', known)).toBe('Position');
  });
});
