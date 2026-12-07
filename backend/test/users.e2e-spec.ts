import { sql } from 'drizzle-orm';

import { Database } from '../src/core/database/index.js';
import { startApp, type TestApp } from './support/app.js';
import { asKey, type Member, member } from './support/members.js';

// Users (src/users/, docs/DESIGN.md "Users"): the owner and two members, each
// with flights of their own. The flight data is shared: a leg two of them
// saved is one leg, tracked and polled once, and stays tracked until the last
// of them takes it off.
vi.hoisted(() => {
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
});

const UA60 = 'UAL60-KSFO-2026-11-27';
const AA100 = 'AAL100-KJFK-2026-11-27';
const MINE = '{ myFlights { flights { id saved } past { id } } }';
const ADD = 'mutation($id: ID!) { addFlight(id: $id) { id saved } }';
const REMOVE = 'mutation($id: ID!) { removeFlight(id: $id) }';
const SAVED = 'query($id: ID!) { flight(id: $id) { id saved } }';

/** The ids of the flights a user's myFlights lists. */
const ids = async (gql: Member['gql']) =>
  (await gql<{ myFlights: { flights: { id: string }[] } }>(MINE)).data.myFlights.flights.map(
    (flight) => flight.id,
  );

describe('users (e2e)', () => {
  let t: TestApp;
  let sam: Member;
  let ana: Member;

  beforeEach(async () => {
    t = await startApp();
    sam = await member(t, 'Sam');
    ana = await member(t, 'Ana');
  });

  afterEach(async () => {
    await t.close();
  });

  const count = async (query: string) => {
    const result = await t.app.get(Database).db.execute<{ n: number }>(sql.raw(query));
    return result.rows[0]?.n;
  };
  it('keeps each one’s saved flights their own', async () => {
    await t.gql(ADD, { id: UA60 });
    await sam.gql(ADD, { id: AA100 });
    expect(await ids(t.gql)).toEqual([UA60]);
    expect(await ids(sam.gql)).toEqual([AA100]);
    expect(await ids(ana.gql)).toEqual([]);
    // `saved` is the caller's.
    expect((await sam.gql<{ flight: unknown }>(SAVED, { id: UA60 })).data.flight).toEqual({
      id: UA60,
      saved: false,
    });
    expect((await t.gql<{ flight: unknown }>(SAVED, { id: UA60 })).data.flight).toEqual({
      id: UA60,
      saved: true,
    });
    // Taking off what you never saved changes nothing for whoever did.
    expect((await ana.gql<{ removeFlight: boolean }>(REMOVE, { id: UA60 })).data.removeFlight).toBe(
      false,
    );
    expect(await ids(t.gql)).toEqual([UA60]);
  });

  it('shares a leg two users saved: one leg, tracked and polled once, until the last takes it off', async () => {
    await t.gql(ADD, { id: UA60 });
    await sam.gql(ADD, { id: UA60 });
    await ana.gql(ADD, { id: UA60 });
    expect(await count('select count(*)::int as n from flight_legs')).toBe(1);
    expect(await count('select count(*)::int as n from saved_flights')).toBe(3);
    expect(await count('select count(*)::int as n from tracking')).toBe(1);
    // One poll for the three of them.
    t.clock.set('2026-11-28T01:00:00Z');
    expect(await t.poll()).toBe(1);
    expect(await ids(sam.gql)).toEqual([UA60]);
    expect(await ids(ana.gql)).toEqual([UA60]);
    // Two take it off: still tracked for the third.
    await t.gql(REMOVE, { id: UA60 });
    await sam.gql(REMOVE, { id: UA60 });
    expect(await count('select count(*)::int as n from tracking')).toBe(1);
    expect(await ids(t.gql)).toEqual([]);
    expect(await ids(ana.gql)).toEqual([UA60]);
    // The last: tracking stops.
    await ana.gql(REMOVE, { id: UA60 });
    expect(await count('select count(*)::int as n from tracking')).toBe(0);
  });

  it('keeps each one’s preview their own too, each seeded', async () => {
    const ownerPreview = await ids(t.preview);
    expect(ownerPreview.length).toBeGreaterThan(0);
    // Sam's preview: seeded on his own first request, and his to change.
    const samPreview = asKey(t, sam.key, 'preview');
    expect(await ids(samPreview)).toEqual(ownerPreview);
    const [first] = ownerPreview;
    await samPreview(REMOVE, { id: first });
    expect(await ids(samPreview)).not.toContain(first);
    expect(await ids(t.preview)).toContain(first);
  });
});
