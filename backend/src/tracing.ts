// OpenTelemetry tracing and metrics, to an OpenTelemetry Collector. The
// metrics are the HTTP instrumentation's request durations (by route and
// status), Node's runtime (event loop, heap, GC), app.unhandled_errors
// (core/error-telemetry.ts) and the app's own (audit/telemetry.ts).
//
// Loaded before the app with `node --import ./dist/tracing.js dist/main.js`
// (the image's CMD, platforms/docker/Dockerfile, and `npm run start:prod`).
// Auto-instrumentation works by patching http, express and @nestjs/core as
// they're loaded, so it has to start before any of them are. Under ESM a
// plain first import isn't early enough: imports are resolved before any
// module body runs.
//
// Configured entirely by the standard OTEL_* environment variables
// (platforms/kubernetes/deployment.yaml sets them): OTEL_SERVICE_NAME,
// OTEL_EXPORTER_OTLP_ENDPOINT, OTEL_RESOURCE_ATTRIBUTES. With none of them
// set, as in CI and tests, tracing stays off.
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { ExpressLayerType } from '@opentelemetry/instrumentation-express';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { register } from 'import-in-the-middle/register-hooks.mjs';

const env = (name: string): string => process.env[name] ?? '';

const enabled =
  env('OTEL_SDK_DISABLED') !== 'true' &&
  (env('OTEL_EXPORTER_OTLP_ENDPOINT') !== '' || env('OTEL_TRACES_EXPORTER') !== '');

// The image tag (baked in by CI as IMAGE) as service.version, so a trace says
// which build served it. Added to the env the SDK reads its resource from.
if (
  enabled &&
  env('IMAGE') !== '' &&
  !/(?:^|,)service\.version=/u.test(env('OTEL_RESOURCE_ATTRIBUTES'))
) {
  process.env.OTEL_RESOURCE_ATTRIBUTES = [
    env('OTEL_RESOURCE_ATTRIBUTES'),
    `service.version=${env('IMAGE')}`,
  ]
    .filter((attribute) => attribute !== '')
    .join(',');
}

// Nest 12 is ESM-only, and ESM modules can only be patched through a loader
// hook (CommonJS ones, like express and http, are patched without it). This
// is import-in-the-middle's synchronous hook, on module.registerHooks().
if (enabled) {
  register();
}

const sdk = enabled
  ? new NodeSDK({
      instrumentations: [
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
        }),
      ],
    })
  : undefined;

sdk?.start();

// Flush spans still in the batch before the process exits. Called from
// AppModule's shutdown hook, which Nest runs on SIGTERM (enableShutdownHooks
// in core/setup.ts), so a pod stopped by a rollout doesn't drop its last
// traces.
export async function shutdownTracing(): Promise<void> {
  await sdk?.shutdown();
}
