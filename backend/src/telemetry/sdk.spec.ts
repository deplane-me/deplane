import { createServer, type IncomingHttpHeaders } from 'node:http';
import { createRequire } from 'node:module';

import { context, trace } from '@opentelemetry/api';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import type { NodeSDK } from '@opentelemetry/sdk-node';
import type pinoType from 'pino';

import { environmentFor, telemetryConfig } from './config.js';
import { forgetSecrets, REDACTED, rememberEnvironmentSecrets } from './redact.js';
import { startTelemetry } from './sdk.js';

// The SDK as tracing.ts starts it, sending to a fake OTLP/HTTP receiver: a
// span (protobuf, the default) and a pino log line (JSON, chosen for logs
// alone) arrive, redacted, and nothing goes where no endpoint says.

interface Received {
  path: string;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

const API_KEY = `sk_${'Q9w8E7r6T5'.repeat(4)}abc`;
const FLIGHTAWARE_KEY = 'fa-secret-key-0123456789';

const received: Received[] = [];
const server = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (chunk: Buffer) => {
    chunks.push(chunk);
  });
  req.on('end', () => {
    received.push({ path: req.url ?? '', headers: req.headers, body: Buffer.concat(chunks) });
    const type = req.headers['content-type'] ?? 'application/json';
    res.writeHead(200, { 'content-type': type });
    res.end(type.includes('json') ? '{}' : '');
  });
});
let base = '';
let sdk: NodeSDK | undefined;

/** What the receiver got at `path`. */
function at(path: string): Received {
  const found = received.find((request) => request.path === path);
  if (found === undefined) {
    throw new Error(`Nothing was sent to ${path}`);
  }
  return found;
}

beforeAll(async () => {
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve();
    });
  });
  const address = server.address();
  base = `http://127.0.0.1:${typeof address === 'object' && address !== null ? address.port : 0}`;
});

afterAll(async () => {
  await sdk?.shutdown();
  forgetSecrets();
  vi.unstubAllEnvs();
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
});

it('sends redacted spans and logs to the endpoints named, with trace ids on the logs, and nothing else', async () => {
  const env: Record<string, string> = {
    OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `${base}/v1/traces`,
    OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: `${base}/insert/opentelemetry/v1/logs`,
    OTEL_EXPORTER_OTLP_LOGS_PROTOCOL: 'http/json',
    OTEL_EXPORTER_OTLP_HEADERS: 'x-scope-orgid=deplane-test',
    OTEL_NODE_ENABLED_INSTRUMENTATIONS: 'pino',
    OTEL_NODE_RESOURCE_DETECTORS: 'env',
    AEROAPI_KEY: FLIGHTAWARE_KEY,
  };
  const config = telemetryConfig(env);
  expect(config.signals.metrics).toBeNull();
  for (const [name, value] of Object.entries({ ...env, ...environmentFor(env, config) })) {
    vi.stubEnv(name, value);
  }
  rememberEnvironmentSecrets(process.env);
  sdk = startTelemetry(config, process.env, getNodeAutoInstrumentations());

  // Required after the instrumentation is on, as the app's nestjs-pino does.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const pino = createRequire(import.meta.url)('pino') as typeof pinoType;
  const lines: string[] = [];
  const logger = pino(
    { level: 'info' },
    {
      write: (line: string) => {
        lines.push(line);
      },
    },
  );

  const span = trace.getTracer('test').startSpan('GET /api/events', {
    attributes: {
      'http.request.header.authorization': `Bearer ${API_KEY}`,
      'url.full': `${base}/api/events?token=${API_KEY}`,
      'flights.leg': 'UAL60',
    },
  });
  span.recordException(new Error(`AeroAPI refused ${FLIGHTAWARE_KEY}`));
  // The log line written inside the span carries its trace id.
  context.with(trace.setSpan(context.active(), span), () => {
    logger.info(
      { req: { url: '/api/pair?code=ABCD-EFGH', headers: { authorization: 'Bearer x' } } },
      `paired with ${API_KEY}`,
    );
  });
  span.end();
  await sdk.shutdown();
  sdk = undefined;

  // stdout's line is pino's own, as it was.
  expect(lines.join('')).toContain('/api/pair?code=ABCD-EFGH');

  expect(received.map(({ path }) => path).toSorted()).toEqual([
    '/insert/opentelemetry/v1/logs',
    '/v1/traces',
  ]);
  expect(received.map(({ headers }) => headers['x-scope-orgid'])).toEqual([
    'deplane-test',
    'deplane-test',
  ]);

  const spans = at('/v1/traces');
  expect(spans.headers['content-type']).toBe('application/x-protobuf');
  const spanBytes = spans.body.toString('latin1');
  expect(spanBytes).toContain('deplane');
  expect(spanBytes).toContain('UAL60');
  expect(spanBytes).toContain(REDACTED);
  expect(spanBytes).not.toContain(API_KEY);
  expect(spanBytes).not.toContain(FLIGHTAWARE_KEY);

  const logBody = at('/insert/opentelemetry/v1/logs').body.toString();
  expect(logBody).not.toContain(API_KEY);
  expect(logBody).not.toContain('ABCD-EFGH');
  expect(logBody).toContain(`/api/pair?code=${REDACTED}`);
  expect(JSON.parse(logBody)).toMatchObject({
    resourceLogs: [
      {
        resource: {
          // oxlint-disable-next-line typescript/no-unsafe-assignment
          attributes: expect.arrayContaining([
            { key: 'service.name', value: { stringValue: 'deplane' } },
          ]),
        },
        scopeLogs: [
          {
            logRecords: [
              {
                body: { stringValue: `paired with sk_${REDACTED}` },
                traceId: span.spanContext().traceId,
              },
            ],
          },
        ],
      },
    ],
  });
});
