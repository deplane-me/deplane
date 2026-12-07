import { ApiKeysModule } from '../api-keys/api-key.js';
import { DatabaseModule } from '../core/database/index.js';
import { InvitesModule } from '../invites/invites.module.js';
import { IrohModule } from '../iroh/iroh.module.js';
import { ProvidersModule } from '../providers/providers.module.js';

/**
 * What PairingModule imports: InvitesModule because POST /api/pair redeems
 * an invite's code too, IrohModule for the ticket, and ProvidersModule for
 * serverInfo (ServerInfoService), which offers Live while live's provider is
 * real.
 */
export const PAIRING_IMPORTS = [
  DatabaseModule,
  ApiKeysModule,
  IrohModule,
  InvitesModule,
  ProvidersModule,
];
