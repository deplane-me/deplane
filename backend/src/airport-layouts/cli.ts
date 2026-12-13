import { gzipSync } from 'node:zlib';

import { fetchLayout, type Fetcher } from './fetch-layout.js';
import { overpassFetch } from './guard.js';
import type { Layout } from './layout.js';
import { namesWithGates } from './terminals.js';

// `cli layouts check <ICAO...>`: an airport's layout fetched from Overpass
// and summed up, to decide whether it's worth adding to LAYOUT_AIRPORTS
// (docs/airport-layouts.md, "Adding an airport"). Needs no database, and
// stores nothing. Under tests and CI it never reaches Overpass (guard.ts).

const USAGE = `Usage:
  cli layouts check <ICAO...>   fetch each airport's layout from Overpass (OVERPASS_URL) and say
                                what's in it: gates, gates in a terminal, stands, size, terminals
  (docs/airport-layouts.md, "Adding an airport")`;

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
  return [
    `${icao}: ${String(elements)} elements, data as of ${dataAsOf?.toISOString().slice(0, 10) ?? 'unknown'}`,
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
