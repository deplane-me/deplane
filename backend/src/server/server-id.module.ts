import { Global, Module } from '@nestjs/common';

import { DatabaseModule } from '../core/database/index.js';
import { ServerId } from './server-id.service.js';

/**
 * This server's id, one for the app: what serverInfo, myFlights and every
 * push name it by. Global: PushCoreModule imports it, and pairing's
 * ServerInfoService and the resolvers get the same one.
 */
@Global()
@Module({
  imports: [DatabaseModule],
  providers: [ServerId],
  exports: [ServerId],
})
export class ServerIdModule {}
