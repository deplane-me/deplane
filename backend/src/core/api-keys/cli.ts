import { parseArgs } from 'node:util';

import { Module, type Type } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { z } from 'zod';

import { DatabaseModule } from '../database/index.js';
import { API_KEY_SCOPES, ApiKeysService } from './api-keys.service.js';
import type { ScopeEnum } from './schemas.js';

// Admin tasks from the command line, against DATABASE_URL. For what the API
// can't do for itself: the first key, the one that can create the others.
// src/cli.ts calls this:
//
//   npm run cli -- api-keys create --name admin --scope api-keys:manage
//   docker exec <container> /nodejs/bin/node dist/cli.js \
//     api-keys create --name admin --scope api-keys:manage
//
// (The image has no shell or npm, but node runs it.)

export interface CliOptions {
  /** The app's EnvSchema, as AppModule validates it. */
  envSchema: z.ZodType;
  /** The app's scopes (defineApiKeys' ScopeSchema). */
  scopes: ScopeEnum;
  /** The arguments; process.argv's by default. */
  args?: string[];
}

function cliModule(envSchema: z.ZodType, scopes: ScopeEnum): Type {
  @Module({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, validationSchema: envSchema }),
      DatabaseModule,
    ],
    providers: [{ provide: API_KEY_SCOPES, useValue: scopes }, ApiKeysService],
  })
  class CliModule {}
  return CliModule;
}

function parse(args: string[] | undefined) {
  return parseArgs({
    ...(args === undefined ? {} : { args }),
    allowPositionals: true,
    options: {
      name: { type: 'string' },
      scope: { type: 'string', multiple: true, default: [] },
      'expires-at': { type: 'string' },
    },
  });
}

export async function runApiKeysCli({ envSchema, scopes, args }: CliOptions): Promise<void> {
  const usage = `Usage:
  cli api-keys create --name <name> [--scope <scope>]... [--expires-at <ISO date>]
  cli api-keys list
  cli api-keys revoke <id>

Scopes: ${scopes.options.join(', ')}`;
  const { positionals, values } = parse(args);
  const app = await NestFactory.createApplicationContext(cliModule(envSchema, scopes), {
    logger: ['error', 'warn'],
  });
  try {
    const apiKeys = app.get(ApiKeysService);
    const [noun, verb, id] = positionals;
    if (noun === 'api-keys' && verb === 'create') {
      const { key, apiKey } = await apiKeys.create({
        name: z.string().trim().min(1).parse(values.name),
        scopes: z.array(scopes).parse(values.scope),
        expiresAt: values['expires-at'],
      });
      console.error(`Created ${apiKey.name} (${apiKey.id}). The key, shown this once:`);
      console.log(key);
    } else if (noun === 'api-keys' && verb === 'list') {
      console.table(await apiKeys.list());
    } else if (noun === 'api-keys' && verb === 'revoke' && id !== undefined) {
      console.table([await apiKeys.revoke(id)]);
    } else {
      console.error(usage);
      process.exitCode = 2;
    }
  } finally {
    await app.close();
  }
}
