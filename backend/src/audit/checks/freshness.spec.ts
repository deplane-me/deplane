import { found, messages, queued, state, T0 } from './trail.fixture.js';

// The connection check's edges, on made-up trails.

const arrives = T0 / 1000 + 3600;
const ua60 = (minutesAfter: number, verdict: string) => ({
  name: 'UA 60',
  destination: 'MEL',
  gate: 'G98',
  terminal: 'I',
  departs: arrives + minutesAfter * 60,
  departsScheduled: arrives + minutesAfter * 60,
  verdict,
});
const update = (fields: Record<string, unknown>) =>
  queued(0, 'update', { payload: { aps: { 'content-state': state({ arrives, ...fields }) } } });

describe('the connection check', () => {
  it('is quiet with no connection, or one judged as the app judges it', () => {
    expect(found([update({})], 'activity-connection')).toEqual([]);
    expect(found([update({ connection: null })], 'activity-connection')).toEqual([]);
    const right = [
      update({ connection: ua60(144, 'SAFE') }),
      update({ connection: ua60(45, 'SAFE') }),
      update({ connection: ua60(44, 'TIGHT') }),
      update({ connection: ua60(15, 'TIGHT') }),
      update({ connection: ua60(14, 'AT_RISK') }),
    ];
    expect(found(right, 'activity-connection')).toEqual([]);
  });

  it('is quiet with a verdict one of the usual minimums gives, 90 minutes here', () => {
    const right = [
      update({ connection: ua60(70, 'AT_RISK') }),
      update({ connection: ua60(100, 'TIGHT') }),
    ];
    expect(found(right, 'activity-connection')).toEqual([]);
  });

  it('finds a verdict no usual minimum gives', () => {
    const wrong = [
      update({ connection: ua60(20, 'SAFE') }),
      update({ connection: ua60(200, 'TIGHT') }),
    ];
    expect(messages(wrong, 'activity-connection')).toEqual([
      'UA 60 20 min on is SAFE, should be TIGHT or AT_RISK',
      'UA 60 200 min on is TIGHT, should be SAFE',
    ]);
  });

  it('finds one leaving before it arrives or a day on, or from a cancelled flight', () => {
    const events = [
      update({ connection: ua60(-10, 'AT_RISK') }),
      update({ connection: ua60(24 * 60, 'SAFE') }),
      update({ phase: 'CANCELLED', connection: ua60(60, 'SAFE') }),
      update({ arrives: null, connection: ua60(60, 'SAFE') }),
    ];
    expect(messages(events, 'activity-connection')).toEqual([
      'UA 60 leaves -10 min after it arrives: not a connection',
      'UA 60 leaves 1440 min after it arrives: not a connection',
      'A cancelled flight connects to UA 60',
      'A connection to UA 60, but no arrival to time it from',
    ]);
  });
});
