import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';

import { EnvSchema } from '../env.js';
import { AirportLayoutsModule } from './airport-layouts.module.js';
import { AirportLayouts } from './airport-layouts.service.js';
import { listReport } from './cli.js';

/** What `cli layouts list` needs: the environment, the database, the layouts. Fetches nothing. */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validationSchema: EnvSchema }),
    AirportLayoutsModule,
  ],
})
class LayoutsListModule {}

/**
 * `cli layouts list`, against DATABASE_URL: every airport this server has
 * checked, whether it's served, why not, its gates and when it was fetched.
 */
export async function runLayoutsList(print: (line: string) => void = console.log): Promise<number> {
  const app = await NestFactory.createApplicationContext(LayoutsListModule, {
    logger: ['error', 'warn'],
  });
  try {
    print(listReport(await app.get(AirportLayouts).list()));
    return 0;
  } finally {
    await app.close();
  }
}
