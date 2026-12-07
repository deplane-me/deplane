import { OTLPLogExporter as GrpcLogExporter } from '@opentelemetry/exporter-logs-otlp-grpc';
import { OTLPLogExporter as JsonLogExporter } from '@opentelemetry/exporter-logs-otlp-http';
import { OTLPLogExporter as ProtoLogExporter } from '@opentelemetry/exporter-logs-otlp-proto';
import { OTLPTraceExporter as GrpcTraceExporter } from '@opentelemetry/exporter-trace-otlp-grpc';
import { OTLPTraceExporter as JsonTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { OTLPTraceExporter as ProtoTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';
import type { logs, tracing } from '@opentelemetry/sdk-node';

import { protocolFor } from './config.js';

// The OTLP exporters for the protocol chosen (OTEL_EXPORTER_OTLP_PROTOCOL or
// a signal's own; http/protobuf unless said), as the SDK would pick them
// itself. Made here so sdk.ts can put the redaction in front. Each reads its
// endpoint, headers and timeout from the standard variables.

type Env = Readonly<Record<string, string | undefined>>;
type Protocol = ReturnType<typeof protocolFor>;

const TRACES: Record<Protocol, () => tracing.SpanExporter> = {
  grpc: () => new GrpcTraceExporter(),
  'http/json': () => new JsonTraceExporter(),
  'http/protobuf': () => new ProtoTraceExporter(),
};

const LOGS: Record<Protocol, () => logs.LogRecordExporter> = {
  grpc: () => new GrpcLogExporter(),
  'http/json': () => new JsonLogExporter(),
  'http/protobuf': () => new ProtoLogExporter(),
};

export const traceExporter = (env: Env): tracing.SpanExporter =>
  TRACES[protocolFor(env, 'traces')]();

export const logExporter = (env: Env): logs.LogRecordExporter => LOGS[protocolFor(env, 'logs')]();
