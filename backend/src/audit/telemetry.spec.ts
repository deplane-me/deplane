import {
  type BatchObservableCallback,
  createNoopMeter,
  metrics,
  type ObservableCallback,
} from '@opentelemetry/api';

import { count, currentTraceId, inSpan, measure, observeIroh, observeOutbox } from './telemetry.js';

// The app's spans and metrics with no SDK started, as in tests and a local
// run: everything a no-op that never gets in the way, and the outbox gauges
// read when a meter collects them (a stand-in meter here).

describe('the app’s telemetry', () => {
  afterEach(() => {
    metrics.disable();
  });

  it('counts and measures to nowhere without an SDK, and has no trace id', () => {
    expect(() => {
      count('flights.polls', { data_source: 'preview', outcome: 'ok' });
      measure('flights.apns.duration', 4, { kind: 'alert', status: '200' });
    }).not.toThrow();
    expect(currentTraceId()).toBeNull();
  });

  it('runs a span’s work and hands back what it gave, or what it threw', async () => {
    await expect(inSpan('flights.test', {}, () => Promise.resolve(7))).resolves.toBe(7);
    await expect(inSpan('flights.test', {}, () => Promise.reject(new Error('no')))).rejects.toThrow(
      'no',
    );
  });

  it('reads the outbox when its gauges are collected', async () => {
    const meter = createNoopMeter();
    let collect: BatchObservableCallback | undefined;
    meter.addBatchObservableCallback = (callback) => {
      collect = callback;
    };
    metrics.setGlobalMeterProvider({ getMeter: () => meter });
    const read = vi.fn<() => Promise<{ pending: number; oldestAgeS: number }>>(() =>
      Promise.resolve({ pending: 3, oldestAgeS: 12 }),
    );
    observeOutbox(read);
    const observe = vi.fn<(observable: unknown, value: number) => void>();
    await collect?.({ observe });
    expect(read).toHaveBeenCalledTimes(1);
    expect(observe.mock.calls.map(([, value]) => value)).toEqual([3, 12]);
  });

  it('reads the open Iroh connections by path when the gauge is collected', async () => {
    const meter = createNoopMeter();
    const gauge = meter.createObservableGauge('stand-in');
    let collect: ObservableCallback | undefined;
    gauge.addCallback = (callback) => {
      collect = callback;
    };
    meter.createObservableGauge = () => gauge;
    metrics.setGlobalMeterProvider({ getMeter: () => meter });
    observeIroh(() => ({ direct: 2, relay: 1 }));
    const observe = vi.fn<(value: number, attributes: unknown) => void>();
    await collect?.({ observe });
    expect(observe.mock.calls).toEqual([
      [2, { path: 'direct' }],
      [1, { path: 'relay' }],
    ]);
  });
});
