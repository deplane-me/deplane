import { Module } from '@nestjs/common';

import { ServerInfoService } from '../server/server-info.service.js';
import { PairingBootstrap } from './bootstrap.service.js';
import { PairedDevices } from './devices.service.js';
import { PAIRING_IMPORTS } from './imports.js';
import { PairingController } from './pairing.controller.js';
import { PAIRING_PROVIDERS } from './providers.js';

/**
 * Pairing (PAIRING-CONTRACT.md): codes made by GraphQL's createPairing, the
 * CLI or the first start, redeemed at POST /api/pair, and the paired
 * devices' keys. The Iroh ticket comes from IrohModule's identity.
 */
@Module({
  imports: PAIRING_IMPORTS,
  // ServerInfoService (server/): what POST /api/pair and serverInfo say about
  // this server, routes and all; here beside the Iroh ticket it reads.
  providers: [...PAIRING_PROVIDERS, PairedDevices, PairingBootstrap, ServerInfoService],
  controllers: [PairingController],
  // PairingService among PAIRING_PROVIDERS.
  exports: [...PAIRING_PROVIDERS, PairedDevices, ServerInfoService],
})
export class PairingModule {}
