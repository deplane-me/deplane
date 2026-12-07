import { ActivityService } from '../src/audit/activity.service.js';
import { AuditReader } from '../src/audit/reader.service.js';
import { Database } from '../src/core/database/index.js';
import { PlacementService } from '../src/flights/placement.service.js';
import { FlightStore } from '../src/flights/store.js';
import { UsageService } from '../src/providers/usage/usage.service.js';
import { DevicesService } from '../src/push/devices.service.js';
import { devicesIn, refreshesOf } from '../src/push/outbox.js';
import { startApp, type TestApp } from './support/app.js';
import { A, B, FLIGHT, type Seeded, seedTwo } from './support/two-sources.js';

// The data-source gate (src/sourced/) end to end: two preview data sources
// in one database, as a public Preview Server would have them, each with the
// same flight saved (so the same natural key in both), a phone, a refresh in
// the outbox, the calls the fake was asked and the trail's events. Every
// read through the app's services answers from its own data source only.

describe('two data sources in one database (e2e)', () => {
  let t: TestApp;
  let a: Seeded;
  let b: Seeded;

  beforeAll(async () => {
    t = await startApp();
    ({ a, b } = await seedTwo(t));
  });

  afterAll(async () => {
    await t.close();
  });

  it('stores the same flight in each as a leg of its own', async () => {
    const placement = t.app.get(PlacementService);
    expect(a.legId).not.toBe(b.legId);
    expect(await placement.legForId(A, FLIGHT)).toBe(a.legId);
    expect(await placement.legForId(B, FLIGHT)).toBe(b.legId);
  });

  it("reads each one's flights, saved flights and calls, never the other's", async () => {
    const store = t.app.get(FlightStore);
    const both = [a.legId, b.legId];
    expect(await store.savedLegIds(A, t.ownerId)).toEqual([a.legId]);
    expect((await store.records(A, both)).map((record) => record.legId)).toEqual([a.legId]);
    expect((await store.records(B, both)).map((record) => record.legId)).toEqual([b.legId]);
    const calls = await store.calls(A, both);
    expect([...calls.keys()]).toEqual([a.legId]);
    expect(new Set([...calls.values()].flat().map((call) => call.dataSource))).toEqual(
      new Set([A]),
    );
  });

  it("reads each one's provider calls and usage, never the other's", async () => {
    const usage = t.app.get(UsageService);
    const recent = await usage.recent(A, 'fake', 100);
    expect(recent.length).toBe(await t.calls(A));
    expect(new Set(recent.map((call) => call.dataSource))).toEqual(new Set([A]));
    expect((await usage.usage(B, 'fake')).calls).toBe(await t.calls(B));
  });

  it("reads each one's devices, never the other's", async () => {
    const devices = t.app.get(DevicesService);
    expect(await devices.device(A, b.device.id)).toBeNull();
    expect((await devices.device(B, b.device.id))?.id).toBe(b.device.id);
    const inA = await t.app.get(Database).db.transaction((tx) => devicesIn(tx, A));
    expect(inA.map((device) => device.id)).toEqual([a.device.id]);
  });

  it("reads each one's outbox, even for a phone named in both", async () => {
    const waiting = await t.app
      .get(Database)
      .db.transaction(async (tx) => [
        (await refreshesOf(tx, a.device)).waiting,
        (await refreshesOf(tx, { ...a.device, dataSource: B })).waiting,
      ]);
    expect(waiting).toEqual([a.outboxId, b.outboxId]);
  });

  it("reads each one's audit trail, never the other's", async () => {
    const events = await t.app.get(AuditReader).events(A, { limit: 1000, includeRaw: false });
    expect(events.rows.length).toBeGreaterThan(0);
    expect(new Set(events.rows.map((row) => row.dataSource))).toEqual(new Set([A]));
    const latest = await t.app.get(ActivityService).latest(B, 1000, []);
    expect(latest.length).toBeGreaterThan(0);
    expect(new Set(latest.map((row) => row.dataSource))).toEqual(new Set([B]));
  });
});
