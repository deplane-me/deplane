import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

import {
  API_VERSION,
  APP_HEADER,
  APP_TOO_OLD_MESSAGE,
  isAppTooOld,
  OLDEST_API_VERSION,
  parseAppHeader,
} from './api-version.js';

const logger = new Logger('App');

/** The most app versions logged: each once per process. */
const MAX_LOGGED = 100;

/**
 * The app's X-Deplane-App on POST /graphql (app.setup.ts;
 * docs/api-versioning.md): an app that says it was built for an API older
 * than this server answers gets APP_TOO_OLD, a GraphQL error with HTTP 400,
 * before its key or its query is looked at, so it can say "update the app"
 * even with a key that no longer works. A request that doesn't say, or says
 * it unreadably, goes on as ever. Over Iroh too: the same HTTP server.
 *
 * Each app version seen is logged once. Not kept anywhere yet: the device's
 * row (push/) could hold it, once apps send it, for Settings' devices.
 */
export function appVersionCheck() {
  const logged = new Set<string>();
  return (req: Request, res: Response, next: NextFunction): void => {
    const app = parseAppHeader(req.headers[APP_HEADER]);
    if (app !== null) {
      const seen = `${app.version ?? '?'}; api=${app.api ?? '?'}`;
      if (!logged.has(seen) && logged.size < MAX_LOGGED) {
        logged.add(seen);
        logger.log(`An app asked: ${seen}`);
      }
    }
    if (!isAppTooOld(app)) {
      next();
      return;
    }
    res.status(400).json({
      errors: [
        {
          message: APP_TOO_OLD_MESSAGE,
          extensions: {
            code: 'APP_TOO_OLD',
            apiVersion: API_VERSION,
            oldestApiVersion: OLDEST_API_VERSION,
          },
        },
      ],
    });
  };
}
