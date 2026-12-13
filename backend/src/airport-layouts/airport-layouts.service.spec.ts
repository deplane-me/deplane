import type { ConfigService } from '@nestjs/config';

import { Clock } from '../clock.js';
import type { Database } from '../core/database/index.js';
import type { Env } from '../env.js';
import { AirportLayouts } from './airport-layouts.service.js';
import type { Fetcher } from './overpass.js';

// The service's switches, with nothing behind them: a database and a fetch
// that fail if touched. What it does when on: test/airport-layouts.e2e-spec.ts.

const untouched = new Proxy(
  {},
  {
    get() {
      throw new Error('the database was asked');
    },
  },
);
// Stand-ins for what it's given: none of it may be used.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const database = { db: untouched } as unknown as Database;
const fetcher: Fetcher = () => Promise.reject(new Error('Overpass was asked'));

const service = (on: 'on' | 'off') => {
  const values: Partial<Env> = { AIRPORT_LAYOUTS: on, OVERPASS_URL: 'http://127.0.0.1:9/' };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const config = { get: (name: keyof Env) => values[name] } as unknown as ConfigService<Env, true>;
  return new AirportLayouts(config, database, new Clock(), fetcher);
};

describe('AirportLayouts', () => {
  it('with AIRPORT_LAYOUTS=off, fetches nothing, queues nothing and serves no layout', async () => {
    const off = service('off');
    expect(off.enabled).toBe(false);
    expect(await off.scheduleDue()).toEqual([]);
    expect(await off.refresh('KJFK')).toBe(false);
    expect(await off.layout('KJFK')).toBeNull();
  });

  it('never fetches or reads an airport not in its list', async () => {
    const on = service('on');
    expect(await on.refresh('PHNL')).toBe(false);
    expect(await on.layout('PHNL')).toBeNull();
  });
});
