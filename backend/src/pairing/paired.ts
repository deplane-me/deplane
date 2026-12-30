import { z } from 'zod';

// What POST /api/pair takes and answers (pairing.controller.ts). A phone with
// a new key is told the same by POST /api/trial (trial/trial.controller.ts).

export const PairRequestSchema = z
  .object({
    code: z.string().max(64).describe('The pairing code, as shown (K7QM-3XPD-9T4B) or typed'),
    deviceName: z
      .string()
      .max(200)
      .optional()
      .describe('What the phone calls itself; the key is named after it (60 characters)'),
    client: z
      .enum(['phone', 'browser'])
      .optional()
      .describe(
        'Who is redeeming: the phone app (the default), or a browser signing in to the web UI, whose key is named browser: … and isn’t counted as a phone',
      ),
  })
  .meta({ id: 'PairRequest' });

export type PairRequest = z.infer<typeof PairRequestSchema>;

export const PairErrorSchema = z
  .object({ error: z.enum(['INVALID_CODE', 'RATE_LIMITED']) })
  .meta({ id: 'PairError' });

export type PairError = z.infer<typeof PairErrorSchema>;

export const PairedSchema = z
  .object({
    apiKey: z.string().describe('The phone’s own key (scope flights), shown this once'),
    keyId: z.uuid(),
    ticket: z.string().nullable().describe('The Iroh ticket; null with IROH=off'),
    url: z.string().nullable().describe('PUBLIC_URL; null when unset'),
    server: z
      .object({
        id: z.uuid().describe('Stable for this server’s database'),
        name: z.string(),
        platform: z.enum(['kubernetes', 'docker', 'macos', 'other']),
        build: z
          .string()
          .describe('The build: the image tag CI baked in (IMAGE), or unknown; for showing'),
        version: z.string().describe('Deprecated: `build` again, which iOS 1.0 can’t pair without'),
        apiVersion: z
          .int()
          .describe('The API this server speaks (docs/api-versioning.md); absent: API 0'),
        oldestApiVersion: z.int().describe('The oldest app API this server still answers'),
        release: z.string().describe('The release people see, from package.json: 0.1.0'),
        dataSources: z.array(z.enum(['LIVE', 'PREVIEW', 'MOCK'])),
        routes: z.array(
          z.object({
            kind: z.enum(['URL', 'IROH']),
            address: z.string().describe('An http(s) URL or an Iroh ticket'),
            label: z.string(),
          }),
        ),
      })
      .describe('This server, as GraphQL’s serverInfo answers (SERVERS-CONTRACT.md)')
      .meta({ id: 'ServerInfo' }),
    user: z
      .object({ id: z.uuid(), name: z.string(), role: z.enum(['MEMBER']) })
      .nullable()
      .optional()
      .describe(
        'An invite’s (or a flight share’s, or a member’s own device code’s): the member this phone is now. Null or absent for a pairing code: the owner’s phone',
      ),
    follow: z
      .object({
        flightId: z.string(),
        sharedBy: z.object({ id: z.uuid(), name: z.string() }),
      })
      .nullable()
      .optional()
      .describe(
        'A flight share’s: the flight the new member now follows (in friendsFlights), and who shared it',
      ),
    follows: z
      .array(
        z.object({
          flightId: z.string(),
          sharedBy: z.object({ id: z.uuid(), name: z.string() }),
        }),
      )
      .optional()
      .describe(
        'Added: every flight the new member now follows from the code (in friendsFlights): a flight share’s one (as `follow`), or those an owner’s invite shares too; empty for none. Absent for a pairing code',
      ),
  })
  .meta({ id: 'Paired' });

export type Paired = z.infer<typeof PairedSchema>;
