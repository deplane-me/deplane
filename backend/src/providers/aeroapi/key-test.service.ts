import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { Clock } from '../../clock.js';
import { LIVE } from '../../data-source.js';
import type { Env } from '../../env.js';
import { FlightsError } from '../../errors.js';
import { ServerSettings } from '../settings/settings.service.js';
import { Ledger } from '../usage/ledger.js';
import { AeroApiClient } from './client.js';
import { realProviderRefusal, underTest } from './guard.js';

type KeyTestOutcome = 'accepted' | 'refused' | 'unreachable';

export interface KeyTest {
  outcome: KeyTestOutcome;
  /** FlightAware's HTTP status; null when it didn't answer. */
  httpStatus: number | null;
  /** A sentence for Settings. */
  message: string;
  /** The key's calls and their cost this month (UTC), by FlightAware's count; null unless accepted. */
  monthCalls: number | null;
  monthCostUsd: number | null;
}

/** One test at a time per this long: a button, not an API to probe keys with. */
const EVERY_MS = 5000;

/**
 * Settings' Test Key: asks FlightAware's free GET /account/usage with a key,
 * the one typed (not saved) or the one in use (Settings' or AEROAPI_KEY),
 * through live's ledger as every call is (a $0 row and its provider.call
 * event), whatever FLIGHT_PROVIDER is: a key is tested before switching to
 * it. Its outcome is a settings.key_tested event. The key itself is never
 * logged, recorded or answered with.
 */
@Injectable()
export class KeyTestService {
  private lastAt: number | undefined;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly ledger: Ledger,
    private readonly clock: Clock,
    private readonly settings: ServerSettings,
  ) {}

  async test(given: string | null): Promise<KeyTest> {
    const key = this.settings.keyToTest(given);
    const baseUrl = this.config.get('AEROAPI_BASE_URL', { infer: true });
    this.refuseOutsideProduction(baseUrl);
    const now = this.clock.now();
    if (this.lastAt !== undefined && now.getTime() - this.lastAt < EVERY_MS) {
      const retryInMs = this.lastAt + EVERY_MS - now.getTime();
      throw new FlightsError(
        'RATE_LIMITED',
        'One key test every 5 seconds. Try again in a moment.',
        retryInMs,
      );
    }
    this.lastAt = now.getTime();
    const result = await this.ask(new AeroApiClient(baseUrl, key, this.ledger.for(LIVE)), now);
    // For the Activity page: which key and what FlightAware said, never the key.
    await this.settings.keyTested(given, {
      outcome: result.outcome,
      httpStatus: result.httpStatus,
      monthCostUsd: result.monthCostUsd,
    });
    return result;
  }

  private async ask(client: AeroApiClient, now: Date): Promise<KeyTest> {
    const monthStart = `${now.toISOString().slice(0, 7)}-01`;
    const check = await client.checkKey(monthStart, { purpose: 'account' });
    if (check.accepted) {
      return {
        outcome: 'accepted',
        httpStatus: check.httpStatus,
        message: 'FlightAware accepted the key.',
        monthCalls: check.calls,
        monthCostUsd: check.costUsd,
      };
    }
    const { httpStatus } = check;
    const refused = httpStatus === 401 || httpStatus === 403;
    return {
      outcome: refused ? 'refused' : 'unreachable',
      httpStatus,
      message: refused
        ? `FlightAware refused the key (${String(httpStatus)}).`
        : httpStatus === null
          ? `Couldn’t reach FlightAware: ${check.detail.replace(/^no answer: /u, '')}`
          : `Couldn’t reach FlightAware: it answered ${String(httpStatus)}.`,
      monthCalls: null,
      monthCostUsd: null,
    };
  }

  /** env.ts's rule for FlightAware: never under tests or CI, outside production only with AEROAPI_ALLOW_LOCAL=1. */
  private refuseOutsideProduction(baseUrl: string): void {
    const testing = underTest();
    const refusal = realProviderRefusal(
      {
        FLIGHT_PROVIDER: 'aeroapi',
        AEROAPI_BASE_URL: baseUrl,
        NODE_ENV: this.config.get('NODE_ENV', { infer: true }),
        AEROAPI_ALLOW_LOCAL: this.config.get('AEROAPI_ALLOW_LOCAL', { infer: true }),
      },
      testing,
    );
    if (refusal !== undefined) {
      throw new FlightsError(
        'PROVIDER_UNAVAILABLE',
        testing
          ? 'Tests never call FlightAware: point AEROAPI_BASE_URL at a stub.'
          : 'This server calls FlightAware only in production, or with AEROAPI_ALLOW_LOCAL=1.',
      );
    }
  }
}
