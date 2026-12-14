import { gzipSync } from 'node:zlib';

import type { Checked } from './airport-layouts.service.js';
import { fetchLayout, type Fetcher } from './fetch-layout.js';
import { overpassFetch } from './guard.js';
import type { Layout } from './layout.js';
import { namesWithGates } from './terminals.js';
import { verdictOf } from './verdict.js';

// `cli layouts check <ICAO...>`: an airport's layout fetched from Overpass,
// summed up and judged as a server would (verdict.ts), to see what an
// airport would get (docs/airport-layouts.md, "Adding an airport"). Needs no
// database, and stores nothing. Under tests and CI it never reaches Overpass
// (guard.ts). `cli layouts list` (list-cli.ts) shows what this server has
// checked.

const USAGE = `Usage:
  cli layouts check <ICAO...>   fetch each airport's layout from Overpass (OVERPASS_URL) and say
                                what's in it (gates, gates in a terminal, stands, size, terminals)
                                and whether a server would serve it
  cli layouts list              every airport this server has checked: usable, why not, gates, when
  (docs/airport-layouts.md)`;

/** What `cli layouts list` prints: one line per checked airport. */
export function listReport(rows: Checked[]): string {
  if (rows.length === 0) {
    return 'No airport checked yet.';
  }
  return rows
    .map((row) =>
      [
        row.icao.padEnd(5),
        (row.usable ? 'usable' : 'not usable').padEnd(11),
        `${String(row.gates)} gates`.padEnd(10),
        `fetched ${row.fetchedAt.toISOString().slice(0, 16).replace('T', ' ')}`,
        ...(row.why === null ? [] : [row.why]),
      ].join(' '),
    )
    .join('\n');
}

const DEFAULT_OVERPASS = 'https://overpass-api.de/api/interpreter';

const kb = (bytes: number): string => `${String(Math.round(bytes / 1024))} KB`;

/** About what the API serves for the layout: everything but the stands. */
function servedBytes(layout: Layout): { plain: number; gzip: number } {
  const { stands: _stands, ...served } = layout;
  const json = Buffer.from(JSON.stringify(served));
  return { plain: json.length, gzip: gzipSync(json).length };
}

/** What `check` prints for one airport's layout. */
function summary(icao: string, elements: number, dataAsOf: Date | null, layout: Layout): string {
  const withGates = namesWithGates(layout);
  const placed = layout.gates.filter((gate) => gate.terminal !== null).length;
  const size = servedBytes(layout);
  const gatesIn = (name: string) => layout.gates.filter((gate) => gate.terminal === name).length;
  const names = [...new Set(layout.terminals.flatMap((area) => area.name ?? []))];
  const unnamed = layout.terminals.filter((area) => area.name === null).length;
  const verdict = verdictOf(layout);
  return [
    `${icao}: ${String(elements)} elements, data as of ${dataAsOf?.toISOString().slice(0, 10) ?? 'unknown'}`,
    `  ${verdict.usable ? 'usable' : `not usable: ${verdict.why ?? ''}`}`,
    `  gates ${String(layout.gates.length)}, in a terminal ${String(placed)}, stands ${String(layout.stands.length)}`,
    `  served ${kb(size.plain)} (${kb(size.gzip)} gzipped)`,
    `  terminals (${String(names.length)} named, ${String(unnamed)} unnamed):`,
    ...names.map((name) =>
      withGates.has(name)
        ? `    ${name}: ${String(gatesIn(name))} gate(s)`
        : `    ${name}: no gates (drawn as a building)`,
    ),
  ].join('\n');
}

/** Runs `layouts <args>`; the exit code. */
export async function runLayoutsCommand(
  args: string[],
  print: (line: string) => void = console.log,
  fetcher: Fetcher = overpassFetch(),
  url: string = process.env['OVERPASS_URL'] ?? DEFAULT_OVERPASS,
): Promise<number> {
  const [verb, ...icaos] = args;
  if (verb !== 'check' || icaos.length === 0) {
    print(USAGE);
    return 2;
  }
  let failed = 0;
  for (const icao of icaos.map((code) => code.toUpperCase())) {
    try {
      const { layout, dataAsOf, elements } = await fetchLayout(fetcher, url, icao);
      print(summary(icao, elements, dataAsOf, layout));
    } catch (error) {
      failed += 1;
      print(`${icao}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return failed === 0 ? 0 : 1;
}
