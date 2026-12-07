import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { ApiKeysModule } from '../api-keys/api-key.js';
import { AuditTrail } from '../audit/trail.service.js';
import { DatabaseModule } from '../core/database/index.js';
import { EnvSchema } from '../env.js';
import { IrohIdentity } from '../iroh/identity.service.js';
import { PairedDevices } from './devices.service.js';
import { PAIRING_PROVIDERS } from './providers.js';

/**
 * What `cli pair`, `cli pairing status` and `cli devices` (cli.ts) need: the
 * environment, the database, the keys, the Iroh identity (for the ticket),
 * the trail and the paired devices. Not IrohService: in the pod, where the
 * CLI runs with the Deployment's IROH=on, a second endpoint with the same id
 * would take the phone's connections from the app's.
 */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validationSchema: EnvSchema }),
    DatabaseModule,
    ApiKeysModule,
  ],
  providers: [IrohIdentity, AuditTrail, ...PAIRING_PROVIDERS, PairedDevices],
})
export class PairCliModule {}
