import { MockClockResolver } from '../aeroapi-mock/mock-clock.resolver.js';
import { ActivityResolver } from './activity.resolver.js';
import { AuditResolver } from './audit.resolver.js';
import { IrohResolver } from './iroh.resolver.js';
import { KeyTestResolver } from './key-test.resolver.js';
import { PEOPLE_RESOLVERS } from './people.resolvers.js';
import { ServerInfoResolver } from './server-info.resolver.js';
import { SERVER_RESOLVERS } from './server.resolver.js';
import { SettingsResolver } from './settings.resolver.js';
import { SetupResolver } from './setup.resolver.js';

/**
 * The resolvers for what's added beyond the app's contract, printed last
 * (resolvers.ts): the audit trail and its daily sums, Iroh
 * (IROH-CONTRACT.md), pairing (PAIRING-CONTRACT.md), testing a FlightAware
 * key, the mock data source's clock (src/aeroapi-mock/) and the server process
 * itself. Imported where audit.resolver.ts was, so the schema prints its types
 * in the same order.
 */
export const EXTRA_RESOLVERS = [
  AuditResolver,
  ActivityResolver,
  IrohResolver,
  ...PEOPLE_RESOLVERS,
  KeyTestResolver,
  MockClockResolver,
  ...SERVER_RESOLVERS,
  ServerInfoResolver,
  SettingsResolver,
  SetupResolver,
];
