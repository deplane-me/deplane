import { ConfigService } from '@nestjs/config';

import type { Env } from '../../env.js';
import { BUDGET, type BudgetConfig } from '../usage/budget.js';
import { ServerSettings } from './settings.service.js';

/** The budget and rate limit, from the environment. */
const budgetFrom = (config: ConfigService<Env, true>): BudgetConfig => ({
  capUsd: config.get('AEROAPI_MONTHLY_CAP_USD', { infer: true }),
  searchShare: config.get('AEROAPI_SEARCH_SHARE', { infer: true }),
  perMinute: config.get('AEROAPI_RESULT_SETS_PER_MINUTE', { infer: true }),
  hourCapUsd: config.get('AEROAPI_HOURLY_CAP_USD', { infer: true }),
  dayCapUsd: config.get('AEROAPI_DAILY_CAP_USD', { infer: true }),
  trial: {
    flights: config.get('TRIAL_FLIGHTS', { infer: true }),
    searchCapUsd: config.get('TRIAL_SEARCH_CAP_USD', { infer: true }),
  },
});

/**
 * The budget (BUDGET, from the environment) and Settings' changes over it
 * and the key (ServerSettings), for ProvidersModule.
 */
export const SETTINGS_PROVIDERS = [
  { provide: BUDGET, inject: [ConfigService], useFactory: budgetFrom },
  ServerSettings,
];
