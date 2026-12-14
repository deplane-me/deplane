import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import type { AirportLayouts } from './airport-layouts.service.js';
import { againstReport, type Census, censusOf, censusReport } from './census.js';
import type { MatchCounter } from './match-counter.service.js';
import { matchesReport } from './matches-report.js';
import { sheetHtml } from './sheet.js';

// `cli layouts matches|census|sheet` (list-cli.ts runs them against
// DATABASE_URL): what they read, and what they print or write.

type Print = (line: string) => void;

/** `matches [--days 30] [--source live] [ICAO...]`: how flights' gates and terminals matched. */
export async function matchesCommand(
  counter: MatchCounter,
  db: Parameters<MatchCounter['stats']>[0],
  args: string[],
  print: Print,
): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      days: { type: 'string', default: '30' },
      source: { type: 'string', default: 'live' },
    },
  });
  const airports = positionals.map((code) => code.toUpperCase());
  print(matchesReport(await counter.stats(db, values.source, Number(values.days), airports)));
  return 0;
}

/** `census [--json out.json] [--against previous.json] [--fetch] [ICAO...]`: the stored (or fresh) layouts, as the matchers see them. */
export async function censusCommand(
  layouts: AirportLayouts,
  args: string[],
  print: Print,
): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      json: { type: 'string' },
      against: { type: 'string' },
      fetch: { type: 'boolean', default: false },
    },
  });
  const wanted = positionals.map((code) => code.toUpperCase());
  const rows = values.fetch
    ? await Promise.all(
        wanted.map(async (icao) => ({ icao, layout: await layouts.fetchOnly(icao) })),
      )
    : (await layouts.stored()).filter((row) => wanted.length === 0 || wanted.includes(row.icao));
  const found: Census[] = rows.map((row) => censusOf(row.icao, row.layout));
  if (values.json !== undefined) {
    writeFileSync(values.json, `${JSON.stringify(found, null, 2)}\n`);
  }
  if (values.against === undefined) {
    print(found.map((each) => censusReport(each)).join('\n'));
  } else {
    // A previous census's JSON, as this command wrote it.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const before = JSON.parse(readFileSync(values.against, 'utf8')) as Census[];
    print(againstReport(before, found));
  }
  return 0;
}

/** `sheet out.html`: a thumbnail of every usable stored airport. */
export async function sheetCommand(
  layouts: AirportLayouts,
  [out]: string[],
  print: Print,
): Promise<number> {
  if (out === undefined) {
    print('Usage: cli layouts sheet <out.html>');
    return 2;
  }
  const usable = (await layouts.stored()).filter((row) => row.usable);
  writeFileSync(out, sheetHtml(usable));
  print(`${out}: ${String(usable.length)} airport(s)`);
  return 0;
}
