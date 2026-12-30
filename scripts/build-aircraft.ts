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
// transponder code, engine, and the US airline it flies for where that's
// known. The registry's owners, their names and addresses, are read to find
// the airline and never written: this repo is public. Don't commit the zip.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { z } from 'zod';

const OUT = new URL('../backend/src/reference/data/aircraft.json', import.meta.url);

/** The registry's three files, as text. */
export interface Registry {
  master: string;
  models: string;
  engines: string;
}

/** A file's rows by column name, trimmed. The FAA's files quote nothing. */
function* rowsOf(text: string): Generator<(column: string) => string> {
  const lines = text.replace(/^﻿/u, '').split(/\r?\n/u);
  const columns = new Map((lines[0] ?? '').split(',').map((name, index) => [name.trim(), index]));
  for (const line of lines.slice(1)) {
    if (line !== '') {
      const values = line.split(',');
      yield (column) => {
        const index = columns.get(column);
        if (index === undefined) {
          throw new Error(`The FAA's file has no column ${column}: has its layout changed?`);
        }
        return (values[index] ?? '').trim();
      };
    }
  }
}

const BOEING_BY_NAME: Record<string, string> = {
  '737-7': 'B37M',
  '737-8': 'B38M',
  '737-8200': 'B38M',
  '737-9': 'B39M',
  '737-10': 'B3XM',
  '787-8': 'B788',
  '787-9': 'B789',
  '787-10': 'B78X',
};
const BOEING_BY_SERIES: Record<string, string> = {
  '737-7': 'B737',
  '737-8': 'B738',
  '737-9': 'B739',
  '767-2': 'B762',
  '767-3': 'B763',
  '767-4': 'B764',
};
const AIRBUS_WIDE: Record<string, string> = {
  'A330-2': 'A332',
  'A330-3': 'A333',
  'A330-8': 'A338',
  'A330-9': 'A339',
  'A350-9': 'A359',
  'A350-1': 'A35K',
};

/**
 * The ICAO type code of a model as the FAA names it: B738 for "737-823" (a
 * 737-800 with American's customer code). Undefined for a type the apps don't
 * draw, and for one built as a freighter.
 */
export function typeCodeOf(maker: string, model: string): string | undefined {
  if (maker.startsWith('AIRBUS')) {
    const narrow = /^A3(18|19|20|21)-\d{3}(N?)/u.exec(model);
    if (narrow !== null) {
      const [, size = '', neo] = narrow;
      return neo === 'N' ? `A${size}N` : `A3${size}`;
    }
    const wide = /^(A3[35]0-\d)\d{2,3}(F?)/u.exec(model);
    return wide === null || wide[2] === 'F' ? undefined : AIRBUS_WIDE[wide[1] ?? ''];
  }
  if (!maker.startsWith('BOEING') || /F$|-FS\d/u.test(model)) {
    return undefined;
  }
  const byName = BOEING_BY_NAME[model];
  if (byName !== undefined) {
    return byName;
  }
  const series = /^(7[367]7-\d)[\dA-Z]{2}(.*)$/u.exec(model);
  if (series === null) {
    return undefined;
  }
  const [, name = '', rest = ''] = series;
  if (name === '777-2') {
    return rest.includes('LR') ? 'B77L' : 'B772';
  }
  if (name === '777-3') {
    return rest.includes('ER') ? 'B77W' : 'B773';
  }
  return BOEING_BY_SERIES[name];
}

const CFM = 'CFM';
const GE = 'GE';
const PRATT = 'Pratt & Whitney';
const ROLLS = 'Rolls-Royce';
const IAE = 'IAE';

/** Each family of types' engines, by who makes them: a type has one from each at most. */
const ENGINES: { types: RegExp; by: Record<string, string> }[] = [
  { types: /^B73[789]$/u, by: { [CFM]: 'CFM56-7B' } },
  { types: /^B3[789X]M$/u, by: { [CFM]: 'LEAP-1B' } },
  { types: /^A(318|319|320|321)$/u, by: { [CFM]: 'CFM56-5', [IAE]: 'V2500', [PRATT]: 'PW6000' } },
  { types: /^A(19|20|21)N$/u, by: { [CFM]: 'LEAP-1A', [PRATT]: 'PW1100G' } },
  { types: /^B76[234]$/u, by: { [GE]: 'CF6-80', [PRATT]: 'PW4000', [ROLLS]: 'RB211' } },
  { types: /^B77[23LW]$/u, by: { [GE]: 'GE90', [PRATT]: 'PW4000', [ROLLS]: 'Trent 800' } },
  { types: /^B7(88|89|8X)$/u, by: { [GE]: 'GEnx-1B', [ROLLS]: 'Trent 1000' } },
  { types: /^A33[23]$/u, by: { [GE]: 'CF6-80E1', [PRATT]: 'PW4000', [ROLLS]: 'Trent 700' } },
  { types: /^A33[89]$/u, by: { [ROLLS]: 'Trent 7000' } },
  { types: /^A35[9K]$/u, by: { [ROLLS]: 'Trent XWB' } },
];

/** Who makes an engine, as people say it. The FAA files a CFM56 under GE at times, and a geared turbofan under IAE. */
function engineMakerOf(maker: string, model: string): string | undefined {
  if (model.startsWith('CFM') || maker.startsWith('CFM')) {
    return CFM;
  }
  if (model.startsWith('PW') || /^P ?& ?W/u.test(maker)) {
    return PRATT;
  }
  if (maker.startsWith('IAE')) {
    return IAE;
  }
  if (maker.startsWith('ROLLS')) {
    return ROLLS;
  }
  return maker === 'GE' ? GE : undefined;
}

interface Engine {
  maker: string;
  name: string;
  /** Pounds, of one engine; null when the registry only names the series. */
  thrust: number | null;
}

/** A plane's engine, tidied: GE, GEnx-1B, 76,700 for "GENX-1B74/75/". Null when the registry's makes no sense on the type. */
export function engineOf(
  typeCode: string,
  engine: { maker: string; model: string; thrust: number },
): Engine | null {
  const maker = engineMakerOf(engine.maker, engine.model);
  const name =
    maker === undefined ? undefined : ENGINES.find(({ types }) => types.test(typeCode))?.by[maker];
  // The 767s with Pratt & Whitney's older engine.
  const older = name === 'PW4000' && engine.model.startsWith('JT9D') ? 'JT9D' : name;
  if (maker === undefined || older === undefined) {
    return null;
  }
  // "CFM56 SERIES" covers engines of many strengths.
  const exact = engine.thrust > 0 && !engine.model.includes('SER');
  return { maker, name: older, thrust: exact ? engine.thrust : null };
}

/** The airlines whose planes are told apart, by how the registry writes them. */
const REGISTERED_AS: [string, string][] = [
  ['UNITED AIRLINES', 'UAL'],
  ['DELTA AIR LINES', 'DAL'],
  ['DELTA AIRLINES', 'DAL'],
  ['AMERICAN AIRLINES', 'AAL'],
  ['SOUTHWEST AIRLINES', 'SWA'],
  ['JETBLUE AIRWAYS', 'JBU'],
  ['JET BLUE AIRWAYS', 'JBU'],
  ['ALASKA AIRLINES', 'ASA'],
  ['HAWAIIAN AIRLINES', 'HAL'],
  ['FRONTIER AIRLINES', 'FFT'],
];

/**
 * Many planes are registered to a trustee or a lessor, not to the airline.
 * Then the airline is known by the letters it ends its tail numbers with.
 */
const TAIL_LETTERS: Record<string, string> = {
  UA: 'UAL',
  DL: 'DAL',
  DN: 'DAL',
  DU: 'DAL',
  DX: 'DAL',
  DZ: 'DAL',
  NW: 'DAL',
  AA: 'AAL',
  AN: 'AAL',
  MC: 'AAL',
  MD: 'AAL',
  NN: 'AAL',
  US: 'AAL',
  UW: 'AAL',
  XF: 'AAL',
  WN: 'SWA',
  JB: 'JBU',
  JT: 'JBU',
  AK: 'ASA',
  AS: 'ASA',
  HA: 'HAL',
  FR: 'FFT',
};
const HELD_FOR_OTHERS = /TRUST|BANK|LEAS|LESSOR/u;

/** The airline a plane flies for (ICAO), from who it's registered to; null when it can't be told. */
export function airlineOf(registrant: string, registration: string): string | null {
  const own = REGISTERED_AS.find(([name]) => registrant.startsWith(name));
  if (own !== undefined) {
    return own[1];
  }
  const letters = /[A-Z]*$/u.exec(registration.slice(1))?.[0] ?? '';
  return HELD_FOR_OTHERS.test(registrant) ? (TAIL_LETTERS[letters] ?? null) : null;
}

const isoDate = (faa: string): string | null =>
  /^\d{8}$/u.test(faa) ? `${faa.slice(0, 4)}-${faa.slice(4, 6)}-${faa.slice(6)}` : null;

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
];

/** aircraft.json's rows (COLUMNS), by tail number. */
export function buildAircraft(registry: Registry): (string | number | null)[][] {
  const models = new Map(
    [...rowsOf(registry.models)].map((row) => [row('CODE'), typeCodeOf(row('MFR'), row('MODEL'))]),
  );
  const engines = new Map(
    [...rowsOf(registry.engines)].map((row) => [
      row('CODE'),
      { maker: row('MFR'), model: row('MODEL'), thrust: Number(row('THRUST')) },
    ]),
  );
  const rows: (string | number | null)[][] = [];
  for (const row of rowsOf(registry.master)) {
    const typeCode = models.get(row('MFR MDL CODE'));
    if (typeCode === undefined) {
      continue;
    }
    const registration = `N${row('N-NUMBER')}`;
    const fitted = engines.get(row('ENG MFR MDL'));
    const engine = fitted === undefined ? null : engineOf(typeCode, fitted);
    rows.push([
      registration,
      typeCode,
      Number(row('YEAR MFR')) || null,
      isoDate(row('AIR WORTH DATE')),
      row('SERIAL NUMBER') || null,
      row('MODE S CODE HEX') || null,
      engine?.maker ?? null,
      engine?.name ?? null,
      engine?.thrust ?? null,
      airlineOf(row('NAME'), registration),
    ]);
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
  });
  // One plane per line, so a rebuild's diff reads plane by plane.
  const lines = rows.map((row) => `  ${JSON.stringify(row)}`).join(',\n');
  writeFileSync(
    OUT,
    `{\n"asOf": ${JSON.stringify(asOf)},\n"columns": ${JSON.stringify(COLUMNS)},\n"rows": [\n${lines}\n]\n}\n`,
  );
  console.log(`aircraft.json: ${String(rows.length)} planes`);
}
