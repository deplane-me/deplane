import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';

// The frontend, served by this same process from its build (frontend/dist):
// one container, one origin, so no CORS and no second deployment.
//
// Plain Express rather than @nestjs/serve-static, which picks its Express
// loader as the module is built: in a TestingModule that's before the app
// has an HTTP adapter, so it serves nothing in the e2e tests.
export function serveFrontend(app: NestExpressApplication, root: string): void {
  const index = resolve(root, 'index.html');
  // No build (a backend-only run): serve nothing rather than fail.
  if (!existsSync(index)) {
    return;
  }
  // Vite fingerprints everything under assets/: cache it for good.
  // index.html names the current fingerprints: never cache it, so a deploy is
  // picked up on the next load.
  app.useStaticAssets(root, {
    index: false,
    setHeaders: (response: Response, path: string) => {
      response.setHeader(
        'Cache-Control',
        path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      );
    },
  });
  // Any other page is the frontend's (its router decides, 404s included), so
  // a reload or a shared link works. The API and /health stay Nest's.
  app.use((request: Request, response: Response, next: NextFunction) => {
    const page = request.method === 'GET' || request.method === 'HEAD';
    if (!page || isBackend(request.path)) {
      next();
      return;
    }
    response.setHeader('Cache-Control', 'no-cache');
    response.sendFile(index);
  });
}

function isBackend(path: string): boolean {
  return path === '/health' || path === '/api' || path.startsWith('/api/');
}
