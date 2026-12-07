import { logs, NodeSDK, type NodeSDKConfiguration, tracing } from '@opentelemetry/sdk-node';

import { sendsOtlp, type TelemetryConfig } from './config.js';
import { logExporter, traceExporter } from './exporters.js';
import { RedactingLogRecordProcessor } from './log-processor.js';
import { RedactingSpanExporter } from './span-exporter.js';

type Env = Readonly<Record<string, string | undefined>>;

/**
 * The OpenTelemetry SDK, started: traces and logs through the redaction
 * (redact.ts), metrics as the SDK sets them up from the environment (they
 * carry routes and counts, nothing secret). The rest (endpoints, headers, the
 * sampler, timeouts, batch sizes, resource attributes) the SDK and its
 * exporters read from the standard OTEL_* variables themselves.
 */
export function startTelemetry(
  config: TelemetryConfig,
  env: Env,
  instrumentations: NodeSDKConfiguration['instrumentations'],
): NodeSDK {
  const traces =
    config.signals.traces === null
      ? undefined
      : new RedactingSpanExporter(
          sendsOtlp(env, 'traces') ? traceExporter(env) : new tracing.ConsoleSpanExporter(),
        );
  const logsTo =
    config.signals.logs === null
      ? undefined
      : sendsOtlp(env, 'logs')
        ? new logs.BatchLogRecordProcessor({ exporter: logExporter(env) })
        : new logs.SimpleLogRecordProcessor({ exporter: new logs.ConsoleLogRecordExporter() });
  const sdk = new NodeSDK({
    ...(traces === undefined ? { spanProcessors: [] } : { traceExporter: traces }),
    logRecordProcessors: logsTo === undefined ? [] : [new RedactingLogRecordProcessor(), logsTo],
    instrumentations,
  });
  sdk.start();
  return sdk;
}
