import { context, metrics, SpanStatusCode, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { RPCType, setRPCMetadata } from '@opentelemetry/core';
import { AggregationTemporality, MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';

import { ErrorTelemetry, errorType } from './error-telemetry.js';

// Reads the counters on demand.
class Reader extends MetricReader {
  constructor() {
    super({ aggregationTemporalitySelector: () => AggregationTemporality.CUMULATIVE });
  }
  protected async onForceFlush(): Promise<void> {}
  protected async onShutdown(): Promise<void> {}
}

const spans = new InMemorySpanExporter();
const tracer = new BasicTracerProvider({
  spanProcessors: [new SimpleSpanProcessor(spans)],
}).getTracer('test');
const reader = new Reader();

beforeAll(() => {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
});

afterAll(() => {
  context.disable();
  metrics.disable();
});

afterEach(() => {
  spans.reset();
});

/** Each data point of app.unhandled_errors, as its attributes and count. */
async function unhandledErrors(): Promise<{ attributes: object; value: unknown }[]> {
  const { resourceMetrics } = await reader.collect();
  const metric = resourceMetrics.scopeMetrics
    .flatMap((scope) => scope.metrics)
    .find((candidate) => candidate.descriptor.name === 'app.unhandled_errors');
  return (metric?.dataPoints ?? []).map(({ attributes, value }) => ({ attributes, value }));
}

/** Runs `inside` in a request: a server span with its route, and a handler span. */
function inRequest(route: string, inside: () => void): void {
  const server = tracer.startSpan('GET');
  const withRequest = setRPCMetadata(trace.setSpan(context.active(), server), {
    type: RPCType.HTTP,
    span: server,
    route,
  });
  context.with(withRequest, () => {
    const handler = tracer.startSpan('request handler');
    context.with(trace.setSpan(context.active(), handler), inside);
    handler.end();
  });
  server.end();
}

describe('ErrorTelemetry', () => {
  // After the meter provider is set, as in production, where the SDK starts
  // before the app does.
  let telemetry: ErrorTelemetry;
  beforeAll(() => {
    telemetry = new ErrorTelemetry();
  });

  it('puts the exception on the request’s trace and marks it failed', () => {
    inRequest('/api/things/:id', () => {
      telemetry.record(new RangeError('out of things'));
    });

    const finished = spans.getFinishedSpans();
    expect(finished.map((span) => span.name).toSorted()).toEqual(['GET', 'request handler']);
    for (const span of finished) {
      expect(span.status).toEqual({ code: SpanStatusCode.ERROR, message: 'out of things' });
      expect(span.attributes['error.type']).toBe('RangeError');
      expect(span.events).toHaveLength(1);
      expect(span.events[0]?.name).toBe('exception');
      expect(span.events[0]?.attributes).toMatchObject({
        'exception.type': 'RangeError',
        'exception.message': 'out of things',
      });
      expect(String(span.events[0]?.attributes?.['exception.stacktrace'])).toMatch(
        /^RangeError: out of things\n\s+at /u,
      );
    }
  });

  it('counts it by kind and route', async () => {
    inRequest('/api/counted', () => {
      telemetry.record(new TypeError('a'));
      telemetry.record(new TypeError('b'));
    });

    expect(await unhandledErrors()).toContainEqual({
      attributes: { 'error.type': 'TypeError', 'http.route': '/api/counted' },
      value: 2,
    });
  });

  it('copes with something thrown that isn’t an Error, outside any request', async () => {
    expect(() => {
      telemetry.record('a string');
    }).not.toThrow();

    expect(spans.getFinishedSpans()).toEqual([]);
    expect(await unhandledErrors()).toContainEqual({
      attributes: { 'error.type': 'string' },
      value: 1,
    });
  });
});

describe('errorType', () => {
  it('is the class of an Error, subclasses included', () => {
    expect(errorType(new RangeError('x'))).toBe('RangeError');
    expect(errorType(new Error('x'))).toBe('Error');
  });

  it('is the type of anything else thrown', () => {
    expect(errorType(42)).toBe('number');
    expect(errorType(null)).toBe('object');
  });
});
