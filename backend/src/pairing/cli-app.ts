import type { INestApplicationContext, LoggerService } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { PairCliModule } from './cli.module.js';

/**
 * The app's own log lines, with --json: to stderr, warnings and errors only,
 * so stdout has the answer alone. (Nest's console logger puts warnings on
 * stdout.)
 */
const STDERR_LOGGER: LoggerService = {
  log: () => {},
  warn: (message: unknown) => {
    process.stderr.write(`${String(message)}\n`);
  },
  error: (message: unknown) => {
    process.stderr.write(`${String(message)}\n`);
  },
};

/**
 * The pairing commands' app (cli.module.ts), closed once `work` is done.
 * With `json`, what fails starting it is thrown (for the caller to print as
 * JSON) rather than aborting the process.
 */
export async function withApp<T>(
  json: boolean,
  work: (app: INestApplicationContext) => Promise<T>,
): Promise<T> {
  const app = await NestFactory.createApplicationContext(PairCliModule, {
    logger: json ? STDERR_LOGGER : ['error', 'warn'],
    abortOnError: !json,
  });
  try {
    return await work(app);
  } finally {
    await app.close();
  }
}
