import { minutes } from '../src/time.js';
import { startApp, type TestApp } from './support/app.js';
import { addFlight, byNumber, errorsOf } from './support/queries.js';

// A flight's page (position, history, airports), usage and errors, end to
// end on the fake provider. The clock: noon in San Francisco, 27 Nov 2026.
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
});

describe('a flight’s page, usage and errors (e2e, fake provider)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  it('shows how far along it is in the air, and no position: nothing asks for one', async () => {
    await addFlight(t, 'UAL2111-KSFO-2026-11-27');
    const page = () =>
      t.gql<{ flight: { position: unknown; progress: number } }>(
        '{ flight(id: "UAL2111-KSFO-2026-11-27") { progress position { at latitude longitude altitudeFeet groundSpeedMph heading } } }',
      );
    const before = await t.calls();
    const { data } = await page();
    expect(data.flight.progress).toBeGreaterThan(0.5);
    expect(data.flight.position).toBeNull();
    t.clock.advance(minutes(3));
    await page();
    expect(await t.calls()).toBe(before);
  });

  it('has no position on the ground', async () => {
    await addFlight(t, 'UAL60-KSFO-2026-11-27');
    const { data } = await t.gql<{ flight: unknown }>(
      '{ flight(id: "UAL60-KSFO-2026-11-27") { progress position { at } } }',
    );
    expect(data.flight).toEqual({ progress: null, position: null });
  });

  it('keeps a number’s record from the flights stored before', async () => {
    // Yesterday's 10 o'clock, saved, and landed: the record has one day.
    await addFlight(t, 'UAL2110-KSFO-2026-11-26');
    await byNumber(t, 'UA', '2110');
    const { data } = await t.gql<{ today: unknown; first: unknown }>(
      `{ today: flight(id: "UAL2110-KSFO-2026-11-27") { history { delays usualMinutes divertedCount } }
         first: flight(id: "UAL2110-KSFO-2026-11-26") { history { delays } } }`,
    );
    expect(data.today).toEqual({ history: { delays: [0], usualMinutes: 85, divertedCount: 0 } });
    expect(data.first).toEqual({ history: null });
  });

  it('reports this month’s calls and simulated spend', async () => {
    await byNumber(t, 'UA', '60');
    await byNumber(t, 'UA', '60', '2026-12-20');
    const { data } = await t.gql<{ usage: unknown }>(
      '{ usage { month spentUsd caps { monthlyCapUsd } calls exhausted searchCapUsd flightData { id } recentCalls { endpoint purpose pages costUsd status } } }',
    );
    expect(data.usage).toEqual({
      month: '2026-11',
      spentUsd: 0.025,
      caps: { monthlyCapUsd: 5 },
      calls: 2,
      exhausted: false,
      searchCapUsd: 4,
      flightData: { id: 'fake' },
      recentCalls: [
        {
          endpoint: '/schedules/{date_start}/{date_end}',
          purpose: 'search',
          pages: 1,
          costUsd: 0.02,
          status: 'OK',
        },
        { endpoint: '/flights/{ident}', purpose: 'search', pages: 1, costUsd: 0.005, status: 'OK' },
      ],
    });
  });

  it('turns away bad input with BAD_INPUT and a sentence', async () => {
    expect(
      await errorsOf(t, '{ flightsByNumber(airline: "ZZ", number: "1", on: "2026-11-27") { id } }'),
    ).toEqual([['BAD_INPUT', 'There’s no airline ZZ.']]);
    expect(
      await errorsOf(t, '{ flightsByNumber(airline: "UA", number: "x", on: "2026-11-27") { id } }'),
    ).toEqual([['BAD_INPUT', '“x” isn’t a flight number.']]);
    expect(
      await errorsOf(
        t,
        '{ flightsByRoute(origin: "XXX", destination: "LAX", on: "2026-11-27") { id } }',
      ),
    ).toEqual([['BAD_INPUT', 'There’s no airport XXX.']]);
    expect(
      await errorsOf(t, '{ flightsByNumber(airline: "UA", number: "1", on: "27/11") { id } }'),
    ).toEqual([['BAD_INPUT', expect.stringContaining('LocalDate')]]);
    expect(await errorsOf(t, '{ nope }')).toEqual([['BAD_INPUT', expect.any(String)]]);
  });

  it('turns away a query nested too deep', async () => {
    const deep =
      '{ flight(id: "UAL60-KSFO-2026-11-27") { inbound { inbound { inbound { inbound { inbound { inbound { inbound { inbound { id } } } } } } } } } }';
    expect(await errorsOf(t, deep)).toEqual([
      ['BAD_INPUT', 'This query nests 10 deep; the most is 8.'],
    ]);
  });

  it('answers introspection', async () => {
    const body = await t.gql('{ __schema { queryType { name } } }');
    expect(JSON.stringify(body)).toBe('{"data":{"__schema":{"queryType":{"name":"Query"}}}}');
  });
});
