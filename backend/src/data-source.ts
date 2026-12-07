import { badInput } from './errors.js';

// Which data source a request, a poll or a row belongs to (docs/DESIGN.md,
// "Data sources"). Live is `live`: what FLIGHT_PROVIDER configures, the real
// flights. Preview is `preview`: the fake provider's made-up flights, free,
// never the real provider. Every table that holds flight data or the owner's
// state has a `data_source` column in its keys, and every query names one. A
// data source is a text key, not a flag, so more preview ones can come later
// (`preview:<device>`, one per device on a public Preview Server): isPreview
// is the one test of "preview".

export type DataSource = string;

export const LIVE: DataSource = 'live';
export const PREVIEW: DataSource = 'preview';
/**
 * The AeroAPI mock's (src/aeroapi-mock/): AeroAPI's adapter, priced and
 * capped as live is, against flights that move with our clock. Not a preview.
 */
export const MOCK: DataSource = 'mock';

/** The request header that picks the data source: `preview`, `mock`, or `live` (the default). */
export const MODE_HEADER = 'x-flights-mode';

/** Whether a data source is a preview one: answered by the fake provider, free, seeded. */
export const isPreview = (dataSource: DataSource): boolean =>
  dataSource === PREVIEW || dataSource.startsWith(`${PREVIEW}:`);

/**
 * Whether a data source is one device's sandbox on a Preview Server
 * (`preview:<device>`: preview/sandbox.ts), not the shared preview: what the
 * idle sandboxes' cleanup may delete, and a device in one is its device's own.
 */
export const isSandbox = (dataSource: DataSource): boolean => dataSource.startsWith(`${PREVIEW}:`);

/**
 * The data source X-Flights-Mode asks for: absent or `live` is live,
 * `preview` Preview, `mock` the AeroAPI mock's;
 * anything else is BAD_INPUT.
 */
export function dataSourceFrom(header: string | string[] | undefined): DataSource {
  const raw = Array.isArray(header) ? header.join(',') : (header ?? '');
  const value = raw.trim().toLowerCase();
  if (value === '' || value === LIVE) {
    return LIVE;
  }
  if (value === PREVIEW) {
    return PREVIEW;
  }
  if (value === MOCK) {
    return MOCK;
  }
  throw badInput(`X-Flights-Mode can be “live”, “preview” or “mock”, not “${raw.slice(0, 40)}”.`);
}
