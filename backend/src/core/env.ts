import { z } from 'zod';

// The general environment variables, checked once at startup by
// ConfigModule. ../env.ts adds the app's own with CoreEnvSchema.extend(), and
// passes the result to ConfigModule.forRoot({ validationSchema }).
// A missing or malformed one stops the process with the variable's name, so a
// bad Deployment fails its rollout instead of a request failing later.
// tracing.ts reads the OTEL_* ones itself: it runs before Nest does.
export const CoreEnvSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development')
    .describe('production in the image'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000).describe('Port to listen on'),
  IMAGE: z
    .string()
    .min(1)
    .default('unknown')
    .describe('The image tag, baked in by CI; reported by GET /'),
  NODE_NAME: z
    .string()
    .min(1)
    .default('unknown')
    .describe('The node the pod runs on, from the Deployment'),
  OTEL_SERVICE_NAME: z
    .string()
    .min(1)
    .default('unknown')
    .describe("The app's name, from the Deployment; tracing.ts uses it too"),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info')
    .describe("pino's log level"),
  // core/database: migrated at startup, then queried through
  // Drizzle. Without it the app runs, and what needs the database answers
  // 503. Its direct host, not a transaction pooler: migrations take a
  // session lock.
  DATABASE_URL: z
    .url({ protocol: /^postgres(?:ql)?$/u })
    .optional()
    .describe('Postgres connection string (npm run db:up starts one locally)')
    .meta({ examples: ['postgres://app:app@localhost:5432/app'] }),
  WEB_ROOT: z
    .string()
    .min(1)
    .optional()
    .describe("The frontend's build, served at / (by default frontend/dist, beside backend/)"),
  RATE_LIMIT_PER_MINUTE: z.coerce
    .number()
    .int()
    .positive()
    .default(600)
    .describe('Requests a client may make per minute before getting 429s (not /health)'),
});

export type CoreEnv = z.infer<typeof CoreEnvSchema>;
