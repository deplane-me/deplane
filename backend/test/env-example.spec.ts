import { z } from 'zod';

import { EnvSchema } from '../src/env.js';

// .env.example lists every variable the app reads, with its default, from
// src/env.ts: so it can't drift from what the app actually checks.
// Regenerate it with `npx vitest run test/env-example.spec.ts -u`.
const Properties = z.record(
  z.string(),
  z.object({
    description: z.string(),
    default: z.union([z.string(), z.number()]).optional(),
    examples: z.array(z.string()).optional(),
    enum: z.array(z.string()).optional(),
  }),
);

const options = (values: string[] | undefined): string =>
  values === undefined ? '' : ` (${values.join(', ')})`;

function exampleFile(): string {
  const { properties } = z
    .object({ properties: Properties })
    .parse(z.toJSONSchema(EnvSchema, { io: 'input' }));
  const variables = Object.entries(properties).flatMap(([name, property]) => [
    `# ${property.description}${options(property.enum)}`,
    `# ${name}=${String(property.default ?? property.examples?.[0] ?? '')}`,
    '',
  ]);
  return [
    '# Every variable the app reads (src/env.ts), commented out at its default',
    '# (or an example, for one with no default).',
    '# Copy to .env and uncomment what you change; ConfigModule loads it.',
    '',
    ...variables,
  ].join('\n');
}

describe('.env.example', () => {
  it('lists every variable in src/env.ts, with its default', async () => {
    await expect(exampleFile()).toMatchFileSnapshot('../.env.example');
  });
});
