import { context, metrics, type Span, SpanStatusCode, trace } from '@opentelemetry/api';
import { getRPCMetadata } from '@opentelemetry/core';

// What an unhandled error (a 5xx) leaves behind besides its log line: the
// exception on the request's trace, which is then marked as failed, and a
// count by kind and route for the dashboards. ProblemDetailsFilter calls it.
//
// The HTTP instrumentation already marks a 5xx's server span as an error, but
// only with the status code; this adds which exception it was, its message
// and stack, so the trace in Jaeger/Tempo says why. A 4xx is the client's
// mistake, not the app's, and is left alone, as OpenTelemetry's conventions
// say.

/** The exception's class (TypeError, QueryFailedError), as `error.type`. */
export function errorType(exception: unknown): string {
  if (exception instanceof Error) {
    return exception.constructor.name;
  }
  return typeof exception;
}

function asError(exception: unknown): Error {
  return exception instanceof Error ? exception : new Error(String(exception));
}

function markFailed(span: Span, error: Error, type: string): void {
  span.recordException(error);
  span.setStatus({ code: SpanStatusCode.ERROR, message: error.message });
  span.setAttribute('error.type', type);
}

export class ErrorTelemetry {
  // Looked up here, not at import: the meter provider exists only once
  // tracing.ts has started the SDK, and the API hands out a no-op meter
  // before that. Without OTEL_* set (tests, a local run) everything here is
  // a no-op.
  private readonly unhandled = metrics.getMeter('app').createCounter('app.unhandled_errors', {
    description: 'Errors no handler dealt with, answered with a 5xx',
    unit: '{error}',
  });

  record(exception: unknown): void {
    const error = asError(exception);
    const type = errorType(exception);
    const active = context.active();
    // The request's root (server) span, which is what trace searches and the
    // HTTP metrics look at, and the route it matched. Set by the HTTP and
    // Express instrumentations.
    const request = getRPCMetadata(active);
    const spans = new Set([request?.span, trace.getSpan(active)]);
    for (const span of spans) {
      if (span?.isRecording() === true) {
        markFailed(span, error, type);
      }
    }
    this.unhandled.add(1, {
      'error.type': type,
      ...(request?.route === undefined ? {} : { 'http.route': request.route }),
    });
  }
}
