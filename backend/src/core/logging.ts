import { ConfigService } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';

import type { CoreEnv } from './env.js';

// Structured logs: one JSON object per line on stdout, which is what the
// cluster keeps and what a log store would ingest. Inside a traced request,
// OpenTelemetry's pino instrumentation adds trace_id and span_id, so a log
// line and its trace in Jaeger/Tempo find each other.
export const Logging = LoggerModule.forRootAsync({
  inject: [ConfigService],
  useFactory: (config: ConfigService<CoreEnv, true>) => ({
    pinoHttp: {
      level: config.get('LOG_LEVEL', { infer: true }),
      // One line per request, except the probes': /health is hit every few
      // seconds and says nothing.
      autoLogging: { ignore: (request) => request.url === '/health' },
      // Never write credentials to the log.
      redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
    },
  }),
});
