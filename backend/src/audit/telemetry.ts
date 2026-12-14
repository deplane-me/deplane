import {
  type Attributes,
  type Counter,
  type Histogram,
  isSpanContextValid,
  metrics,
  SpanStatusCode,
  trace,
} from '@opentelemetry/api';

// The app's own spans and metrics, beside the general ones (HTTP, runtime,
// app.unhandled_errors: tracing.ts and core/error-telemetry.ts),
// to the same collector by the same OTEL_* settings: off without them, as in
// tests, where everything here is a no-op. Instruments are made on first use,
// not at import: the meter provider exists only once tracing.ts has started
// the SDK.

const COUNTERS = {
  'flights.polls': ['Polls of saved flights, by outcome', '{poll}'],
  'flights.provider.calls': ['Calls to the flight data provider, by endpoint and status', '{call}'],
  'flights.provider.cost': ['What provider calls cost, at the price list', 'USD'],
  'flights.provider.refusals': ['Provider calls the budget or rate limit refused', '{call}'],
  'flights.ingests': ['Observations written, by source and whether anything changed', '{ingest}'],
  'flights.changes': ['Changes reported (flight_changes rows), by field', '{change}'],
  'flights.pushes': ['Pushes, by kind and what became of them', '{push}'],
  'flights.audit.events': ['Audit trail events written, by kind', '{event}'],
  'flights.layout.matches': [
    "A flight's gate or terminal found on its airport's layout, by airport, field and outcome",
    '{match}',
  ],
  'flights.iroh.connections': [
    'Iroh connections accepted, by the path first chosen',
    '{connection}',
  ],
  'flights.iroh.streams': ['Iroh streams (one request each), by outcome', '{stream}'],
} as const;

const HISTOGRAMS = {
  'flights.poll.lateness': ['How long after it was due a poll ran', 's'],
  'flights.provider.duration': ['How long a provider call took', 'ms'],
  'flights.apns.duration': ['How long APNs took to answer a push', 'ms'],
} as const;

type CounterName = keyof typeof COUNTERS;
type HistogramName = keyof typeof HISTOGRAMS;

const meter = () => metrics.getMeter('flights');
const counters = new Map<CounterName, Counter>();
const histograms = new Map<HistogramName, Histogram>();

export function count(name: CounterName, attributes: Attributes, value = 1): void {
  let counter = counters.get(name);
  if (counter === undefined) {
    const [description, unit] = COUNTERS[name];
    counter = meter().createCounter(name, { description, unit });
    counters.set(name, counter);
  }
  counter.add(value, attributes);
}

export function measure(name: HistogramName, value: number, attributes: Attributes): void {
  let histogram = histograms.get(name);
  if (histogram === undefined) {
    const [description, unit] = HISTOGRAMS[name];
    histogram = meter().createHistogram(name, { description, unit });
    histograms.set(name, histogram);
  }
  histogram.record(value, attributes);
}

/** The outbox's depth and its oldest pending push's age, read when metrics are collected. */
export function observeOutbox(read: () => Promise<{ pending: number; oldestAgeS: number }>): void {
  const depth = meter().createObservableGauge('flights.outbox.pending', {
    description: 'Pushes waiting in the outbox',
    unit: '{push}',
  });
  const age = meter().createObservableGauge('flights.outbox.oldest_age', {
    description: 'How long the oldest pending push has waited',
    unit: 's',
  });
  meter().addBatchObservableCallback(
    async (result) => {
      const now = await read();
      result.observe(depth, now.pending);
      result.observe(age, now.oldestAgeS);
    },
    [depth, age],
  );
}

/** The open Iroh connections by the path each is on now (direct, relay), read when metrics are collected. */
export function observeIroh(read: () => Record<string, number>): void {
  const open = meter().createObservableGauge('flights.iroh.connections.open', {
    description: 'Open Iroh connections, by the path each is on now (direct or relay)',
    unit: '{connection}',
  });
  open.addCallback((result) => {
    for (const [path, value] of Object.entries(read())) {
      result.observe(value, { path });
    }
  });
}

/** The current trace's id, when tracing is on. */
export function currentTraceId(): string | null {
  const context = trace.getActiveSpan()?.spanContext();
  return context !== undefined && isSpanContextValid(context) ? context.traceId : null;
}

/** `fn` in a span of its own (flights.poll, flights.ingest …), marked failed if it throws. */
export function inSpan<T>(name: string, attributes: Attributes, fn: () => Promise<T>): Promise<T> {
  return trace.getTracer('flights').startActiveSpan(name, { attributes }, async (span) => {
    try {
      return await fn();
    } catch (error) {
      span.recordException(error instanceof Error ? error : String(error));
      span.setStatus({ code: SpanStatusCode.ERROR, message: String(error) });
      throw error;
    } finally {
      span.end();
    }
  });
}
