import { Module } from '@nestjs/common';

import { ApiKeysModule } from '../api-keys/api-key.js';
import { DatabaseModule } from '../core/database/index.js';
import { FlightsModule } from '../flights/flights.module.js';
import { IrohModule } from '../iroh/iroh.module.js';
import { PushCoreModule } from '../push/push-core.module.js';
import { UsersModule } from '../users/users.module.js';
import { INVITES_EXPORTS, INVITES_PROVIDERS } from './providers.js';

/**
 * Invites, flight shares and friends' flights, and the people on the server
 * (docs/DESIGN.md, "Users", "Friends' flights"): what the API's people and
 * friends fields use (graphql/people.resolver.ts) and POST /api/pair redeems
 * an invite's code with (pairing/).
 */
@Module({
  imports: [DatabaseModule, ApiKeysModule, IrohModule, UsersModule, FlightsModule, PushCoreModule],
  providers: INVITES_PROVIDERS,
  exports: INVITES_EXPORTS,
})
export class InvitesModule {}
