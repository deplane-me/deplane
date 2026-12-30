import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';

import { ApiKeysModule } from '../api-keys/api-key.js';
import { DatabaseModule } from '../core/database/index.js';
import { PreviewServerGuard } from '../preview/preview.js';
import { SANDBOX_PROVIDERS } from '../preview/sandbox-providers.js';
import { UsersModule } from '../users/users.module.js';
import { Access } from './access.js';
import { AccessGuard } from './guard.js';

/**
 * Who may use the API (access.ts), for GraphQL's context and @FlightsAccess()
 * routes (guard.ts); and, global, what a Preview Server answers at all
 * (preview/preview.ts: only what a phone uses) and what a member may
 * (users/: UsersModule's guard).
 */
@Module({
  imports: [DatabaseModule, ApiKeysModule, UsersModule],
  providers: [
    Access,
    AccessGuard,
    ...SANDBOX_PROVIDERS,
    { provide: APP_GUARD, useClass: PreviewServerGuard },
  ],
  exports: [Access, AccessGuard, UsersModule],
})
export class AccessModule {}
