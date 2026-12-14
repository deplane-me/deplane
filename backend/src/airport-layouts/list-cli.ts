import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';

import { Database } from '../core/database/index.js';
import { EnvSchema } from '../env.js';
import { AirportLayoutsModule } from './airport-layouts.module.js';
import { AirportLayouts } from './airport-layouts.service.js';
import { listReport } from './cli.js';
import { censusCommand, matchesCommand, sheetCommand } from './db-commands.js';
import { MatchCounter } from './match-counter.service.js';

/** What the database commands need: the environment, the database, the layouts. They fetch nothing but census --fetch. */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validationSchema: EnvSchema }),
    AirportLayoutsModule,
  ],
})
class LayoutsCliModule {}

/**
 * `cli layouts list|matches|census|sheet`, against DATABASE_URL
 * (db-commands.ts; docs/airport-layouts.md, "When an airport looks wrong").
 * The exit status.
 */
export async function runLayoutsDbCommand(
  [verb, ...args]: string[],
  print: (line: string) => void = console.log,
): Promise<number> {
  const app = await NestFactory.createApplicationContext(LayoutsCliModule, {
    logger: ['error', 'warn'],
  });
  try {
    const layouts = app.get(AirportLayouts);
    if (verb === 'matches') {
      return await matchesCommand(app.get(MatchCounter), app.get(Database).db, args, print);
    }
    if (verb === 'census') {
      return await censusCommand(layouts, args, print);
    }
    if (verb === 'sheet') {
      return await sheetCommand(layouts, args, print);
    }
    print(listReport(await layouts.list()));
    return 0;
  } finally {
    await app.close();
  }
}
