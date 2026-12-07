// OpenTelemetry: traces, logs and metrics, over OTLP to whatever the operator
// names (an OpenTelemetry Collector, VictoriaLogs, VictoriaMetrics, Jaeger,
// Tempo …). Off by default; docs/telemetry.md says what's sent and how to
// turn it on.
//
// Configured entirely by the standard OTEL_* environment variables:
// OTEL_EXPORTER_OTLP_ENDPOINT (or a signal's own,
// OTEL_EXPORTER_OTLP_TRACES_ENDPOINT, _LOGS_, _METRICS_),
// OTEL_EXPORTER_OTLP_HEADERS, OTEL_EXPORTER_OTLP_PROTOCOL, OTEL_SERVICE_NAME
// (deplane unless set), OTEL_RESOURCE_ATTRIBUTES, OTEL_TRACES_SAMPLER and the
// rest the SDK reads. A signal with no endpoint isn't sent
// (telemetry/config.ts). With none of them set, as in CI and tests, nothing
// is loaded but telemetry/config.ts: no SDK, no exporter, no network.
//
// - Traces: HTTP requests (not /health), GraphQL, Postgres queries made
//   inside a request or a job, outbound HTTP (FlightAware, the push relay),
//   each Graphile Worker job, and the app's own spans (audit/telemetry.ts).
// - Logs: pino's records (core/logging.ts), with the trace and span they were
//   written in; stdout's lines stay as they are.
// - Metrics: HTTP request durations (by route and status), Node's runtime,
//   app.unhandled_errors (core/error-telemetry.ts) and the app's own
//   (audit/telemetry.ts).
// Spans and log records are redacted before they leave (telemetry/redact.ts).
//
// Loaded before the app with `node --import ./dist/tracing.js dist/main.js`
// (the image's CMD, platforms/docker/Dockerfile, `npm run start:prod`, and
// the Mac app). Auto-instrumentation works by patching http, express, pg and
// the rest as they're loaded, so it has to start before any of them are.
// Under ESM a plain first import isn't early enough: imports are resolved
// before any module body runs.
import type { NodeSDK } from '@opentelemetry/sdk-node';

import { environmentFor, setRunningTelemetry, telemetryConfig } from './telemetry/config.js';

const config = telemetryConfig(process.env);

async function start(): Promise<NodeSDK> {
  Object.assign(process.env, environmentFor(process.env, config));
  // Only now: the SDK and its instrumentations are a lot to load for a
  // server that sends nothing.
  const [{ getNodeAutoInstrumentations }, { ExpressLayerType }, { register }, redact, sdk] =
    await Promise.all([
      import('@opentelemetry/auto-instrumentations-node'),
      import('@opentelemetry/instrumentation-express'),
      import('import-in-the-middle/register-hooks.mjs'),
      import('./telemetry/redact.js'),
      import('./telemetry/sdk.js'),
    ]);
  redact.rememberEnvironmentSecrets(process.env);
  // Nest 12 is ESM-only, and ESM modules can only be patched through a loader
  // hook (CommonJS ones, like express and http, are patched without it).
  // This is import-in-the-middle's synchronous hook, on module.registerHooks().
  register();
  return sdk.startTelemetry(
    config,
    process.env,
    getNodeAutoInstrumentations({
      // A span per file read is noise for a web app.
      '@opentelemetry/instrumentation-fs': { enabled: false },
      // Likewise one per Express middleware (body parsers and the like,
      // seven per request); the route handler's span is kept.
      '@opentelemetry/instrumentation-express': {
        ignoreLayersType: [ExpressLayerType.MIDDLEWARE],
      },
      // The generic `router` package's instrumentation: Express 5 is built
      // on it, so it repeats Express's spans as "middleware - patched" and
      // a second "request handler". Express's own instrumentation is enough.
      '@opentelemetry/instrumentation-router': { enabled: false },
      '@opentelemetry/instrumentation-http': {
        // The probes hit /health every few seconds; tracing them would
        // bury every real request.
        ignoreIncomingRequestHook: (request) => request.url === '/health',
      },
      // Only queries inside something traced (a request, a job): Graphile
      // Worker's own polling, every few seconds, would otherwise be a trace
      // of its own each time.
      '@opentelemetry/instrumentation-pg': { requireParentSpan: true },
    }),
  );
}

const sdk = config.enabled ? await start() : undefined;
setRunningTelemetry(sdk === undefined ? telemetryConfig({}) : config);

// Flush spans and logs still in the batch before the process exits. Called
// from AppModule's shutdown hook, which Nest runs on SIGTERM
// (enableShutdownHooks in core/setup.ts), so a pod stopped by a rollout
// doesn't drop its last traces.
export async function shutdownTracing(): Promise<void> {
  await sdk?.shutdown();
}
