import { z } from 'zod';

// The airports' layouts' environment variables (airport-layouts/,
// docs/airport-layouts.md), part of EnvSchema (src/env.ts) through
// server/env.ts's SERVER_ENV.
export const LAYOUTS_ENV = {
  AIRPORT_LAYOUTS: z
    .enum(['on', 'off'])
    .default('on')
    .describe(
      "Whether the server fetches airports' terminal and gate layouts from OpenStreetMap (Overpass) and serves them (docs/airport-layouts.md). Off: no fetch, and every layout and gate place answers null",
    ),
  OVERPASS_URL: z
    .url()
    .default('https://overpass-api.de/api/interpreter')
    .describe("The Overpass API the layouts are fetched from (OpenStreetMap's data)"),
  AIRPORT_LAYOUTS_PER_DAY: z.coerce
    .number()
    .int()
    .min(0)
    .default(50)
    .describe(
      "The most airports a day whose layouts are fetched because a saved flight uses them (not counting the built-in list), so a busy server can't flood Overpass; the rest wait for the next day's check (docs/airport-layouts.md)",
    ),
};
