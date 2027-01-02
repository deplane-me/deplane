import { parseArgs } from 'node:util';

import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';

import { AuditTrail } from '../audit/trail.service.js';
import { Clock } from '../clock.js';
import { DatabaseModule } from '../core/database/index.js';
import { EnvSchema } from '../env.js';
import { describeCounts, type RetentionReport, RetentionService } from './retention.service.js';

/**
 * What `cli flightaware` needs: the environment, the database, the trail.
 * No provider: neither command asks FlightAware anything.
 */
@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, validationSchema: EnvSchema }), DatabaseModule],
  providers: [Clock, AuditTrail, RetentionService],
})
class RetentionCliModule {}

const USAGE = `Usage:
  cli flightaware sweep [--dry-run]               clear what's past FLIGHTAWARE_RETENTION_DAYS now (the daily job's work)
  cli flightaware purge [--flights] [--dry-run|--yes]
                                                  clear all of FlightAware's raw data now, however recent,
                                                  and saved flights' gates, aircraft and seats,
                                                  for a server that stops using FlightAware;
                                                  --flights deletes every live flight as well
  (docs/flightaware-data.md)`;

/** One line per count, for a person. */
function printed(report: RetentionReport): string {
  const lines = Object.entries(report.counts).map(
    ([name, count]) => `  ${name.padEnd(20)} ${String(count)}`,
  );
  const heading =
    report.run === 'sweep'
      ? `FlightAware data received before ${report.before.toISOString()} (${String(report.retentionDays)} days)`
      : `All of FlightAware's raw data, and saved flights' gates, aircraft and seats${report.run === 'purge-flights' ? ', and every live flight' : ''}`;
  return [
    `${heading}${report.dryRun ? ', dry run: nothing was changed' : ''}:`,
    ...lines,
    `${report.dryRun ? 'Would clear' : 'Cleared'}: ${describeCounts(report.counts)}.`,
  ].join('\n');
}

/**
 * `cli flightaware sweep|purge`, against DATABASE_URL (retention.service.ts).
 * A purge changes nothing without --yes; --dry-run says what either would do.
 * Returns the exit status.
 */
export async function runFlightAwareCommand(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      'dry-run': { type: 'boolean', default: false },
      yes: { type: 'boolean', default: false },
      flights: { type: 'boolean', default: false },
    },
  });
  const [verb] = positionals;
  const dryRun = values['dry-run'];
  if (verb !== 'sweep' && verb !== 'purge') {
    console.error(USAGE);
    return 2;
  }
  if (verb === 'purge' && !dryRun && !values.yes) {
    console.error(
      `A purge clears FlightAware's raw data at once, and saved flights' gates, aircraft and seats${values.flights ? ', and deletes every live flight' : ''}, and can't be undone.\n` +
        'Run it with --dry-run to see what it would clear, or --yes to do it. Remove the FlightAware key first (Settings › FlightAware), or the next poll fetches more.',
    );
    return 2;
  }
  const app = await NestFactory.createApplicationContext(RetentionCliModule, {
    logger: ['error', 'warn'],
  });
  try {
    const retention = app.get(RetentionService);
    const report =
      verb === 'sweep'
        ? await retention.sweep({ dryRun })
        : await retention.purge({ flights: values.flights, dryRun });
    console.log(printed(report));
    return 0;
  } finally {
    await app.close();
  }
}
