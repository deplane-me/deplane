import { apiVersionInfo } from '../server/api-version.js';
import type { Layout } from './layout.js';
import { normalizeLayout } from './normalize.js';
import { type Fetcher, fetchFeatures } from './overpass.js';

export type { Fetcher } from './overpass.js';

/**
 * An airport's layout from Overpass at `url`, normalized, naming this
 * release in the User-Agent, and how many elements Overpass sent; throws
 * when the fetch fails.
 */
export async function fetchLayout(
  fetcher: Fetcher,
  url: string,
  icao: string,
): Promise<{ layout: Layout; dataAsOf: Date | null; elements: number }> {
  const answer = await fetchFeatures(fetcher, { url, version: apiVersionInfo().release }, icao);
  return { ...normalizeLayout(answer), elements: answer.elements.length };
}
