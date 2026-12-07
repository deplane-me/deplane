import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import type ts from 'typescript';

import {
  type Breach,
  program,
  type SourcedTable,
  sourcedTables,
} from './support/sourced-boundary.js';
import { importBreaches, sqlBreaches, useBreaches } from './support/sourced-breaches.js';

// The data-source gate's boundary (docs/DESIGN.md, "Data sources"; AGENTS.md,
// "The database"): every read and write of a table with a `data_source`
// column goes through src/sourced/, which adds the data source itself. The
// tables are found from the schema, so a new one is covered once declared.
// Outside the gate, the app's code (not its tests) may name a sourced table's
// columns and type, and pass the table only to a query built on the gate's
// builder (`sourced(db, dataSource)`); it may not import one from its
// *.table.ts, nor name one in raw SQL.

const FIXTURE = resolve('test/fixtures/sourced-breach.ts');

/** The breaches in the fixture, not the app's. */
const at = (breaches: Breach[]) =>
  breaches.filter((breach) => breach.at.startsWith('test/fixtures/'));

describe("the data-source gate's boundary", () => {
  let tables: SourcedTable[];
  let app: ts.Program;

  beforeAll(async () => {
    tables = await sourcedTables();
    app = program([FIXTURE]);
  }, 120_000);

  it('finds the sourced tables from the schema', () => {
    expect(tables.map((table) => table.sqlName)).toEqual(
      expect.arrayContaining([
        'flight_legs',
        'tracking',
        'devices',
        'push_outbox',
        'audit_events',
        'provider_calls',
        'aeroapi_mock.clock',
      ]),
    );
  });

  it("finds the users' own tables from the schema too", () => {
    expect(tables.filter((table) => table.owned).map((table) => table.sqlName)).toEqual(
      expect.arrayContaining(['saved_flights', 'preview_seeds']),
    );
  });

  it("has every one in the gate's gate.ts", () => {
    const exported = readFileSync('src/sourced/gate.ts', 'utf8');
    expect(
      tables.filter((table) => !new RegExp(String.raw`\b${table.name}\b`, 'u').test(exported)),
    ).toEqual([]);
  });

  it('finds no import of one from its table file outside the gate', () => {
    expect(importBreaches(app, tables)).toEqual([]);
  });

  it('finds no query of one outside the gate but through its builder', () => {
    expect(useBreaches(app, tables)).toEqual([]);
  });

  it('finds no raw SQL naming one outside the gate', () => {
    expect(sqlBreaches(app, tables)).toEqual([]);
  });

  it('catches each kind of breach, and lets the gate be', () => {
    expect(at(importBreaches(app, tables, [FIXTURE]))).toEqual([
      { at: 'test/fixtures/sourced-breach.ts:4', what: 'imports flightLegs from its table file' },
    ]);
    expect(at(useBreaches(app, tables, [FIXTURE]))).toEqual([
      { at: 'test/fixtures/sourced-breach.ts:17', what: 'uses flightLegs outside the gate' },
      { at: 'test/fixtures/sourced-breach.ts:18', what: 'uses tracking outside the gate' },
      {
        at: 'test/fixtures/sourced-breach.ts:22',
        what: 'uses savedFlights without a user (owned)',
      },
    ]);
    expect(at(sqlBreaches(app, tables, [FIXTURE]))).toEqual([
      { at: 'test/fixtures/sourced-breach.ts:19', what: 'raw SQL names saved_flights' },
      { at: 'test/fixtures/sourced-breach.ts:20', what: 'raw SQL names <computed>' },
    ]);
  });
});
