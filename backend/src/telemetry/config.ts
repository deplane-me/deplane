// What the server sends to an OpenTelemetry backend, from the standard OTEL_*
// environment variables (docs/telemetry.md): traces, logs and metrics, each
// sent only where an endpoint names somewhere for it. Off by default: with
// none of them set nothing is started, nothing is sent, and tracing.ts loads
// nothing but this file.
//
// Plain functions over an environment, so the rules have tests
// (config.spec.ts); tracing.ts applies them to process.env before the
// OpenTelemetry SDK reads it.

const SIGNALS = ['traces', 'logs', 'metrics'] as const;
export type Signal = (typeof SIGNALS)[number];

type Env = Readonly<Record<string, string | undefined>>;

/** Where one signal goes: the endpoint's host, never its path or credentials, for Settings. */
interface SignalTarget {
  /** `host:port` of the OTLP endpoint, or the exporter's name (`console`) when it isn't OTLP. */
  readonly to: string;
}

export interface TelemetryConfig {
  readonly enabled: boolean;
  readonly signals: Readonly<Record<Signal, SignalTarget | null>>;
}

const DEFAULT_SERVICE_NAME = 'deplane';

const UPPER: Record<Signal, string> = { traces: 'TRACES', logs: 'LOGS', metrics: 'METRICS' };

const read = (env: Env, name: string): string => env[name]?.trim() ?? '';

/** `OTEL_TRACES_EXPORTER` and the like, as the SDK reads it: a comma-separated list. */
const exporters = (env: Env, signal: Signal): string[] =>
  read(env, `OTEL_${UPPER[signal]}_EXPORTER`)
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name !== '');

/** The signal's OTLP endpoint: its own (`OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`), else the general one. */
export function endpointFor(env: Env, signal: Signal): string {
  const own = read(env, `OTEL_EXPORTER_OTLP_${UPPER[signal]}_ENDPOINT`);
  return own === '' ? read(env, 'OTEL_EXPORTER_OTLP_ENDPOINT') : own;
}

/** An endpoint as Settings shows it: `host:port`, no scheme, path, user or password. */
export function hostOf(endpoint: string): string {
  const host = URL.parse(endpoint)?.host ?? '';
  // gRPC endpoints may be written without a scheme (collector:4317), which
  // URL reads as a scheme and a path.
  return host === '' ? endpoint.replace(/^[^@/]*@/u, '').replace(/\/.*$/u, '') : host;
}

function target(env: Env, signal: Signal): SignalTarget | null {
  const chosen = exporters(env, signal);
  if (chosen.includes('none')) {
    return null;
  }
  const endpoint = endpointFor(env, signal);
  const other = chosen.filter((name) => name !== 'otlp');
  if (endpoint !== '' && (chosen.length === 0 || chosen.includes('otlp'))) {
    return { to: hostOf(endpoint) };
  }
  // An exporter named outright without an endpoint: `console`, for a look on stdout.
  return other.length > 0 ? { to: other.join(', ') } : null;
}

/** What's sent where, from the environment. Off unless an endpoint (or an exporter) is set. */
export function telemetryConfig(env: Env): TelemetryConfig {
  const signals = {
    traces: target(env, 'traces'),
    logs: target(env, 'logs'),
    metrics: target(env, 'metrics'),
  };
  const disabled = read(env, 'OTEL_SDK_DISABLED').toLowerCase() === 'true';
  const enabled = !disabled && SIGNALS.some((signal) => signals[signal] !== null);
  return enabled
    ? { enabled, signals }
    : { enabled, signals: { traces: null, logs: null, metrics: null } };
}

/**
 * What tracing.ts adds to the environment before the SDK reads it:
 * - a signal with nowhere to go turned off (`OTEL_LOGS_EXPORTER=none`), where
 *   the SDK would otherwise send it to localhost:4318: setting only
 *   `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` sends traces and nothing else;
 * - `OTEL_SERVICE_NAME` deplane, unless set;
 * - the build (IMAGE) as `service.version`, unless set, so a trace says which
 *   build served it.
 */
export function environmentFor(env: Env, config: TelemetryConfig): Record<string, string> {
  const added: Record<string, string> = {};
  for (const signal of SIGNALS) {
    const name = `OTEL_${UPPER[signal]}_EXPORTER`;
    if (config.signals[signal] === null) {
      added[name] = 'none';
    }
  }
  if (read(env, 'OTEL_SERVICE_NAME') === '') {
    added.OTEL_SERVICE_NAME = DEFAULT_SERVICE_NAME;
  }
  const attributes = read(env, 'OTEL_RESOURCE_ATTRIBUTES');
  const image = read(env, 'IMAGE');
  if (image !== '' && !/(?:^|,)\s*service\.version=/u.test(attributes)) {
    added.OTEL_RESOURCE_ATTRIBUTES = [attributes, `service.version=${image}`]
      .filter((attribute) => attribute !== '')
      .join(',');
  }
  return added;
}

/** The OTLP protocol for a signal: its own, else the general one, else http/protobuf. */
export function protocolFor(env: Env, signal: Signal): 'grpc' | 'http/json' | 'http/protobuf' {
  const own = read(env, `OTEL_EXPORTER_OTLP_${UPPER[signal]}_PROTOCOL`);
  const chosen = own === '' ? read(env, 'OTEL_EXPORTER_OTLP_PROTOCOL') : own;
  return chosen === 'grpc' || chosen === 'http/json' ? chosen : 'http/protobuf';
}

/** Whether the signal goes over OTLP (as opposed to only `console`). */
export function sendsOtlp(env: Env, signal: Signal): boolean {
  const chosen = exporters(env, signal);
  return endpointFor(env, signal) !== '' && (chosen.length === 0 || chosen.includes('otlp'));
}

// What this process started with: tracing.ts sets it, Settings reads it
// (graphql/telemetry.resolver.ts). Off until then, as in tests and in a
// process started without `--import ./dist/tracing.js`.
let running: TelemetryConfig = telemetryConfig({});

export function setRunningTelemetry(config: TelemetryConfig): void {
  running = config;
}

/** What this process sends where, as it started. */
export function runningTelemetry(): TelemetryConfig {
  return running;
}
