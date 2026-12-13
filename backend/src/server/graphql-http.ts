import compression from 'compression';
import type { RequestHandler } from 'express';

import { appVersionCheck } from './app-header.js';

/**
 * What POST /graphql passes through before Apollo (app.setup.ts): an app too
 * old for this server hears so first (app-header.ts); then the answer is
 * compressed, br or gzip as the client accepts, since an airport's layout is
 * hundreds of KB of JSON (docs/airport-layouts.md). Only /graphql:
 * /api/events streams, and mustn't wait in a compressor's buffer.
 */
export const graphqlHttp = (): RequestHandler[] => [appVersionCheck(), compression()];
