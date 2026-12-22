import { flightTime, overviewCards } from './overview.ts';

// The web's own parts of the Overview: its four cards and a tracked
// flight's time on its line. (The Mac's cases: overview.spec.ts.)

/** 2026-11-15T12:00:00Z. */
const now = new Date(1_794_744_000_000);
const before = (s: number) => new Date(now.getTime() - s * 1000);

const quiet = { date: '2026-11-15', polls: 0, pollsRefused: 0, pollsFailed: 0 };
const input = {
  connection: 'live' as const,
  startedAt: before(3 * 86_400 + 4 * 3600),
  host: 'deplane.home',
  usage: {
    flightData: { name: 'FlightAware', madeUp: false },
    spentUsd: 1.42,
    caps: { monthlyCapUsd: 5 },
  },
  today: { ...quiet, polls: 38 },
  phones: [
    { name: 'iPad', lastUsedAt: before(3600).toISOString() },
    { name: 'Dale’s iPhone', lastUsedAt: before(60).toISOString() },
    { name: 'new', lastUsedAt: null },
  ],
  now,
};
const cards = (changes: object) => overviewCards({ ...input, ...changes });
const capped = (monthlyCapUsd: number) => ({ monthlyCapUsd });

describe('the Overview’s cards', () => {
  it('shows the server, the spend, today’s polls and the phones', () => {
    expect(overviewCards(input)).toEqual([
      {
        label: 'Server',
        value: 'Running',
        words: true,
        note: 'Up 3 d 4 h · deplane.home',
        tone: 'ok',
      },
      {
        label: 'Flight data',
        value: '$1.42',
        note: 'FlightAware · of $5 this month',
        tone: 'ok',
      },
      { label: 'Polls today', value: '38', note: 'None failed', tone: 'ok' },
      { label: 'Phones', value: '3', note: 'Dale’s iPhone seen 1 min ago', tone: 'ok' },
    ]);
  });

  it('says what isn’t read yet', () => {
    const [server, spend, polls, phones] = overviewCards({
      connection: 'offline',
      host: 'deplane.home',
      now,
    });
    expect(server).toMatchObject({ value: 'Can’t reach the server', tone: 'broken' });
    expect(spend).toEqual({
      label: 'Flight data',
      note: 'Reading the month’s spend',
      tone: 'neutral',
    });
    expect(polls?.value).toBeUndefined();
    expect(phones?.value).toBeUndefined();
    expect(cards({ startedAt: undefined })[0]?.note).toBe('deplane.home');
  });

  it('says the provider’s spend against its cap, or that it’s free', () => {
    const real = { name: 'FlightAware', madeUp: false };
    const madeUp = { name: 'Made-up flights', madeUp: true };
    expect(
      cards({
        usage: {
          flightData: madeUp,
          keyProvider: 'FlightAware',
          spentUsd: 0,
          caps: { monthlyCapUsd: 5 },
        },
      })[1],
    ).toEqual({
      label: 'Flight data',
      value: '$0.00',
      note: 'Made up and free until a FlightAware key is added',
      tone: 'neutral',
    });
    expect(cards({ usage: { flightData: real, spentUsd: 4.5, caps: capped(0) } })[1]).toMatchObject(
      {
        note: 'FlightAware · this month, no cap',
        tone: 'neutral',
      },
    );
    expect(cards({ usage: { flightData: real, spentUsd: 4.5, caps: capped(5) } })[1]?.tone).toBe(
      'late',
    );
    // Another provider: its own name, as the server gives it.
    const other = { name: 'Skyway', madeUp: false };
    expect(cards({ usage: { flightData: other, spentUsd: 1, caps: capped(5) } })[1]?.note).toBe(
      'Skyway · of $5 this month',
    );
  });

  it('says how today’s polls went, and whether a phone is paired and seen', () => {
    expect(cards({ today: quiet })[2]).toMatchObject({ note: 'None yet today', tone: 'neutral' });
    expect(cards({ today: { ...quiet, polls: 3, pollsRefused: 2 } })[2]).toMatchObject({
      note: '2 held back by a cap',
      tone: 'late',
    });
    expect(cards({ today: { ...quiet, polls: 3, pollsFailed: 1 } })[2]).toMatchObject({
      note: '1 failed',
      tone: 'broken',
    });
    expect(cards({ phones: [] })[3]).toMatchObject({ value: '0', tone: 'late' });
    expect(cards({ phones: [{ name: 'new' }] })[3]?.note).toBe('Not seen yet');
  });
});

describe('a tracked flight’s time', () => {
  const departure = {
    scheduledOut: '2026-11-15T19:05:00Z',
    estimatedOut: null,
    timeZone: 'America/Chicago',
  };
  const arrival = {
    scheduledIn: '2026-11-15T19:30:00Z',
    estimatedIn: '2026-11-15T19:42:00Z',
    actualIn: null,
    timeZone: 'America/New_York',
  };

  it('says when it leaves, lands or landed, in the airport’s zone', () => {
    expect(flightTime({ phase: 'SCHEDULED', departure, arrival })).toBe('dep 1:05 PM');
    expect(
      flightTime({
        phase: 'SCHEDULED',
        departure: { ...departure, estimatedOut: '2026-11-15T19:40:00Z' },
      }),
    ).toBe('dep 1:40 PM');
    expect(flightTime({ phase: 'EN_ROUTE', departure, arrival })).toBe('lands 2:42 PM');
    expect(
      flightTime({ phase: 'ARRIVED', arrival: { ...arrival, actualIn: '2026-11-15T19:38:00Z' } }),
    ).toBe('landed 2:38 PM');
    // Over with no gate time: the server gives only the runway's.
    const runway = { actualOn: '2026-11-15T19:33:00Z', timeZone: 'America/New_York' };
    expect(flightTime({ phase: 'LANDED', arrival: runway })).toBe('landed 2:33 PM');
  });

  it('says nothing it doesn’t know, or for a cancelled flight', () => {
    expect(flightTime({ phase: 'CANCELLED', departure })).toBe('—');
    expect(flightTime({ phase: 'SCHEDULED' })).toBe('—');
    expect(flightTime({ phase: 'EN_ROUTE', arrival: null })).toBe('—');
    expect(flightTime({ phase: 'LANDED' })).toBe('—');
  });
});
