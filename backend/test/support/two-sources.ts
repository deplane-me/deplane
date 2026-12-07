import { Database } from '../../src/core/database/index.js';
import type { DataSource } from '../../src/data-source.js';
import { FlightsService } from '../../src/flights/flights.service.js';
import { DevicesService } from '../../src/push/devices.service.js';
import { type DeviceRow, enqueue, type Tx } from '../../src/push/outbox.js';
import type { TestApp } from './app.js';
import { hex, IPAD, PHONE } from './push.js';

// Two data sources in one database, as a public Preview Server would have
// them (`preview:<device>`), each with the same flight saved, a phone of its
// own and a refresh waiting in the outbox; test/data-source-isolation.e2e-spec.ts
// reads each back through the app's services.

export const A: DataSource = 'preview:a';
export const B: DataSource = 'preview:b';
/** In the fake's timetable on startApp's day, so both data sources store the same flight. */
export const FLIGHT = 'UAL2012-KEWR-2026-11-27';

export interface Seeded {
  dataSource: DataSource;
  legId: string;
  device: DeviceRow;
  /** The refresh waiting for A's phone in this data source's outbox. */
  outboxId: number;
}

const inTx = <T>(t: TestApp, work: (tx: Tx) => Promise<T>): Promise<T> =>
  t.app.get(Database).db.transaction(work);

function phone(t: TestApp, dataSource: DataSource, deviceId: string): Promise<DeviceRow> {
  const input = {
    deviceId,
    name: deviceId,
    environment: 'development' as const,
    apnsToken: hex(deviceId.slice(0, 2)),
    startToken: null,
    notifications: true,
    liveActivities: false,
    notify: null,
  };
  return t.app.get(DevicesService).register(dataSource, input, null);
}

/**
 * Both data sources seeded. Each outbox has a refresh naming A's phone (B's
 * too: an outbox row's device is any phone's), so the device id alone can't
 * keep them apart.
 */
export async function seedTwo(t: TestApp): Promise<{ a: Seeded; b: Seeded }> {
  const flights = t.app.get(FlightsService);
  const devices = { [A]: await phone(t, A, PHONE), [B]: await phone(t, B, IPAD) };
  // Saved, then polled an hour and a half later (as flight-calls.e2e-spec.ts): a call for each leg.
  t.clock.set('2026-11-27T18:00:00Z');
  const legs = {
    [A]: (await flights.add(A, t.ownerId, FLIGHT)).legId,
    [B]: (await flights.add(B, t.ownerId, FLIGHT)).legId,
  };
  t.clock.set('2026-11-27T19:30:00Z');
  await t.poll();
  const seed = async (dataSource: DataSource): Promise<Seeded> => {
    const legId = legs[dataSource];
    const now = t.clock.at(dataSource);
    const push = {
      dataSource,
      device: devices[A],
      legId: legId ?? '',
      kind: 'refresh' as const,
      tokenKind: 'device' as const,
      token: devices[A].apnsToken ?? '',
      pushType: 'background' as const,
      topic: 'me.deplane.test',
      priority: 5,
      payload: { aps: { 'content-available': 1 } },
    };
    const [outboxId] = await inTx(t, (tx) => enqueue(tx, [push], now, now));
    return { dataSource, legId: legId ?? '', device: devices[dataSource], outboxId: outboxId ?? 0 };
  };
  return { a: await seed(A), b: await seed(B) };
}
