import { devNull } from 'node:os';
import { join, resolve } from 'node:path';

import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { setUp as setUpApp } from './core/setup.js';
import type { Env } from './env.js';
import { GraphqlAwareFilter } from './graphql/errors.js';
import { openApiDocument } from './openapi.js';
import { isPreviewOnly, PREVIEW_REFUSED_ROUTES, previewRoutes } from './preview/preview.js';
import { graphqlHttp } from './server/graphql-http.js';

// The API under /api (the OpenAPI test applies the same prefix).
export { useApiPrefix } from './core/setup.js';

/**
 * The website, which the web UI reads the FlightAware key guide from
 * (frontend/src/components/setup/guide.ts, GUIDE_URL: its guide.json and
 * screenshots). The one origin besides its own the page may reach.
 */
const WEBSITE = 'https://deplane.me';

/**
 * The web UI's Content-Security-Policy: helmet's defaults, which core/setup.ts
 * keeps (useDefaults), with the website added to what the page may fetch
 * and the images it may show, and without upgrade-insecure-requests: a
 * server is often opened over plain http at an address that isn't
 * localhost (another machine on the LAN, http://192.168.1.20:3375, or a
 * tailnet name), where that directive sent the page's own scripts to an
 * https:// that isn't there and left it blank.
 */
const WEB_UI_CSP = {
  'connect-src': ["'self'", WEBSITE],
  'img-src': ["'self'", 'data:', WEBSITE],
  'upgrade-insecure-requests': null,
};

// Everything main.ts does to the app besides listening, shared with the e2e
// tests so they run the same pipeline as production (core/setup.ts's
// setUp: pino, trust proxy, helmet, a 100 kB body limit, zod validation,
// problem details, the frontend at /, the API under /api, /api/docs, and
// shutdown hooks). GraphQL (POST /graphql) needs one more thing: its
// resolvers' errors go back to GraphQL, not to the problem details filter,
// so a filter that knows the difference goes on top (graphql/errors.ts).
export function setUp<App extends NestExpressApplication>(app: App): App {
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  setUpApp(app, {
    openApi: openApiDocument,
    webRoot: webRoot(config.get('WEB_UI')),
    helmet: { contentSecurityPolicy: { directives: WEB_UI_CSP } },
  });
  // A Preview Server refuses the key routes and the AeroAPI mock's admin
  // (preview/preview.ts), ahead of their controllers (routed at init).
  app.use(PREVIEW_REFUSED_ROUTES, previewRoutes(isPreviewOnly(config)));
  // An app too old for this server hears so first, then the answers are
  // compressed (server/graphql-http.ts).
  app.use('/graphql', ...graphqlHttp());
  app.useGlobalFilters(new GraphqlAwareFilter());
  return app;
}

/**
 * Where the page is: frontend/dist, beside backend/ (WEB_ROOT overrides it),
 * from backend/src or backend/dist alike, as in the repo and in the image
 * (/app/backend/dist, /app/frontend/dist). With WEB_UI=off, a folder that
 * can't hold an index.html (one inside the null device), so core/web.ts's
 * serveFrontend serves nothing and / is a 404. env.ts refuses WEB_ROOT with
 * WEB_UI=off, which would win over this.
 */
function webRoot(webUi: Env['WEB_UI']): string {
  return webUi === 'off'
    ? join(devNull, 'no-web-ui')
    : resolve(import.meta.dirname, '../../frontend/dist');
}
