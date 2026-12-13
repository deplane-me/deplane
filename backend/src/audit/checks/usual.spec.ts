import { ev, messages } from './trail.fixture.js';

// The usual-terminal check's edges, on made-up trails: one leg, one decision,
// one look of one call and page; a failed try, then a successful one, is fine.

const LEG = { legId: 'leg-1' };
const decided = (minute: number) => ev(minute, 'usual.decided', { ...LEG, detail: { look: true } });
const looked = (minute: number, correlationId: string, detail: Record<string, unknown> = {}) =>
  ev(minute, 'usual.looked', { ...LEG, correlationId, detail });
const call = (minute: number, correlationId: string, pages = 1) =>
  ev(minute, 'provider.call', {
    ...LEG,
    correlationId,
    detail: { purpose: 'track', endpoint: '/flights/{ident}', status: 'ok', pages, costUsd: 0.005 },
  });

describe('the usual-terminal check', () => {
  it('is quiet for one decision and one look of one page, after a failed try', () => {
    const events = [
      decided(0),
      looked(1, 'try-1', { error: 'Overpass answered 504' }),
      call(2, 'try-2'),
      looked(2, 'try-2'),
    ];
    expect(messages(events, 'usual-once')).toEqual([]);
    // Its call is a look's, not a read's.
    expect(messages(events, 'read-paid')).toEqual([]);
  });

  it('finds a second decision, a second look, and a look of more than one call or page', () => {
    expect(messages([decided(0), decided(5)], 'usual-once')).toEqual(['Decided more than once']);
    expect(messages([looked(1, 'a'), looked(9, 'b')], 'usual-once')).toEqual([
      'Looked up more than once',
    ]);
    expect(messages([call(1, 'a', 2), looked(1, 'a')], 'usual-once')).toEqual([
      'A look made 1 call(s), 2 page(s)',
    ]);
    expect(messages([call(1, 'a'), call(1, 'a'), looked(1, 'a')], 'usual-once')).toEqual([
      'A look made 2 call(s), 2 page(s)',
    ]);
  });
});
