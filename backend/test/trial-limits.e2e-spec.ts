import { eq } from 'drizzle-orm';
import request from 'supertest';

import { Database } from '../src/core/database/index.js';
import { BUDGET, type BudgetConfig } from '../src/providers/usage/budget.js';
import { FOLLOW_COST_USD } from '../src/trial/rules.js';
import { users } from '../src/users/users.table.js';
import { startApp, type TestApp } from './support/app.js';
import { setting } from './support/setting.js';

// What stops a trial being started (src/trial/trials.service.ts): the month's
// budget, an address's fill, the day's, and TRIAL off.
vi.hoisted(() => {
  process.env.TRIAL = 'on';
  process.env.TRIAL_OPEN = 'on';
  process.env.TRIAL_NEW_PER_IP_PER_DAY = '2';
  process.env.TRIAL_NEW_PER_DAY = '4';
  process.env.CLIENT_IP_HEADER = 'x-real-client';
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.AEROAPI_MONTHLY_CAP_USD = '10';
});

const HOUR = 60 * 60_000;

describe('what stops a trial starting (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await t.close();
  });

  const ask = () => request(t.app.getHttpServer()).get('/api/trial');
  /** A trial asked for from `ip`, as `header` says it. */
  const start = (ip: string, { header = 'x-real-client', body = {} } = {}) =>
    request(t.app.getHttpServer()).post('/api/trial').set(header, ip).send(body);
  /** What each is answered, all asked for at once. */
  const statuses = async (ips: string[]) => {
    const answers = await Promise.all(ips.map((ip) => start(ip)));
    return answers.map((each) => each.status).toSorted((a, b) => a - b);
  };
  const trials = () => t.app.get(Database).db.$count(users, eq(users.trial, true));

  it('is a month that can’t follow another flight, by the same rule as an add', async () => {
    const budget = t.app.get<BudgetConfig>(BUDGET);
    budget.capUsd = FOLLOW_COST_USD;
    expect((await ask()).body).toEqual({ open: true, flights: 2 });
    budget.capUsd = FOLLOW_COST_USD - 0.01;
    expect((await ask()).body).toEqual({ open: false, flights: 2 });
    const refused = await start('203.0.113.1');
    expect([refused.status, refused.body]).toEqual([409, { error: 'TRIAL_FULL' }]);
    expect(await trials()).toBe(0);
    // Refused, it used up none of the address's.
    budget.capUsd = 10;
    expect(await statuses(['203.0.113.1', '203.0.113.1'])).toEqual([200, 200]);
  });

  it('is an address that has started its fill in a day, however many it asks for at once', async () => {
    // One connection's IPv6 addresses count as one.
    const same = ['2001:db8:1:2::1', '2001:db8:1:2::2', '2001:db8:1:2::3'];
    expect(await statuses(same)).toEqual([200, 200, 429]);
    const refused = await start('2001:db8:1:2::4');
    expect(refused.body).toEqual({ error: 'RATE_LIMITED' });
    expect((await start('2001:db8:1:3::1')).status).toBe(200);
    t.clock.advance(24 * HOUR);
    expect((await start('2001:db8:1:2::1')).status).toBe(200);
  });

  it('goes by no header but the trusted one', async () => {
    const header = 'x-forwarded-for';
    expect((await start('203.0.113.1', { header })).status).toBe(200);
    expect((await start('203.0.113.2', { header })).status).toBe(200);
    expect((await start('203.0.113.3', { header })).status).toBe(429);
  });

  it('is a day that has had its fill from every address together, counted in the database', async () => {
    const ips = [1, 2, 3, 4, 5, 6].map((n) => `203.0.113.${String(n)}`);
    expect(await statuses(ips)).toEqual([200, 200, 200, 200, 429, 429]);
    expect(await trials()).toBe(4);
    expect((await start('203.0.113.9')).body).toEqual({ error: 'RATE_LIMITED' });
    // Removing them makes no room: they were started all the same.
    const { db } = t.app.get(Database);
    await db.update(users).set({ disabledAt: t.clock.now() }).where(eq(users.trial, true));
    expect((await start('203.0.113.9')).status).toBe(429);
    t.clock.advance(24 * HOUR);
    expect((await start('203.0.113.9')).status).toBe(200);
  });

  it('is TRIAL off: a 404, whatever is sent', async () => {
    setting(t, 'TRIAL', 'off');
    expect((await ask()).status).toBe(404);
    expect((await start('203.0.113.1')).status).toBe(404);
    expect((await start('203.0.113.1', { body: { deviceName: 1 } })).status).toBe(404);
    expect(await trials()).toBe(0);
  });
});
