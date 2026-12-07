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
import type { Fetcher } from './github.js';
import { UpdateCheck, type Updates, updatesOf } from './update-check.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** The first check, a little after the server starts, so it doesn't slow the start. */
const FIRST_AFTER_MS = MINUTE;
/**
 * Then every hour, worked or not: a release shows within the hour of coming
 * out. One request an hour (an unchanged list is a 304, still counted
 * without a sign-in), plus one or two once per release for a build of main
 * that needs its tag's commit (update-check.ts): far under GitHub's 60 an
 * hour for an address, even with a few servers behind it.
 */
const EVERY_MS = HOUR;

/** How long before the next check, after `done` checks since the start: a minute, then an hour each. */
export const delayBefore = (done: number): number => (done === 0 ? FIRST_AFTER_MS : EVERY_MS);

/** UPDATE_CHECK: on unless set off, or unset under tests and CI. */
const updateCheckOn = (value: 'on' | 'off' | undefined, testing = underTest()): boolean =>
  value === undefined ? !testing : value === 'on';

/** Under tests and CI, GitHub is never asked: a test hands `check` a fetch of its own. */
const refused: Fetcher = () => Promise.reject(new Error('GitHub isn’t asked under tests and CI'));

/**
 * Whether a newer release is out (update-check.ts), for Settings and the
 * API (serverInfo.updates): GitHub's releases, asked a minute after the
 * start and every hour after, kept in memory. Informs only: the server
 * never updates itself. UPDATE_CHECK=off turns it off.
 */
@Injectable()
export class UpdatesService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('Updates');
  private readonly enabled: boolean;
  private readonly build: string;
  private readonly checker: UpdateCheck;
  private timer: NodeJS.Timeout | undefined;
  private done = 0;

  constructor(config: ConfigService<Env, true>) {
    this.enabled = updateCheckOn(config.get('UPDATE_CHECK', { infer: true }));
    this.build = config.get('IMAGE', { infer: true });
    this.checker = new UpdateCheck(
      underTest() ? refused : (url, init) => fetch(url, init),
      undefined,
      { release: apiVersionInfo().release, build: this.build },
    );
  }

  onApplicationBootstrap(): void {
    if (this.enabled && !underTest()) {
      this.schedule();
    }
  }

  onModuleDestroy(): void {
    clearTimeout(this.timer);
  }

  /** What the API answers: this server's release against the last check. */
  updates(): Updates {
    return updatesOf(
      apiVersionInfo().release,
      this.enabled ? this.checker.state : null,
      this.build,
    );
  }

  /** One check now (the timer's; a test's, with a fetch of its own). */
  async check(fetcher?: Fetcher): Promise<Updates> {
    const state = await this.checker.check(fetcher);
    if (state.error !== null) {
      this.logger.warn(`Couldn’t check for a newer release: ${state.error}`);
    }
    return this.updates();
  }

  private schedule(): void {
    this.timer = setTimeout(() => {
      void this.check().then(() => {
        this.done += 1;
        this.schedule();
      });
    }, delayBefore(this.done));
    this.timer.unref();
  }
}
