// Builds the reference data the backend seeds its airports and airlines
// tables from (backend/src/reference/data/). Run by hand when the sources
// change, then commit what it writes:
//
//   curl -sSLfo /tmp/airports.csv https://davidmegginson.github.io/ourairports-data/airports.csv
//   node scripts/build-reference.ts --airports /tmp/airports.csv \
//     --airlines <deplane-ios>/App/Resources/airlines.json
//
// Airports: OurAirports (public domain), only those with an ICAO code and
// either scheduled service or an IATA code: the ones an airline flight can
// leave from. OurAirports has no time zone, so each airport's IANA zone is
// looked up from its coordinates here (tz-lookup), once, rather than asked of
// the provider at run time.
//
// Airlines: the iPhone app's bundled list, written by hand for Deplane: each
// airline's IATA and ICAO codes, name and country, and nothing more. The
// backend fills an airline it doesn't know from the provider, lazily, keeping
// the same four.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import tzLookup from '@photostructure/tz-lookup';
import { parse } from 'csv-parse/sync';
import { z } from 'zod';

const OUT = new URL('../backend/src/reference/data/', import.meta.url);

const Row = z.object({
  type: z.string(),
  name: z.string(),
  latitude_deg: z.string(),
  longitude_deg: z.string(),
  iso_country: z.string(),
  municipality: z.string(),
  scheduled_service: z.string(),
  icao_code: z.string(),
  iata_code: z.string(),
  gps_code: z.string(),
  local_code: z.string(),
  ident: z.string(),
});

const AIRPORT_TYPES = new Set(['large_airport', 'medium_airport', 'small_airport']);
const ICAO = /^[A-Z]{4}$/u;

/** The airport's ICAO code: OurAirports' icao_code, else its gps_code or ident when they are one. */
function icaoOf(row: z.infer<typeof Row>): string | undefined {
  return [row.icao_code, row.gps_code, row.ident].find((code) => ICAO.test(code));
}

const round = (value: number): number => Math.round(value * 10_000) / 10_000;

/**
 * tz-lookup's answer where it gives the wrong clock: Bahrain's airport, on
 * the coast, falls in Iran's zone in its coarse map (half an hour out). The
 * iPhone app's scripts/airports/build-airports.ts fixes the same one.
 */
const ZONE_FIXES: Record<string, string> = { OBBI: 'Asia/Bahrain' };

export function buildAirports(csv: string): { columns: string[]; rows: unknown[][] } {
  const records = z.array(Row).parse(parse(csv, { columns: true, skip_empty_lines: true }));
  const seen = new Set<string>();
  const rows: unknown[][] = [];
  for (const row of records) {
    const icao = icaoOf(row);
    const flown = row.scheduled_service === 'yes' || row.iata_code !== '';
    if (icao === undefined || !flown || !AIRPORT_TYPES.has(row.type) || seen.has(icao)) {
      continue;
    }
    seen.add(icao);
    const latitude = Number(row.latitude_deg);
    const longitude = Number(row.longitude_deg);
    rows.push([
      icao,
      row.iata_code || null,
      // The FAA's LID, for US airports that have one besides their ICAO.
      row.iso_country === 'US' && row.local_code !== '' && row.local_code !== icao
        ? row.local_code
        : null,
      row.name,
      row.municipality || null,
      row.iso_country || null,
      round(latitude),
      round(longitude),
      ZONE_FIXES[icao] ?? tzLookup(latitude, longitude),
    ]);
  }
  rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return {
    columns: ['icao', 'iata', 'lid', 'name', 'city', 'countryCode', 'latitude', 'longitude', 'tz'],
    rows,
  };
}

const BundledAirline = z.object({
  code: z.string(),
  icao: z.string(),
  name: z.string(),
  country: z.string().optional(),
});
export function buildAirlines(bundled: string): unknown[] {
  return z
    .array(BundledAirline)
    .parse(JSON.parse(bundled))
    .map((airline) => ({
      icao: airline.icao,
      iata: airline.code,
      name: airline.name,
      country: airline.country ?? null,
    }))
    .toSorted((a, b) => a.icao.localeCompare(b.icao));
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      airports: { type: 'string' },
      airlines: { type: 'string' },
    },
  });
  if (values.airports !== undefined) {
    const airports = buildAirports(readFileSync(values.airports, 'utf8'));
    // One airport per line, so a rebuild's diff reads airport by airport.
    const lines = airports.rows.map((row) => `  ${JSON.stringify(row)}`).join(',\n');
    writeFileSync(
      new URL('airports.json', OUT),
      `{\n"columns": ${JSON.stringify(airports.columns)},\n"rows": [\n${lines}\n]\n}\n`,
    );
    console.log(`airports.json: ${airports.rows.length} airports`);
  }
  if (values.airlines !== undefined) {
    const airlines = buildAirlines(readFileSync(values.airlines, 'utf8'));
    const lines = airlines.map((airline) => `  ${JSON.stringify(airline)}`).join(',\n');
    writeFileSync(new URL('airlines.json', OUT), `[\n${lines}\n]\n`);
    console.log(`airlines.json: ${airlines.length} airlines`);
  }
}
