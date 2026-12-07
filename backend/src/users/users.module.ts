import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';

import { DatabaseModule } from '../core/database/index.js';
import { MemberGuard } from './member-guard.js';
import { OwnerKeyGuard } from './owner-key.guard.js';
import { UserKeys } from './user-keys.js';
import { Users } from './users.service.js';

/**
 * Who each key is (users.service.ts), members' keys (user-keys.ts), and what
 * a member may use: globally, GraphQL's root fields (member-guard.ts); and
 * the owner-only REST guard (owner-key.guard.ts).
 */
@Module({
  imports: [DatabaseModule],
  providers: [Users, UserKeys, OwnerKeyGuard, { provide: APP_GUARD, useClass: MemberGuard }],
  exports: [Users, UserKeys, OwnerKeyGuard],
})
export class UsersModule {}
