import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { eq } from 'drizzle-orm';

import { AuditTrail } from '../../audit/trail.service.js';
import { Database } from '../../core/database/index.js';
import { LIVE } from '../../data-source.js';
import type { Env } from '../../env.js';
import { BUDGET, type BudgetConfig } from '../usage/budget.js';
import {
  type Caps,
  type CapsChange,
  flightAwareKeyOf,
  keyHint,
  keyToTest,
  nextCaps,
  savedOf,
  SETTING,
} from './settings.js';
import { serverSettings } from './settings.table.js';

/** The caps every provider call is held to, as Settings shows them. */
export interface SpendCaps {
  monthlyCapUsd: number;
  dailyCapUsd: number;
  hourlyCapUsd: number;
}

/**
 * What Settings shows of FlightAware: never the key, only its last 4. The
 * caps are the API's deprecated copies (spendCaps is theirs now); the
 * resolver adds the provider, live's now (settings.resolver.ts).
 */
export interface FlightAwareSettings extends SpendCaps {
  keySet: boolean;
  keyHint: string | null;
  /** saved (Settings), environment (AEROAPI_KEY), or null for none. */
  keySource: 'saved' | 'environment' | null;
  /** Whether AEROAPI_KEY is set: what forgetting a saved key falls back to. */
  environmentKeySet: boolean;
}

const money = (value: number) => `$${value.toFixed(2)}`;

/**
 * Settings' spend caps and FlightAware key, changed at runtime (the web UI's
 * Settings page) and kept in server_settings, over the environment's.
 * The caps are BUDGET itself, changed in place, so the ledger and usage
 * read them on their next call; the key is read by the AeroAPI client on
 * each call (providers/factories.ts) and by Test Key. Loaded once as the app
 * starts, after the migrations (DatabaseModule's init runs first). One
 * replica: a second pod would see a change only when it restarts.
 * Every change is a `settings.changed` in the trail, never the key itself.
 */
@Injectable()
export class ServerSettings implements OnModuleInit {
  private readonly logger = new Logger(ServerSettings.name);
  private savedKey: string | undefined;

  constructor(
    private readonly database: Database,
    private readonly config: ConfigService<Env, true>,
    private readonly trail: AuditTrail,
    @Inject(BUDGET) private readonly budget: BudgetConfig,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.load();
  }

  /** Reads what's saved again, over the environment's. */
  async load(): Promise<void> {
    if (!this.database.configured) {
      return;
    }
    try {
      const { key, caps } = savedOf(await this.database.db.select().from(serverSettings));
      this.savedKey = key;
      Object.assign(this.budget, {
        capUsd: this.config.get('AEROAPI_MONTHLY_CAP_USD', { infer: true }),
        dayCapUsd: this.config.get('AEROAPI_DAILY_CAP_USD', { infer: true }),
        hourCapUsd: this.config.get('AEROAPI_HOURLY_CAP_USD', { infer: true }),
        ...caps,
      });
    } catch (error) {
      // No database yet (the schema's test): the environment's until a change.
      this.logger.warn(`Couldn’t read the saved settings: ${String(error)}`);
    }
  }

  /** The FlightAware key calls use: Settings', else AEROAPI_KEY, else undefined; none on a Preview Server. */
  aeroApiKey(): string | undefined {
    if (this.config.get('PREVIEW_ONLY', { infer: true }) === 'on') {
      return undefined;
    }
    return this.savedKey ?? this.config.get('AEROAPI_KEY', { infer: true });
  }

  /** The caps in force: Settings', else the environment's. */
  spendCaps(): SpendCaps {
    return {
      monthlyCapUsd: this.budget.capUsd,
      dailyCapUsd: this.budget.dayCapUsd,
      hourlyCapUsd: this.budget.hourCapUsd,
    };
  }

  flightAware(): FlightAwareSettings {
    const key = this.aeroApiKey();
    const preview = this.config.get('PREVIEW_ONLY', { infer: true }) === 'on';
    return {
      keySet: key !== undefined,
      keyHint: key === undefined ? null : keyHint(key),
      keySource: this.savedKey === undefined ? (key === undefined ? null : 'environment') : 'saved',
      environmentKeySet: !preview && this.config.get('AEROAPI_KEY', { infer: true }) !== undefined,
      ...this.spendCaps(),
    };
  }

  /** Saves a key for every call from now on; null forgets it, back to AEROAPI_KEY. */
  async setKey(given: string | null): Promise<FlightAwareSettings> {
    const key = given === null ? null : flightAwareKeyOf(given, 'Type a FlightAware key to save.');
    if (key === null) {
      await this.database.db.delete(serverSettings).where(eq(serverSettings.name, SETTING.key));
    } else {
      await this.save([[SETTING.key, key]]);
    }
    this.savedKey = key ?? undefined;
    const now = this.flightAware();
    await this.trail.record({
      kind: 'settings.changed',
      dataSource: LIVE,
      summary:
        key === null
          ? now.keySet
            ? 'FlightAware key forgotten: back to the environment’s'
            : 'FlightAware key forgotten: no key now'
          : `FlightAware key changed (${now.keyHint ?? '…'})`,
      detail: { setting: 'aeroapi_key', keyHint: now.keyHint, keySource: now.keySource },
    });
    return now;
  }

  /** Changes the caps (what's not given stays), or BAD_INPUT saying what's wrong. */
  async setCaps(change: CapsChange): Promise<SpendCaps> {
    const before: Caps = {
      capUsd: this.budget.capUsd,
      dayCapUsd: this.budget.dayCapUsd,
      hourCapUsd: this.budget.hourCapUsd,
    };
    const after = nextCaps(before, change);
    const changed = (
      [
        ['monthly', SETTING.monthly, before.capUsd, after.capUsd],
        ['daily', SETTING.daily, before.dayCapUsd, after.dayCapUsd],
        ['hourly', SETTING.hourly, before.hourCapUsd, after.hourCapUsd],
      ] as const
    ).filter(([, , was, is]) => was !== is);
    if (changed.length === 0) {
      return this.spendCaps();
    }
    await this.save(changed.map(([, name, , is]) => [name, String(is)]));
    Object.assign(this.budget, after);
    await this.trail.record({
      kind: 'settings.changed',
      dataSource: LIVE,
      summary: changed
        .map(
          ([what, , was, is]) =>
            `${what[0]?.toUpperCase() ?? ''}${what.slice(1)} cap ${money(was)} → ${money(is)}`,
        )
        .join(', '),
      detail: {
        setting: 'caps',
        before,
        after,
      },
    });
    return this.spendCaps();
  }

  /** The key Test Key tries: the one typed, or the one in use; BAD_INPUT with neither. */
  keyToTest(given: string | null): string {
    return keyToTest(given, this.aeroApiKey());
  }

  /** Test Key's outcome in the trail, for the Activity page: which key, never the key itself. */
  async keyTested(
    given: string | null,
    result: { outcome: string; httpStatus: number | null; monthCostUsd: number | null },
  ): Promise<void> {
    const which = given === null ? 'in use' : 'typed';
    await this.trail.record({
      kind: 'settings.key_tested',
      dataSource: LIVE,
      summary: `FlightAware key tested (${given === null ? 'the one in use' : 'one typed in'}): ${result.outcome}`,
      detail: { which, ...result },
    });
  }

  private async save(values: (readonly [string, string])[]): Promise<void> {
    // Real time, not the app's clock: when it was saved, for whoever reads the table.
    const updatedAt = new Date();
    await this.database.db.transaction(async (tx) => {
      for (const [name, value] of values) {
        await tx
          .insert(serverSettings)
          .values({ name, value, updatedAt })
          .onConflictDoUpdate({ target: serverSettings.name, set: { value, updatedAt } });
      }
    });
  }
}
