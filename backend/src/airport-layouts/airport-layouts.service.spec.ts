import type { ConfigService } from '@nestjs/config';

import { Clock } from '../clock.js';
import type { Database } from '../core/database/index.js';
import type { Env } from '../env.js';
import { AirportLayouts } from './airport-layouts.service.js';
import { LayoutQueue } from './layout-queue.service.js';
import type { Fetcher } from './overpass.js';

// The switch, with nothing behind it: a database and a fetch that fail if
// touched. What they do when on: test/airport-layouts*.e2e-spec.ts.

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
const values: Partial<Env> = {
  AIRPORT_LAYOUTS: 'off',
  OVERPASS_URL: 'http://127.0.0.1:9/',
  AIRPORT_LAYOUTS_PER_DAY: 50,
};
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const config = { get: (name: keyof Env) => values[name] } as unknown as ConfigService<Env, true>;

describe('AIRPORT_LAYOUTS=off', () => {
  it('fetches nothing, queues nothing and serves no layout', async () => {
    const layouts = new AirportLayouts(config, database, new Clock(), fetcher);
    const queue = new LayoutQueue(config, database, new Clock());
    expect(layouts.enabled).toBe(false);
    expect(await queue.scheduleDue()).toEqual([]);
    expect(await queue.want(['KJFK', 'YMML'])).toEqual([]);
    expect(await layouts.refresh('KJFK')).toBe(false);
    expect(await layouts.layout('KJFK')).toBeNull();
  });
});
