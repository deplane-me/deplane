import { join } from 'node:path';

import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { Database, migrationsFolder } from './database.js';

describe('Database', () => {
  it('without DATABASE_URL, starts, says so, and answers 503 for queries', async () => {
    const database = new Database(new ConfigService({}));
    await database.onModuleInit();
    expect(database.configured).toBe(false);
    expect(() => database.db).toThrow(ServiceUnavailableException);
    await database.onApplicationShutdown();
  });

  it('with DATABASE_URL, is configured (before it connects)', async () => {
    const database = new Database(
      new ConfigService({ DATABASE_URL: 'postgres://app:app@localhost:1/app' }),
    );
    expect(database.configured).toBe(true);
    expect(database.db).toBeDefined();
    await database.onApplicationShutdown();
  });

  it('migrates from drizzle/ where the backend runs', () => {
    expect(migrationsFolder()).toBe(join(process.cwd(), 'drizzle'));
  });
});
