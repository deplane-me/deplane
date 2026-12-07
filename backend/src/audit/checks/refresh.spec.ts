import { attempt, found, messages, queued, registered } from './trail.fixture.js';

// The refresh check's edges, on made-up trails.

const refresh = (minute: number, outboxId: number, detail: Record<string, unknown> = {}) =>
  queued(minute, 'refresh', { priority: 5, ...detail }, { outboxId });
const sent = (minute: number, outboxId: number, result = 'sent') =>
  attempt(minute, { push: 'refresh', outboxId, result }, { outboxId });

describe('the refresh check', () => {
  it('is quiet for refreshes 10 minutes apart, each sent before the next', () => {
    const events = [refresh(0, 1), sent(0, 1), refresh(5, 2), sent(10, 2), refresh(30, 3)];
    expect(found([...events, sent(30, 3)], 'refresh-rate')).toEqual([]);
  });

  it('finds a second refresh queued while one is unsent', () => {
    expect(messages([refresh(0, 1), refresh(1, 2)], 'refresh-rate')).toEqual([
      'A second refresh queued for 7b0c3f5e while outbox row 1 was unsent',
    ]);
    // Once the first is done, or cancelled with the device silenced, another may wait.
    expect(found([refresh(0, 1), sent(0, 1, 'failed'), refresh(1, 2)], 'refresh-rate')).toEqual([]);
    const silenced = queued(1, 'any', { cancelled: [1] });
    expect(found([refresh(0, 1), silenced, refresh(2, 2)], 'refresh-rate')).toEqual([]);
  });

  it('finds two refreshes sent under 10 minutes apart', () => {
    const events = [refresh(0, 1), sent(0, 1), refresh(3, 2), sent(4, 2)];
    expect(messages(events, 'refresh-rate')).toEqual(['Refreshes to 7b0c3f5e 4 min apart']);
  });

  it('waits for a held refresh’s dueAt before calling it stuck, and finds one with no token', () => {
    const held = refresh(0, 1, { dueAt: '2026-11-27T20:09:00Z' });
    expect(found([held], 'outbox-stuck')).toMatchObject([
      { message: 'Outbox row 1 not tried 351 min on' },
    ]);
    expect(found([held, sent(9, 1)], 'outbox-stuck')).toEqual([]);
    expect(messages([registered(0, { apnsToken: null }), refresh(1, 1)], 'switches')).toEqual([
      'Sent a refresh to a device with no token',
    ]);
  });
});
