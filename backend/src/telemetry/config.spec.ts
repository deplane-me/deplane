import {
  endpointFor,
  environmentFor,
  hostOf,
  protocolFor,
  runningTelemetry,
  sendsOtlp,
  telemetryConfig,
} from './config.js';

describe('telemetryConfig', () => {
  it('is off with nothing set', () => {
    expect(telemetryConfig({})).toEqual({
      enabled: false,
      signals: { traces: null, logs: null, metrics: null },
    });
  });

  it('is off with only a service name or resource attributes', () => {
    expect(
      telemetryConfig({ OTEL_SERVICE_NAME: 'deplane', OTEL_RESOURCE_ATTRIBUTES: 'a=b' }).enabled,
    ).toBe(false);
  });

  it('sends everything to OTEL_EXPORTER_OTLP_ENDPOINT, naming only its host', () => {
    expect(
      telemetryConfig({ OTEL_EXPORTER_OTLP_ENDPOINT: 'https://user:pw@otel.example.com:4318/x' }),
    ).toEqual({
      enabled: true,
      signals: {
        traces: { to: 'otel.example.com:4318' },
        logs: { to: 'otel.example.com:4318' },
        metrics: { to: 'otel.example.com:4318' },
      },
    });
  });

  it('sends a signal with its own endpoint, and only those, when there is no general one', () => {
    const config = telemetryConfig({
      OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: 'http://logs:9428/insert/opentelemetry/v1/logs',
    });
    expect(config.enabled).toBe(true);
    expect(config.signals).toEqual({ traces: null, logs: { to: 'logs:9428' }, metrics: null });
  });

  it('prefers a signal’s own endpoint over the general one', () => {
    const env = {
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector:4318',
      OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: 'http://vm:8428/opentelemetry/v1/metrics',
    };
    expect(endpointFor(env, 'metrics')).toBe('http://vm:8428/opentelemetry/v1/metrics');
    expect(endpointFor(env, 'traces')).toBe('http://collector:4318');
    expect(telemetryConfig(env).signals.metrics).toEqual({ to: 'vm:8428' });
  });

  it('leaves out a signal whose exporter is none', () => {
    const config = telemetryConfig({
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector:4318',
      OTEL_METRICS_EXPORTER: 'none',
    });
    expect(config.signals.metrics).toBeNull();
    expect(config.signals.traces).not.toBeNull();
  });

  it('is off with OTEL_SDK_DISABLED=true, whatever else is set', () => {
    expect(
      telemetryConfig({
        OTEL_SDK_DISABLED: 'true',
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector:4318',
      }).enabled,
    ).toBe(false);
  });

  it('turns on a console exporter without an endpoint', () => {
    expect(telemetryConfig({ OTEL_TRACES_EXPORTER: 'console' }).signals).toEqual({
      traces: { to: 'console' },
      logs: null,
      metrics: null,
    });
    expect(sendsOtlp({ OTEL_TRACES_EXPORTER: 'console' }, 'traces')).toBe(false);
  });
});

describe('environmentFor', () => {
  it('turns off the signals with nowhere to go, so they never reach localhost', () => {
    const env = { OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: 'http://tempo:4318/v1/traces' };
    expect(environmentFor(env, telemetryConfig(env))).toEqual({
      OTEL_LOGS_EXPORTER: 'none',
      OTEL_METRICS_EXPORTER: 'none',
      OTEL_SERVICE_NAME: 'deplane',
    });
  });

  it('keeps a service name that is set, and adds the build as service.version', () => {
    const env = {
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector:4318',
      OTEL_SERVICE_NAME: 'flights',
      OTEL_RESOURCE_ATTRIBUTES: 'k8s.pod.name=x',
      IMAGE: '205-46a5e58',
    };
    expect(environmentFor(env, telemetryConfig(env))).toEqual({
      OTEL_RESOURCE_ATTRIBUTES: 'k8s.pod.name=x,service.version=205-46a5e58',
    });
  });

  it('leaves a service.version that is set', () => {
    const env = {
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector:4318',
      OTEL_RESOURCE_ATTRIBUTES: 'service.version=1',
      IMAGE: 'local',
    };
    expect(environmentFor(env, telemetryConfig(env))).toEqual({ OTEL_SERVICE_NAME: 'deplane' });
  });
});

describe('protocolFor', () => {
  it('is http/protobuf unless one is chosen, a signal’s own first', () => {
    expect(protocolFor({}, 'traces')).toBe('http/protobuf');
    expect(protocolFor({ OTEL_EXPORTER_OTLP_PROTOCOL: 'grpc' }, 'logs')).toBe('grpc');
    expect(
      protocolFor(
        { OTEL_EXPORTER_OTLP_PROTOCOL: 'grpc', OTEL_EXPORTER_OTLP_LOGS_PROTOCOL: 'http/json' },
        'logs',
      ),
    ).toBe('http/json');
    expect(protocolFor({ OTEL_EXPORTER_OTLP_PROTOCOL: 'carrier-pigeon' }, 'traces')).toBe(
      'http/protobuf',
    );
  });
});

describe('hostOf', () => {
  it('keeps the host and port of a URL, or of a bare gRPC address', () => {
    expect(hostOf('http://otel-collector.tracing.svc.cluster.local:4318')).toBe(
      'otel-collector.tracing.svc.cluster.local:4318',
    );
    expect(hostOf('collector:4317')).toBe('collector:4317');
    expect(hostOf('user:secret@collector:4317/x')).toBe('collector:4317');
  });
});

it('runs with nothing sent until tracing.ts says otherwise', () => {
  expect(runningTelemetry().enabled).toBe(false);
});
