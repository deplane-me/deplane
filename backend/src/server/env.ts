import { z } from 'zod';

// The environment variables serverInfo reads (SERVERS-CONTRACT.md), part of
// EnvSchema (src/env.ts, which also checks ROUTE_URLS parses: routes.ts).
export const SERVER_ENV = {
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
};
