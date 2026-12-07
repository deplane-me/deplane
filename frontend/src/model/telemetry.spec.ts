import { telemetryLine } from './telemetry.ts';

const off = { enabled: false, traces: null, logs: null, metrics: null };

describe('telemetryLine', () => {
  it('is Off when nothing is sent', () => {
    expect(telemetryLine(off)).toBe('Off');
  });

  it('names what goes to one place together', () => {
    expect(
      telemetryLine({ enabled: true, traces: 'otel:4318', logs: 'otel:4318', metrics: null }),
    ).toBe('Sending traces and logs to otel:4318');
    expect(
      telemetryLine({
        enabled: true,
        traces: 'otel:4318',
        logs: 'otel:4318',
        metrics: 'otel:4318',
      }),
    ).toBe('Sending traces, logs and metrics to otel:4318');
  });

  it('names each place when they differ', () => {
    expect(
      telemetryLine({ enabled: true, traces: 'tempo:4318', logs: 'logs:9428', metrics: null }),
    ).toBe('Sending traces to tempo:4318; logs to logs:9428');
  });
});
