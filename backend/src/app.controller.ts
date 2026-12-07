import { Controller, Get, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOkResponse } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';

import type { Env } from './env.js';
import { API_VERSION, apiVersionInfo } from './server/api-version.js';
import { nameOf } from './server/routes.js';

const HealthSchema = z
  .object({
    status: z.literal('ok'),
    apiVersion: z.int().describe('The API this server speaks (docs/api-versioning.md)'),
  })
  .meta({ id: 'Health' });

const InfoSchema = z
  .object({
    apiVersion: z.int().describe('The API this server speaks (docs/api-versioning.md)'),
    oldestApiVersion: z.int().describe('The oldest app API this server still answers'),
    release: z
      .string()
      .describe(
        'The release people see: 0.1.0 from a release, 0.1.1-dev from main (docs/releasing.md)',
      ),
    build: z
      .string()
      .describe('The build: the image tag CI baked in (IMAGE: 0.1.0 or 95-81a4937), or unknown'),
    name: z.string().describe('SERVER_NAME, else a name for the platform'),
  })
  .meta({ id: 'Info' });

// The app's own REST routes with no key: /health and GET /api/info (under
// the /api prefix, which leaves out only /health). Everything else is
// GraphQL (POST /graphql), the template's API key routes under /api, and the
// features' own few.
@Controller()
export class AppController {
  constructor(private readonly config: ConfigService<Env, true>) {}

  // The readiness probe, and the app's "can I reach it" check. Cheap on
  // purpose: it answers "is the process up", not "is everything it depends
  // on up". With the API version, for monitors and scripts.
  @Get('health')
  @SkipThrottle()
  @ApiOkResponse({ description: 'The process is up', standardSchema: HealthSchema })
  health(): z.infer<typeof HealthSchema> {
    return { status: 'ok', apiVersion: API_VERSION };
  }

  /**
   * GET /api/info (docs/api-versioning.md): which API this server speaks,
   * for an app with no key yet, or one that wants to know before it pairs or
   * asks anything else. No key, whatever OPEN_ACCESS says, and the same over
   * Iroh, which forwards any request to this server as it is (iroh/proxy.ts).
   * Rate-limited like every route but /health (graphql/throttler.guard.ts).
   * Public on purpose, so only what's safe to be: no id, routes, ticket or keys.
   */
  @Get('info')
  @ApiOkResponse({ description: 'This server’s API version', standardSchema: InfoSchema })
  info(@Res({ passthrough: true }) res: Response): z.infer<typeof InfoSchema> {
    // The same until the server restarts on another build: a minute is plenty.
    res.setHeader('Cache-Control', 'public, max-age=60');
    const get = <K extends keyof Env>(key: K) => this.config.get(key, { infer: true });
    return {
      ...apiVersionInfo(),
      build: get('IMAGE'),
      name: nameOf(get('SERVER_NAME'), get('PLATFORM')),
    };
  }
}
