import { AeroApiMockModule } from '../aeroapi-mock/aeroapi-mock.module.js';
import { DatabaseModule } from '../core/database/index.js';
import { EventsModule } from '../events/events.module.js';
import { FlightsModule } from '../flights/flights.module.js';
import { InvitesModule } from '../invites/invites.module.js';
import { IrohModule } from '../iroh/iroh.module.js';
import { PairingModule } from '../pairing/pairing.module.js';
import { SandboxesModule } from '../preview/sandboxes.module.js';
import { KeyTestModule } from '../providers/aeroapi/key-test.module.js';
import { PushModule } from '../push/push.module.js';

/** The feature modules whose services the resolvers use: flights, pushes, Iroh, pairing, the key test, the AeroAPI mock's clock, a sandbox's controls, and the database (the server query's version). */
export const FEATURES = [
  DatabaseModule,
  FlightsModule,
  PushModule,
  IrohModule,
  PairingModule,
  InvitesModule,
  KeyTestModule,
  AeroApiMockModule,
  SandboxesModule,
];

/**
 * Imported after GraphQL's module: GET /api/events (events/). Nest stops
 * modules of one depth in the reverse of their order, so the open event
 * streams end before Apollo waits (up to 10 s) for the HTTP server's
 * connections to close.
 */
export const LAST = [EventsModule];
