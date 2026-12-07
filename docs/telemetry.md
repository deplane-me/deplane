# Telemetry: traces, logs and metrics

A Deplane server can send its traces, logs and metrics over OpenTelemetry's
protocol (OTLP) to a backend you run or choose: an OpenTelemetry Collector,
VictoriaLogs, VictoriaMetrics, Jaeger, Tempo, VictoriaTraces, or a hosted
service that takes OTLP.

**It's off by default.** With none of the variables below set, the server
loads no telemetry code, starts no exporter and makes no network call for
it. Deplane's authors never receive any of it: it goes only to the
endpoints you set.

## Turning it on

The standard OpenTelemetry environment variables, in the server's environment
(docs/configuration.md, "Where settings go"):

| Variable                             | What it does                                                                                                             |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `OTEL_EXPORTER_OTLP_ENDPOINT`        | Sends traces, logs and metrics here (`/v1/traces`, `/v1/logs` and `/v1/metrics` are added): a collector, say             |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | Traces only, to this exact URL. Likewise `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` and `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT`    |
| `OTEL_EXPORTER_OTLP_HEADERS`         | Headers sent with each export, `name=value,name=value`: an API key or `Authorization` for a hosted backend               |
| `OTEL_EXPORTER_OTLP_PROTOCOL`        | `http/protobuf` (the default), `http/json` or `grpc`; or per signal, `OTEL_EXPORTER_OTLP_LOGS_PROTOCOL` and so on        |
| `OTEL_SERVICE_NAME`                  | The service's name in your backend: `deplane` unless set                                                                 |
| `OTEL_RESOURCE_ATTRIBUTES`           | More about this server, `key=value,key=value` (`deployment.environment.name=home`). The build is `service.version`       |
| `OTEL_TRACES_SAMPLER`                | Which traces are kept: all of them unless set; `parentbased_traceidratio` with `OTEL_TRACES_SAMPLER_ARG=0.1` for a tenth |
| `OTEL_SDK_DISABLED`                  | `true` turns it all off again, whatever else is set                                                                      |

A signal with no endpoint isn't sent: set only
`OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` and the server sends its logs and nothing
else. `OTEL_TRACES_EXPORTER=none` (or `_LOGS_`, `_METRICS_`) leaves one out
when the general endpoint would send it, and `OTEL_TRACES_EXPORTER=console`
prints spans on stdout instead, for a look without a backend. The rest of
OpenTelemetry's SDK variables (timeouts, batch sizes, the metrics interval
`OTEL_METRIC_EXPORT_INTERVAL`) work as they're documented by OpenTelemetry.

Settings › Diagnostics in the web UI says whether it's on, and to which hosts.
The Mac app has the endpoint in its Settings, under Diagnostics.

## What's sent

- **Traces:** each HTTP request (not the `/health` probes) and its GraphQL
  operation, the Postgres queries made for it, outbound HTTP (FlightAware's
  AeroAPI, the push relay), each background job (`job poll-leg`,
  `job send-push` …) with its queries and calls, and the server's own spans:
  `flights.poll`, `flights.ingest`, `flights.plan`, `flights.push.send`
  (docs/DESIGN.md, "The audit trail").
- **Logs:** the server's log lines (what it writes to stdout as JSON), each
  with the trace and span it was written in, so a log line and its trace find
  each other. Stdout is unchanged.
- **Metrics:** HTTP request durations by route and status, Node's runtime
  (event loop, heap, garbage collection), `app.unhandled_errors`, and the
  server's own: polls, provider calls and their cost, pushes, the outbox,
  Iroh connections (docs/DESIGN.md lists them).

These include flight numbers, airports and times, as the server's own logs
do: they're what the server works on.

### What's never sent

Before a span or a log record leaves, `backend/src/telemetry/redact.ts`
replaces with `[REDACTED]`:

- any attribute or log field whose name says it's a secret (`authorization`,
  `cookie`, `x-apikey`, `api_key`, `token`, `ticket`, `secret`, `password`,
  `pairing_code`, `x-deplane-device` …), however deeply nested;
- in any text: query parameters such as `code`, `ticket`, `token` and `key`
  (pairing and invite links included), a URL's user and password, bearer
  tokens, the server's API keys (`sk_…`), push tokens, Iroh tickets;
- the values the environment holds as secrets (`AEROAPI_KEY`, `APNS_KEY`, the
  database's password, the OTLP headers' values), and the FlightAware key
  saved in Settings, wherever they turn up.

Postgres queries are sent as the statement, never its parameters, and
GraphQL operations with their literal values masked. Metrics carry routes
and counts, nothing secret.

## Retention

You're responsible for how long your telemetry backend keeps what it
receives, flight data in traces and logs included: set its retention there.
Deplane's own limit on FlightAware's raw data (docs/flightaware-data.md)
covers the server's database, not a backend you send telemetry to.

## Examples

### An OpenTelemetry Collector

One endpoint for the server, and the collector sends each signal on:

```sh
OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4318
```

```yaml
# otel-collector config
receivers:
  otlp:
    protocols:
      http:
        endpoint: 0.0.0.0:4318
processors:
  batch: {}
exporters:
  otlp_http/victorialogs:
    logs_endpoint: http://victorialogs:9428/insert/opentelemetry/v1/logs
  otlp_http/victoriametrics:
    metrics_endpoint: http://victoriametrics:8428/opentelemetry/v1/metrics
  otlp_grpc/jaeger:
    endpoint: jaeger:4317
    tls:
      insecure: true
service:
  pipelines:
    traces: { receivers: [otlp], processors: [batch], exporters: [otlp_grpc/jaeger] }
    logs: { receivers: [otlp], processors: [batch], exporters: [otlp_http/victorialogs] }
    metrics: { receivers: [otlp], processors: [batch], exporters: [otlp_http/victoriametrics] }
```

### Straight to VictoriaLogs, VictoriaMetrics and a traces backend

With no collector, each signal to its own backend. A signal's own endpoint is
used as it's written, path and all:

```sh
# VictoriaLogs' OTLP ingestion
OTEL_EXPORTER_OTLP_LOGS_ENDPOINT=http://victorialogs:9428/insert/opentelemetry/v1/logs
# VictoriaMetrics' OTLP ingestion
OTEL_EXPORTER_OTLP_METRICS_ENDPOINT=http://victoriametrics:8428/opentelemetry/v1/metrics
# One of: VictoriaTraces, Jaeger, Tempo
OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://victoriatraces:10428/insert/opentelemetry/v1/traces
# OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://jaeger:4318/v1/traces
# OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://tempo:4318/v1/traces
```

In VictoriaLogs, the server's lines are then `service.name:deplane`.

### Docker

In the `.env` beside `compose.yaml`:

```sh
OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4318
```

### Kubernetes

In `platforms/kubernetes/deployment.yaml`'s `env` (a header with a key from a
Secret, for a hosted backend):

```yaml
- name: OTEL_EXPORTER_OTLP_ENDPOINT
  value: http://otel-collector.monitoring.svc.cluster.local:4318
- name: OTEL_EXPORTER_OTLP_HEADERS
  valueFrom:
    secretKeyRef:
      name: otlp
      key: headers
```

## How it works

`backend/src/tracing.ts` runs before the app (`node --import ./dist/tracing.js
dist/main.js`, as the image and the Mac app start it) and reads the
environment (`backend/src/telemetry/config.ts`). When something is set, it
loads OpenTelemetry's Node SDK and its automatic instrumentation (HTTP,
Express, GraphQL, Postgres, outbound fetch, pino) and starts exporting, with
the redaction in front (`backend/src/telemetry/sdk.ts`). When nothing is,
none of it is loaded.
