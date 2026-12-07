import { z } from 'zod/mini';

// Which data source the backend answers from (X-Flights-Mode, backend/src/data-source.ts):
// `live` the real provider, the one the server itself polls; `preview` its
// built-in preview (the fake provider's flights, free); `mock` the AeroAPI
// mock's. The page asks live unless the URL says `?mode=preview` (or mock):
// the root route's search param (routes/__root.tsx), kept on every link.

const MODES = ['live', 'preview', 'mock'] as const;
export type Mode = (typeof MODES)[number];

/** The root route's search params: `?mode=`, live when absent. */
export const RootSearch = z.object({ mode: z.optional(z.enum(MODES)) });
