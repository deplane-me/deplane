import { readFileSync } from 'node:fs';

import { z } from 'zod';

// Every seeded airport's zone is one the runtime knows: a flight's id is its
// local departure date there (placement.service.ts), and a zone Intl
// refuses would leave every flight from that airport unplaced.
const AirportsFile = z.object({
  columns: z.array(z.string()),
  rows: z.array(z.array(z.unknown())),
});
const file = AirportsFile.parse(
  JSON.parse(readFileSync(new URL('data/airports.json', import.meta.url), 'utf8')),
);

/** Whether Intl.DateTimeFormat takes it as a zone. */
function accepted(zone: unknown): boolean {
  try {
    const format = new Intl.DateTimeFormat('en-US', { timeZone: String(zone) });
    return typeof zone === 'string' && format.resolvedOptions().timeZone !== '';
  } catch {
    return false;
  }
}

describe('the seeded airports’ time zones', () => {
  it('are all IANA zones Intl.DateTimeFormat accepts', () => {
    const tz = file.columns.indexOf('tz');
    const zones = [...new Set(file.rows.map((row) => row[tz]))];
    expect(zones.length).toBeGreaterThan(100);
    expect(zones.filter((zone) => !accepted(zone))).toEqual([]);
  });

  it('put Bahrain in its own zone, not Iran’s (tz-lookup’s, fixed in build-reference.ts)', () => {
    const tz = file.columns.indexOf('tz');
    expect(file.rows.find((row) => row[0] === 'OBBI')?.[tz]).toBe('Asia/Bahrain');
  });
});
