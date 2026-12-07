import type { z } from 'zod';

import { isProviderFailure, type ProviderFailure, providerFailure } from '../../errors.js';
import { rememberSecret } from '../../telemetry/redact.js';
import type { CallContext } from '../provider.js';
import type { CallAbout, CallLedger, CallResult } from '../usage/ledger.js';
import type { Endpoint } from '../usage/prices.js';
import { isFlightAware, underTest } from './guard.js';
import { AccountUsageResponse } from './schemas.js';

type Query = Record<string, string | number | boolean | undefined>;

/**
 * How FlightAware answered a key: taken, with its calls and cost since the
 * start asked for (null when the totals didn't parse), or refused with an
 * HTTP status (null: no answer) and what it said.
 */
export type KeyCheck =
  | { accepted: true; httpStatus: number; calls: number | null; costUsd: number | null }
  | { accepted: false; httpStatus: number | null; detail: string };

export interface Request<S extends z.ZodType> {
  /** As the price list names it: /flights/{ident}. */
  endpoint: Endpoint;
  /** The real path: /flights/UAL60. */
  path: string;
  query?: Query;
  schema: S;
  /** The most result sets it may return (max_pages; 1 for a single record). */
  maxPages?: number;
  context: CallContext;
  /** What it asks about, for the audit trail. */
  about?: CallAbout;
}

const TIMEOUT_MS = 15_000;

/** How a request reaches AeroAPI: fetch, or the AeroAPI mock in this process (src/aeroapi-mock/). */
export type Transport = (url: URL, init: RequestInit) => Promise<Response>;

/**
 * AeroAPI over HTTP: the key in x-apikey, every call through the ledger
 * (budget, rate limit, record), every answer parsed by its schema before
 * anything reads it. A 404 is null (nothing there), not an error.
 */
export class AeroApiClient {
  constructor(
    private readonly baseUrl: string,
    /** The key, or how to get it at each call (Settings can change it: settings.service.ts). */
    private readonly keyOf: string | (() => string),
    private readonly ledger: CallLedger,
    private readonly transport: Transport = fetch,
  ) {}

  private get key(): string {
    const key = typeof this.keyOf === 'string' ? this.keyOf : this.keyOf();
    // Never in what's sent to a telemetry backend, wherever it turns up
    // (a key saved in Settings isn't in the environment it reads).
    rememberSecret(key);
    return key;
  }

  get<S extends z.ZodType>(request: Request<S>): Promise<z.infer<S> | null> {
    return this.through(request, (url) => this.send(url, request.schema));
  }

  /**
   * Whether FlightAware takes this client's key: GET /account/usage, which
   * is free (prices.ts), through the ledger like every call. Its answer: the
   * key's calls and cost since `start`, or the HTTP status it was refused
   * with (null: no answer). Throws only what the ledger refuses with before
   * the call goes out (the per-minute limit).
   */
  async checkKey(start: string, context: CallContext): Promise<KeyCheck> {
    let failure: ProviderFailure | undefined;
    const request = {
      endpoint: '/account/usage',
      path: '/account/usage',
      query: { start },
      schema: AccountUsageResponse,
      context,
    } as const;
    try {
      const usage = await this.through(request, (url) =>
        this.send(url, AccountUsageResponse).catch((error: unknown) => {
          failure = isProviderFailure(error) ? error : undefined;
          throw error;
        }),
      );
      if (usage === null) {
        return { accepted: false, httpStatus: 404, detail: 'no /account/usage at this address' };
      }
      return {
        accepted: true,
        httpStatus: 200,
        calls: usage.total_calls,
        costUsd: usage.total_cost,
      };
    } catch (error) {
      if (failure === undefined) {
        throw error;
      }
      const status = failure.status;
      if (status !== null && status >= 200 && status < 300) {
        // Taken, but the totals weren't as the spec says: the key works.
        return { accepted: true, httpStatus: status, calls: null, costUsd: null };
      }
      return { accepted: false, httpStatus: status, detail: failure.message };
    }
  }

  private through<S extends z.ZodType>(
    request: Request<S>,
    send: (url: URL) => Promise<CallResult<z.infer<S> | null>>,
  ): Promise<z.infer<S> | null> {
    // Startup refuses this too (env.ts); checked again here, before the
    // ledger, so a test that builds a client itself can't spend either.
    if (underTest() && isFlightAware(this.baseUrl)) {
      return Promise.reject(
        new Error('Refusing to call FlightAware from a test or CI: every call is billed.'),
      );
    }
    const maxPages = request.maxPages ?? 1;
    const url = new URL(`${this.baseUrl.replace(/\/$/u, '')}${request.path}`);
    for (const [name, value] of Object.entries({
      ...request.query,
      ...(maxPages > 1 ? { max_pages: maxPages } : {}),
    })) {
      if (value !== undefined) {
        url.searchParams.set(name, String(value));
      }
    }
    return this.ledger.call(
      {
        provider: 'aeroapi',
        endpoint: request.endpoint,
        maxPages,
        context: request.context,
        ...(request.about === undefined ? {} : { about: request.about }),
      },
      () => send(url),
    );
  }

  private async send<S extends z.ZodType>(
    url: URL,
    schema: S,
  ): Promise<CallResult<z.infer<S> | null>> {
    const response = await this.transport(url, {
      headers: { 'x-apikey': this.key, accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch((error: unknown) => {
      throw providerFailure(null, this.redact(`no answer: ${String(error)}`));
    });
    if (response.status === 404) {
      return { value: null, pages: 0, httpStatus: 404 };
    }
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 200);
      throw providerFailure(response.status, this.redact(`HTTP ${response.status}: ${detail}`));
    }
    // The answer as it came, for the audit trail (the ledger keeps a tracked
    // flight's, bounded, in this deployment's database only).
    const body: unknown = await response.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      const issues = parsed.error.issues
        .slice(0, 3)
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join('; ');
      throw providerFailure(response.status, `unexpected answer (${issues})`);
    }
    const value: z.infer<S> = parsed.data;
    const pages =
      typeof value === 'object' && value !== null && 'num_pages' in value
        ? Number(value.num_pages ?? 1)
        : 1;
    return { value, pages, httpStatus: response.status, body };
  }

  /** The key never leaves in a message (a refusal's body, an invalid header's error). */
  private redact(text: string): string {
    return this.key === '' ? text : text.replaceAll(this.key, '[key]');
  }
}
