import { eq, inArray, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';

import { flightLegs, flightState, tracking } from '../flights/flights.table.js';
import { savedFlights } from '../flights/saved-flights.table.js';
import { airports } from '../reference/reference.table.js';
import { isOwned, isSourced } from './scope.js';
import { owned, sourced } from './sourced.js';

// The gate, as the SQL it writes: Drizzle's builders on a database with no
// connection (drizzle.mock, snake_case as the app's), read back with toSQL().

const db = drizzle.mock({ casing: 'snake_case' });
const preview = sourced(db, 'preview:device-1');

describe('the data-source gate', () => {
  it('knows a sourced table by its data_source column', () => {
    expect([isSourced(flightLegs), isSourced(airports), isSourced(sql`x`)]).toEqual([
      true,
      false,
      false,
    ]);
  });

  it('scopes a select with no condition of its own', () => {
    const query = preview.select().from(flightLegs).toSQL();
    expect(query.sql).toMatch(/where "flight_legs"\."data_source" = \$1$/u);
    expect(query.params).toEqual(['preview:device-1']);
  });

  it("keeps the data source beside the caller's condition", () => {
    const query = preview
      .select({ id: flightLegs.id })
      .from(flightLegs)
      .where(eq(flightLegs.id, 'leg-1'))
      .toSQL();
    expect(query.sql).toContain(
      'where ("flight_legs"."data_source" = $1 and "flight_legs"."id" = $2)',
    );
    expect(query.params).toEqual(['preview:device-1', 'leg-1']);
  });

  it("keeps it beside a condition in Drizzle's callback form", () => {
    const query = preview
      .select({ id: flightLegs.id })
      .from(flightLegs)
      .where((fields) => eq(fields.id, 'leg-1'))
      .toSQL();
    expect(query.params).toEqual(['preview:device-1', 'leg-1']);
  });

  it('scopes both sides of a join of two sourced tables', () => {
    const query = preview
      .select()
      .from(flightLegs)
      .innerJoin(flightState, eq(flightState.legId, flightLegs.id))
      .leftJoin(tracking, eq(tracking.legId, flightLegs.id))
      .toSQL();
    expect(query.sql).toContain(
      'inner join "flight_state" on ("flight_state"."data_source" = $1 and "flight_state"."leg_id" = "flight_legs"."id")',
    );
    expect(query.sql).toContain('left join "tracking" on ("tracking"."data_source" = $2');
    expect(query.sql).toMatch(/where "flight_legs"\."data_source" = \$3$/u);
    expect(query.params).toEqual(['preview:device-1', 'preview:device-1', 'preview:device-1']);
  });

  it('leaves a join of a shared table as it is', () => {
    const query = preview
      .select()
      .from(flightLegs)
      .innerJoin(airports, eq(airports.icao, flightLegs.originIcao))
      .toSQL();
    expect(query.sql).toContain(
      'inner join "airports" on "airports"."icao" = "flight_legs"."origin_icao"',
    );
  });

  it('scopes a subquery built through it', () => {
    const legs = preview.select({ id: flightLegs.id }).from(flightLegs);
    const query = db.select().from(airports).where(inArray(airports.icao, legs)).toSQL();
    expect(query.params).toEqual(['preview:device-1']);
  });

  it("sets an insert's data source", () => {
    const query = preview
      .insert(tracking)
      .values({ legId: 'leg-1', reason: 'x' })
      .onConflictDoNothing()
      .toSQL();
    expect(query.sql).toContain('"data_source"');
    expect(query.params).toContain('preview:device-1');
  });

  it('refuses a row of another data source', () => {
    const row = { legId: 'leg-1', reason: 'x', dataSource: 'live' };
    expect(() => preview.insert(tracking).values([row])).toThrow(/another data source/u);
    expect(() => preview.update(tracking).set(row)).toThrow(/another data source/u);
  });

  it('scopes an update and a delete, with or without a condition', () => {
    const update = preview.update(tracking).set({ reason: 'x' }).where(eq(tracking.legId, 'leg-1'));
    expect(update.toSQL().sql).toContain(
      'where ("tracking"."data_source" = $2 and "tracking"."leg_id" = $3)',
    );
    const deleteAll = preview.delete(tracking).returning().toSQL();
    expect(deleteAll.sql).toContain('where "tracking"."data_source" = $1');
  });

  it("refuses a user's own table without a user, whatever the query", () => {
    expect(isOwned(savedFlights)).toBe(true);
    expect(isOwned(tracking)).toBe(false);
    expect(() => preview.select().from(savedFlights)).toThrow(/only for a user/u);
    expect(() =>
      preview
        .select()
        .from(flightLegs)
        .innerJoin(savedFlights, eq(savedFlights.legId, flightLegs.id)),
    ).toThrow(/only for a user/u);
    expect(() => preview.delete(savedFlights)).toThrow(/only for a user/u);
    expect(() => preview.insert(savedFlights).values({ legId: 'leg-1', seededOn: null })).toThrow(
      /only for a user/u,
    );
  });

  it("scopes a user's own table to the user, beside the data source", () => {
    const mine = owned(db, 'live', 'user-1');
    const query = mine.select().from(savedFlights).where(eq(savedFlights.legId, 'leg-1')).toSQL();
    expect(query.sql).toContain(
      'where (("saved_flights"."data_source" = $1 and "saved_flights"."user_id" = $2) and "saved_flights"."leg_id" = $3)',
    );
    expect(query.params).toEqual(['live', 'user-1', 'leg-1']);
    const insert = mine.insert(savedFlights).values({ legId: 'leg-1', seededOn: null }).toSQL();
    expect(insert.params).toEqual(expect.arrayContaining(['live', 'user-1', 'leg-1']));
    // Another user's row is refused.
    const theirs = { legId: 'leg-1', seededOn: null, userId: 'user-2' };
    expect(() => mine.insert(savedFlights).values(theirs)).toThrow(/another user/u);
    // A shared table is as `sourced` has it.
    expect(mine.select().from(tracking).toSQL().params).toEqual(['live']);
  });

  it("scopes an update's from table", () => {
    const query = preview
      .update(tracking)
      .set({ reason: 'x' })
      .from(flightLegs)
      .where(eq(flightLegs.id, tracking.legId))
      .toSQL();
    expect(query.sql).toContain(
      '"tracking"."data_source" = $2 and "flight_legs"."data_source" = $3 and "flight_legs"."id" = "tracking"."leg_id"',
    );
  });

  it("refuses a cross join of a sourced table, which it couldn't scope", () => {
    expect(() => preview.select().from(airports).crossJoin(flightLegs)).toThrow(/cross join/u);
  });
});
