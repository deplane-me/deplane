import { checkBatch, checkClientEvent, type ClientEvent, MAX_BATCH } from './client-events.js';

// What the phone may report (AUDIT-CONTRACT.md): known kinds, bounded text,
// a time near now, a token kept as 8 characters. Made-up events.

const NOW = new Date('2026-11-28T03:00:00Z');
const EVENT: ClientEvent = {
  id: '0d9e6c1a-1b2c-4d3e-8f4a-5b6c7d8e9f00',
  kind: 'push_received',
  at: new Date('2026-11-28T02:59:00Z'),
  flightId: 'UAL2012-KEWR-2026-11-27',
  notificationId: 'UAL2012-KEWR-2026-11-27',
};

describe('the phone’s events', () => {
  it('keeps a good one, its token cut to 8 characters, and when it came', () => {
    const checked = checkClientEvent(
      {
        ...EVENT,
        token: 'ab'.repeat(32),
        detail: '{"liveActivities":true}',
        observedAt: new Date(1_795_813_530_000),
      },
      NOW,
    );
    expect(checked).toMatchObject({
      key: EVENT.id,
      kind: 'push_received',
      at: EVENT.at,
      flightId: EVENT.flightId,
      detail: {
        token: 'abababab',
        notificationId: EVENT.notificationId,
        observedAt: 1_795_813_530,
        extra: { liveActivities: true },
        receivedAt: NOW,
        event: null,
      },
    });
  });

  it.each([
    [{ id: 'not an id!' }, 'id is letters'],
    [{ kind: 'push_teleported' }, 'kind is one of'],
    [{ at: new Date('2026-11-01T00:00:00Z') }, 'at is within the last 7 days'],
    [{ at: new Date('2026-11-28T04:00:00Z') }, 'at is within the last 7 days'],
    [{ at: new Date('nonsense') }, 'at is within the last 7 days'],
    [{ flightId: 'ual 2012' }, 'flightId is a flight’s id'],
    [{ token: 'not-hex' }, 'token is hex'],
    [{ observedAt: new Date('nonsense') }, 'observedAt is an instant'],
    [{ appVersion: 'x'.repeat(101) }, 'appVersion is at most 100'],
    [{ state: 'denied\nthen' }, 'state is at most 100'],
    [{ detail: 'x'.repeat(2001) }, 'detail is at most 2000'],
    [{ detail: '[1,2]' }, 'detail is a JSON object'],
    [{ detail: '{not json' }, 'detail is a JSON object'],
  ])('turns away %o, saying why', (bad, reason) => {
    expect(checkClientEvent({ ...EVENT, ...bad }, NOW)).toContain(reason);
  });

  it('takes a batch of up to 100, and no more', () => {
    expect(() => {
      checkBatch(Array.from({ length: MAX_BATCH }));
    }).not.toThrow();
    expect(() => {
      checkBatch(Array.from({ length: MAX_BATCH + 1 }));
    }).toThrow('At most 100 events');
  });
});
