import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';

import { Clock } from '../clock.js';
import { DatabaseModule } from '../core/database/index.js';
import { PollScheduleModule } from '../flights/poll-schedule.module.js';
import { READERS } from './readers.js';
import { RECORDERS } from './recorders.js';
import { AuditScopeInterceptor } from './scope.interceptor.js';
import { AuditTrail } from './trail.service.js';

/**
 * The audit trail (audit.table.ts): written from everywhere a flight is
 * polled, written or pushed, through one recorder per part (recorders.ts),
 * so global; read back as timelines, checked, by the API's audit queries
 * (AuditService).
 */
@Global()
@Module({
  // The poll schedule (global too): the checks judge polling by the table the app runs on.
  imports: [DatabaseModule, PollScheduleModule],
  providers: [
    Clock,
    AuditTrail,
    ...READERS,
    ...RECORDERS,
    // A GraphQL request's resolvers share one correlation id in the trail.
    { provide: APP_INTERCEPTOR, useClass: AuditScopeInterceptor },
  ],
  exports: [AuditTrail, ...READERS, ...RECORDERS],
})
export class AuditModule {}
