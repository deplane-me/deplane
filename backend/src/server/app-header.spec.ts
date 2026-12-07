import type { Request, Response } from 'express';

import { API_VERSION, APP_TOO_OLD_MESSAGE, OLDEST_API_VERSION } from './api-version.js';
import { appVersionCheck } from './app-header.js';

/** What the middleware did with a request carrying these headers. */
function check(headers: Record<string, string>) {
  const answered: { status?: number; body?: unknown } = {};
  const res = {
    status(code: number) {
      answered.status = code;
      return this;
    },
    json(body: unknown) {
      answered.body = body;
      return this;
    },
  };
  let passed = false;
  // Only what the middleware reads and calls, standing in for Express's.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  appVersionCheck()({ headers } as Request, res as unknown as Response, () => {
    passed = true;
  });
  return { passed, ...answered };
}

describe('appVersionCheck', () => {
  it('lets every request through that doesn’t say it’s too old', () => {
    const cases: Record<string, string>[] = [
      {},
      { 'x-deplane-app': '' },
      { 'x-deplane-app': 'nonsense' },
      { 'x-deplane-app': `1.0.0 (202612060018); api=${API_VERSION}` },
      { 'x-deplane-app': `3.0; api=${API_VERSION + 2}` },
    ];
    for (const headers of cases) {
      expect(check(headers)).toEqual({ passed: true });
    }
  });

  it('answers an app built for an older API with APP_TOO_OLD, in words', () => {
    expect(check({ 'x-deplane-app': `0.9; api=${OLDEST_API_VERSION - 1}` })).toEqual({
      passed: false,
      status: 400,
      body: {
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
      },
    });
  });
});
