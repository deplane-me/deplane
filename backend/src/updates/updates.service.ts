import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '../env.js';
import { underTest } from '../providers/aeroapi/guard.js';
import { apiVersionInfo } from '../server/api-version.js';
import { type Fetcher, UpdateCheck, type Updates, updatesOf } from './update-check.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** The first check, a little after the server starts, so it doesn't slow the start. */
const FIRST_AFTER_MS = MINUTE;
/** Then every 6 hours: 4 requests a day, far under GitHub's 60 an hour. */
const EVERY_MS = 6 * HOUR;
/** After a check that failed (offline, rate-limited), sooner. */
const RETRY_AFTER_MS = HOUR;

/** UPDATE_CHECK: on unless set off, or unset under tests and CI. */
const updateCheckOn = (value: 'on' | 'off' | undefined, testing = underTest()): boolean =>
  value === undefined ? !testing : value === 'on';

/** Under tests and CI, GitHub is never asked: a test hands `check` a fetch of its own. */
const refused: Fetcher = () => Promise.reject(new Error('GitHub isn’t asked under tests and CI'));

/**
 * Whether a newer release is out (update-check.ts), for Settings and the
 * API (serverInfo.updates): GitHub's releases, asked a minute after the
 * start and every 6 hours after (an hour after one that failed), kept in
 * memory. Informs only: the server never updates itself. UPDATE_CHECK=off
 * turns it off.
 */
@Injectable()
export class UpdatesService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('Updates');
  private readonly enabled: boolean;
  private readonly checker: UpdateCheck;
  private timer: NodeJS.Timeout | undefined;

  constructor(config: ConfigService<Env, true>) {
    this.enabled = updateCheckOn(config.get('UPDATE_CHECK', { infer: true }));
    this.checker = new UpdateCheck(underTest() ? refused : (url, init) => fetch(url, init));
  }

  onApplicationBootstrap(): void {
    if (this.enabled && !underTest()) {
      this.schedule(FIRST_AFTER_MS);
    }
  }

  onModuleDestroy(): void {
    clearTimeout(this.timer);
  }

  /** What the API answers: this server's release against the last check. */
  updates(): Updates {
    return updatesOf(apiVersionInfo().release, this.enabled ? this.checker.state : null);
  }

  /** One check now (the timer's; a test's, with a fetch of its own). */
  async check(fetcher?: Fetcher): Promise<Updates> {
    const state = await this.checker.check(fetcher);
    if (state.error !== null) {
      this.logger.warn(`Couldn’t check for a newer release: ${state.error}`);
    }
    return this.updates();
  }

  private schedule(ms: number): void {
    this.timer = setTimeout(() => {
      void this.check().then(() => {
        this.schedule(this.checker.state.error === null ? EVERY_MS : RETRY_AFTER_MS);
      });
    }, ms);
    this.timer.unref();
  }
}
