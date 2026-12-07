import { Global, Module } from '@nestjs/common';

import { DatabaseModule } from '../core/database/index.js';
import { UpdatesService } from '../updates/updates.service.js';
import { ServerId } from './server-id.service.js';

/**
 * This server's id, one for the app: what serverInfo, myFlights and every
 * push name it by. Global: PushCoreModule imports it, and pairing's
 * ServerInfoService and the resolvers get the same one. With it, whether a
 * newer release of this server is out (updates/updates.service.ts), for
 * serverInfo.updates.
 */
@Global()
@Module({
  imports: [DatabaseModule],
  providers: [ServerId, UpdatesService],
  exports: [ServerId, UpdatesService],
})
export class ServerIdModule {}
