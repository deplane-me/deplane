import type { ConfigService } from '@nestjs/config';
import type { Response } from 'express';

import { AppController } from './app.controller.js';
import type { Env } from './env.js';
import { API_VERSION, apiVersionInfo, OLDEST_API_VERSION } from './server/api-version.js';

/** The controller over an environment. */
function controller(env: Partial<Env>) {
  const config = {
    get: (key: keyof Env) => ({ IMAGE: 'unknown', PLATFORM: 'other', ...env })[key],
  };
  // Only what the controller calls, standing in for the real one.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return new AppController(config as unknown as ConfigService<Env, true>);
}

describe('AppController', () => {
  it('is healthy, and says its API version', () => {
    expect(controller({}).health()).toEqual({ status: 'ok', apiVersion: API_VERSION });
  });

  it('says its API version, release, build and name, cacheable for a minute', () => {
    const headers = new Map<string, string>();
    const stub = { setHeader: (name: string, value: string) => headers.set(name, value) };
    // Only what info calls, standing in for Express's.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const res = stub as unknown as Response;
    const info = controller({ IMAGE: '92-abc1234', PLATFORM: 'macos' }).info(res);
    expect(info).toEqual({
      apiVersion: API_VERSION,
      oldestApiVersion: OLDEST_API_VERSION,
      release: apiVersionInfo().release,
      build: '92-abc1234',
      name: 'Mac',
    });
    expect(headers.get('Cache-Control')).toBe('public, max-age=60');
  });
});
