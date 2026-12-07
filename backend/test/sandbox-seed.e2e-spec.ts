import { flightId } from '../src/flights/flight-id.js';
import { previewPicks } from '../src/providers/fake/preview.js';
import { startApp, type TestApp } from './support/app.js';
import {
  asDevice,
  DEVICE_A,
  DEVICE_B,
  myFlightIds,
  rowsIn,
  SANDBOX_A,
  SANDBOX_B,
} from './support/sandboxes.js';

// A sandbox's seed (src/flights/preview-seed.service.ts): a device's first
// request on a Preview Server saves the preview's flights in its own sandbox,
// as the shared preview has them, once a preview day. Each sandbox has its
// own: a seeded flight one takes off stays on in the other.
await vi.hoisted(async () => {
  (await import('./support/sandbox-env.js')).sandboxEnv();
});

/** The preview's picks at startApp's noon in San Francisco: what a fresh sandbox has. */
const SEEDED = previewPicks(new Date('2026-11-27T20:00:00Z'))
  .map((pick) => flightId(pick))
  .toSorted();

describe('a sandbox’s seed (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  it('gives a fresh device the preview’s flights on its first request', async () => {
    expect(SEEDED.length).toBeGreaterThan(4);
    expect(await myFlightIds(t, DEVICE_A)).toEqual(SEEDED);
    // Seeded once for the day, in its own sandbox only.
    expect(await rowsIn(t, 'preview_seeds', SANDBOX_A)).toBe(1);
    expect(await rowsIn(t, 'saved_flights', SANDBOX_A)).toBe(SEEDED.length);
    expect(await rowsIn(t, 'saved_flights', SANDBOX_B)).toBe(0);
  });

  it('seeds each device’s sandbox on its own, as legs of its own', async () => {
    expect(await myFlightIds(t, DEVICE_A)).toEqual(SEEDED);
    expect(await myFlightIds(t, DEVICE_B)).toEqual(SEEDED);
    expect(await rowsIn(t, 'flight_legs', SANDBOX_A)).toBe(
      await rowsIn(t, 'flight_legs', SANDBOX_B),
    );
    expect(await rowsIn(t, 'preview_seeds', SANDBOX_B)).toBe(1);
  });

  it('keeps one device’s removal of a seeded flight out of the other’s sandbox', async () => {
    const [gone = ''] = SEEDED;
    await myFlightIds(t, DEVICE_B);
    const removed = await asDevice<{ removeFlight: boolean }>(
      t,
      DEVICE_A,
      'mutation($id: ID!) { removeFlight(id: $id) }',
      { id: gone },
    );
    expect(removed.data.removeFlight).toBe(true);
    expect(await myFlightIds(t, DEVICE_A)).toEqual(SEEDED.filter((id) => id !== gone));
    expect(await myFlightIds(t, DEVICE_B)).toEqual(SEEDED);
    // And it stays off for the day: the sandbox isn't seeded again.
    t.clock.advance(60 * 60_000);
    expect(await myFlightIds(t, DEVICE_A)).not.toContain(gone);
  });
});
