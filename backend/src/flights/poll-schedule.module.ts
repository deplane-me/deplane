import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '../env.js';
import { POLL_SCHEDULE, scheduleFrom } from './poll-schedule.js';

/**
 * The poll schedule the app runs on (poll-schedule.ts): the shipped table,
 * or POLL_SCHEDULE_JSON over it (env.ts has already checked it). Global: the
 * planner, the conditions fetch, the search cache, Live Activities' stale
 * dates and the audit checks all read the same one.
 */
@Global()
@Module({
  providers: [
    {
      provide: POLL_SCHEDULE,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        scheduleFrom(config.get('POLL_SCHEDULE_JSON', { infer: true })),
    },
  ],
  exports: [POLL_SCHEDULE],
})
export class PollScheduleModule {}
