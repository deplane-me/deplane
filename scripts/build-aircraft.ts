// Builds the planes a flight's page can tell about
// (backend/src/reference/data/aircraft.json) from the FAA's aircraft
// registry, which is a public file. Run by hand every few months, then commit
// what it writes:
//
//   Download https://registry.faa.gov/database/ReleasableAircraft.zip in a
//   browser (it refuses scripts), and unpack it into a new, empty folder.
//   npm run aircraft:build -- --faa <the folder> --as-of <the file's date>
//
// Kept: US-registered passenger airliners of the types the apps draw, and of
// each its tail number, type, build year, airworthiness date, serial number,
// transponder code, engine, the US airline it flies for where that's known,
// Boeing's model where that has a customer's code in it, and the planes its
// tail number was on before (aircraft-earlier.ts). The registry's owners,
// their names and addresses, are read to find the airline and never written:
// this repo is public. Don't commit the zip.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { z } from 'zod';

import { airlineOf } from './aircraft-airlines.ts';
import { type EarlierType, earlierTypeOf } from './aircraft-earlier.ts';
import { customerModel, engineOf, typeCodeOf } from './aircraft-models.ts';
import { isoDate, rowsOf } from './aircraft-rows.ts';

const OUT = new URL('../backend/src/reference/data/aircraft.json', import.meta.url);

/** The registry's files, as text. */
export interface Registry {
  master: string;
  models: string;
  engines: string;
  /** The planes taken off the register. */
  removed: string;
}

/** The year a type's first plane was built, for those the registry has a plane from before. */
const FIRST_BUILT: Record<string, number> = {
  B763: 1986,
  B37M: 2016,
  B38M: 2015,
  B39M: 2017,
  BCS3: 2015,
};

/** The year a plane was built; null when it's not given, or can't be: before its type was, or after it was certified. */
export function builtIn(typeCode: string, year: string, certifiedOn: string | null): number | null {
  const built = Number(year) || null;
  const early = built !== null && built < (FIRST_BUILT[typeCode] ?? 0);
  const late = built !== null && certifiedOn !== null && built > Number(certifiedOn.slice(0, 4));
  return early || late ? null : built;
}

/** A plane a tail number was on: what it was, and the year it came off. */
type Earlier = [
  name: string,
  shortName: string,
  shape: string | null,
  length: number,
  notable: boolean,
  until: number,
];

interface Model {
  typeCode: string | undefined;
  customer: string | null;
  earlier: EarlierType | undefined;
}

/**
 * The planes that had one of `numbers` (tail numbers without the N) before
 * those that do now, the first of them first. One of the same type is left
 * out: an airline often only swaps the numbers of two it has.
 */
function earlierPlanes(
  removed: string,
  models: ReadonlyMap<string, Model>,
  numbers: ReadonlyMap<string, { typeCode: string; serialNumber: string; since: number }>,
): Map<string, Earlier[]> {
  const found = new Map<string, Earlier[]>();
  for (const row of rowsOf(removed)) {
    const number = row('N-NUMBER');
    const now = numbers.get(number);
    if (now === undefined || row('SERIAL-NUMBER') === now.serialNumber) {
      continue;
    }
    const model = models.get(row('MFR-MDL-CODE'));
    const until = Number(isoDate(row('CANCEL-DATE'))?.slice(0, 4) ?? Infinity);
    if (model?.earlier === undefined || model.typeCode === now.typeCode || until > now.since) {
      continue;
    }
    const { name, shortName, shape, length, notable } = model.earlier;
    const planes = found.get(number) ?? [];
    if (!planes.some((plane) => plane[0] === name && plane[5] === until)) {
      planes.push([name, shortName, shape, length, notable, until]);
    }
    found.set(
      number,
      planes.toSorted((a, b) => a[5] - b[5]),
    );
  }
  return found;
}

export const COLUMNS = [
  'registration',
  'typeCode',
  'built',
  'certifiedOn',
  'serialNumber',
  'transponderCode',
  'engineMaker',
  'engine',
  'thrustPounds',
  'airline',
  'customerModel',
  'earlier',
];

const modelsOf = (text: string) =>
  new Map<string, Model>(
    [...rowsOf(text)].map((row) => {
      const [maker, model] = [row('MFR'), row('MODEL')];
      return [
        row('CODE'),
        {
          typeCode: typeCodeOf(maker, model),
          customer: customerModel(maker, model),
          earlier: earlierTypeOf(maker, model),
        },
      ];
    }),
  );

/** FedEx's 757s once carried passengers, and are still registered as the models that do. */
const carriesFreight = (typeCode: string, registrant: string) =>
  typeCode === 'B752' && registrant.startsWith('FEDERAL EXPRESS');

type Cell = string | number | null | Earlier[];

/** aircraft.json's rows (COLUMNS), by tail number. */
export function buildAircraft(registry: Registry): Cell[][] {
  const models = modelsOf(registry.models);
  const engines = new Map(
    [...rowsOf(registry.engines)].map((row) => [
      row('CODE'),
      { maker: row('MFR'), model: row('MODEL'), thrust: Number(row('THRUST')) },
    ]),
  );
  const rows: Cell[][] = [];
  const numbers = new Map<string, { typeCode: string; serialNumber: string; since: number }>();
  for (const row of rowsOf(registry.master)) {
    const model = models.get(row('MFR MDL CODE'));
    const typeCode = model?.typeCode;
    if (typeCode === undefined || carriesFreight(typeCode, row('NAME'))) {
      continue;
    }
    const registration = `N${row('N-NUMBER')}`;
    const fitted = engines.get(row('ENG MFR MDL'));
    const certifiedOn = isoDate(row('AIR WORTH DATE'));
    const engine = fitted === undefined ? null : engineOf(typeCode, fitted);
    const built = builtIn(typeCode, row('YEAR MFR'), certifiedOn);
    const since = built ?? Number(certifiedOn?.slice(0, 4) ?? 0);
    numbers.set(row('N-NUMBER'), { typeCode, serialNumber: row('SERIAL NUMBER'), since });
    rows.push([
      registration,
      typeCode,
      built,
      certifiedOn,
      row('SERIAL NUMBER') || null,
      row('MODE S CODE HEX') || null,
      engine?.maker ?? null,
      engine?.name ?? null,
      engine?.thrust ?? null,
      airlineOf(row('NAME'), registration),
      model?.customer ?? null,
    ]);
  }
  const earlier = earlierPlanes(registry.removed, models, numbers);
  for (const row of rows) {
    row.push(earlier.get(String(row[0]).slice(1)) ?? []);
  }
  return rows.toSorted((a, b) => String(a[0]).localeCompare(String(b[0]), 'en'));
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: { faa: { type: 'string' }, 'as-of': { type: 'string' } },
  });
  const { faa, asOf } = z
    .object({ faa: z.string(), asOf: z.iso.date() })
    .parse({ faa: values.faa, asOf: values['as-of'] });
  const read = (name: string) => readFileSync(join(faa, name), 'utf8');
  const rows = buildAircraft({
    master: read('MASTER.txt'),
    models: read('ACFTREF.txt'),
    engines: read('ENGINE.txt'),
    removed: read('DEREG.txt'),
  });
  // One plane per line, so a rebuild's diff reads plane by plane.
  const lines = rows.map((row) => `  ${JSON.stringify(row)}`).join(',\n');
  writeFileSync(
    OUT,
    `{\n"asOf": ${JSON.stringify(asOf)},\n"columns": ${JSON.stringify(COLUMNS)},\n"rows": [\n${lines}\n]\n}\n`,
  );
  console.log(`aircraft.json: ${String(rows.length)} planes`);
}
