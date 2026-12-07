import { pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/**
 * What Settings changed at runtime (settings.service.ts), one row a setting:
 * the FlightAware key and the monthly, daily and hourly caps. A setting with
 * no row is the environment's (AEROAPI_KEY, AEROAPI_*_CAP_USD). Not flight
 * data, so no data source: every data source's ledger reads the same caps.
 */
export const serverSettings = pgTable('server_settings', {
  /** aeroapi_key, monthly_cap_usd, daily_cap_usd, hourly_cap_usd. */
  name: text().primaryKey(),
  /** The value as text: the key as typed, a cap in dollars. */
  value: text().notNull(),
  updatedAt: timestamp({ withTimezone: true }).notNull(),
});
