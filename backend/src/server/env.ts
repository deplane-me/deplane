import { z } from 'zod';

import { LAYOUTS_ENV } from '../airport-layouts/env.js';

// The environment variables serverInfo reads (SERVERS-CONTRACT.md; UPDATE_CHECK
// for its updates, updates/updates.service.ts), and the airports' layouts'
// (airport-layouts/env.ts), part of EnvSchema (src/env.ts, which also checks
// ROUTE_URLS parses: routes.ts).
export const SERVER_ENV = {
  ...LAYOUTS_ENV,
  ROUTE_LABEL: z
    .string()
    .min(1)
    .max(60)
    .default('Local network')
    .describe("What the app calls PUBLIC_URL's route in serverInfo's routes"),
  ROUTE_URLS: z
    .string()
    .optional()
    .describe(
      'More addresses the app may reach the server at, after PUBLIC_URL, as label=url pairs separated by commas: "Home network=http://192.168.1.20:3375". Unset: none',
    ),
  SERVER_NAME: z
    .string()
    .min(1)
    .max(60)
    .optional()
    .describe(
      'The name the app shows for this server (serverInfo.name). Unset: one for the platform (PLATFORM): Kubernetes, Docker, Mac or Deplane',
    ),
  PLATFORM: z
    .enum(['kubernetes', 'docker', 'macos', 'other'])
    .default('other')
    .describe(
      'What runs this server, as serverInfo.platform says: kubernetes, docker, macos or other',
    ),
  UPDATE_CHECK: z
    .enum(['on', 'off'])
    .optional()
    .describe(
      'Whether the server asks GitHub every hour for the latest release, to say in Settings and the API when a newer one is out (it never updates itself). Only plain requests for the list of releases (and which commit a release’s tag is) go to GitHub, nothing about you or the server. Unset: on, but off under tests and CI',
    ),
};
