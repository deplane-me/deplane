import { desc, eq } from 'drizzle-orm';
import request from 'supertest';
import { z } from 'zod';

import { auditEvents } from '../src/audit/audit.table.js';
import { Database } from '../src/core/database/index.js';
import { startApp, type TestApp } from './support/app.js';
import { asKey, redeem } from './support/members.js';
import { setting } from './support/setting.js';

// Starting a trial (src/trial/trial.controller.ts) as the app does, with no
// key: whether it's open, and the key it gives. What stops one starting:
// trial-limits.e2e-spec.ts. What it may do then: trial-flights.e2e-spec.ts
// and trial-leak.e2e-spec.ts.
vi.hoisted(() => {
  process.env.TRIAL = 'on';
  process.env.TRIAL_OPEN = 'on';
  process.env.RATE_LIMIT_PER_MINUTE = '1000';
  process.env.AEROAPI_MONTHLY_CAP_USD = '10';
});

const Started = z.strictObject({
  apiKey: z.string(),
  keyId: z.uuid(),
  ticket: z.null(),
  url: z.null(),
  server: z.record(z.string(), z.unknown()),
  user: z.strictObject({ id: z.uuid(), name: z.string(), role: z.literal('MEMBER') }),
});

describe('starting a trial (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await t.close();
  });

  const ask = () => request(t.app.getHttpServer()).get('/api/trial');
  const start = (body: object = {}) => request(t.app.getHttpServer()).post('/api/trial').send(body);

  it('says whether it’s open and how many flights, and nothing else', async () => {
    const response = await ask();
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ open: true, flights: 2 });
    expect(response.headers['cache-control']).toBe('public, max-age=60');
  });

  it('starts one whatever the phone calls itself', async () => {
    expect((await start({ deviceName: 'Ana’s\u0000iPhone' })).status).toBe(200);
  });

  it('gives a key of their own, for a member marked as a trial', async () => {
    const response = await start({ deviceName: 'Ana’s iPhone' });
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    const started = Started.parse(response.body);
    const { data } = await asKey(
      t,
      started.apiKey,
    )(`{
      viewer { keyId userId name role canManageServer trial { flightsAllowed flightsUsed } }
      serverInfo { previewOnly }
    }`);
    expect(data).toEqual({
      viewer: {
        keyId: started.keyId,
        userId: started.user.id,
        name: 'Ana’s iPhone',
        role: 'MEMBER',
        canManageServer: false,
        trial: { flightsAllowed: 2, flightsUsed: 0 },
      },
      serverInfo: { previewOnly: false },
    });
  });

  it('answers as an invite does, less what it follows', async () => {
    const started = Started.parse((await start()).body);
    const invite = await t.gql<{ createInvite: { code: string } }>(
      'mutation { createInvite(name: "Sam") { code } }',
    );
    const invited = await redeem(t, invite.data.createInvite.code);
    const { follow, follows, ...rest } = z.record(z.string(), z.unknown()).parse(invited.raw);
    expect([follow, follows]).toEqual([null, []]);
    expect(new Set(Object.keys(started))).toEqual(new Set(Object.keys(rest)));
    expect(started.server).toEqual(rest['server']);
  });

  it('needs no body at all', async () => {
    const response = await request(t.app.getHttpServer()).post('/api/trial');
    expect(Started.parse(response.body).user.name).toBe('Trial');
  });

  it('is written in the audit trail, without the key', async () => {
    const started = Started.parse((await start()).body);
    const [event] = await t.app
      .get(Database)
      .db.select()
      .from(auditEvents)
      .where(eq(auditEvents.kind, 'trial.started'))
      .orderBy(desc(auditEvents.id));
    expect(event?.detail).toEqual({ userId: started.user.id, keyId: started.keyId });
    expect(JSON.stringify(event)).not.toContain(started.apiKey);
  });

  it('takes no one new while it’s closed, and lets those it has go on', async () => {
    const { apiKey } = Started.parse((await start()).body);
    setting(t, 'TRIAL_OPEN', 'off');
    expect((await ask()).body).toEqual({ open: false, flights: 2 });
    const refused = await start();
    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({ error: 'TRIAL_FULL' });
    expect(refused.headers['cache-control']).toBe('no-store');
    const added = await asKey(
      t,
      apiKey,
    )('mutation { addFlight(id: "UAL60-KSFO-2026-11-27") { id } }');
    expect(added.errors).toBeUndefined();
  });
});
