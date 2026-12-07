// Reading the repo's YAML for the contract tests (deploy.spec.ts), each file through a schema of just the fields a test
// checks, so a missing or renamed field fails with its path.
import { readFileSync } from 'node:fs';

import { type Document, parseAllDocuments } from 'yaml';
import { z } from 'zod';

export const read = (path: string): string =>
  readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function toJs(document: Document): unknown {
  const value: unknown = document.toJS();
  return value;
}

/** Every document in a multi-document YAML file. */
export const documents = (path: string): unknown[] =>
  parseAllDocuments(read(path)).map((document) => toJs(document));

/** The one document in a YAML file, through `schema`. */
export function parse<T>(path: string, schema: z.ZodType<T>): T {
  const all = documents(path);
  expect(all).toHaveLength(1);
  return schema.parse(all[0]);
}

export const Step = z.object({
  id: z.string().default(''),
  uses: z.string().default(''),
  run: z.string().default(''),
});

export const runs = (steps: z.infer<typeof Step>[]): string =>
  steps.map((step) => step.run).join('\n');

// The app's name: new.py renames it, with everything else, from the template's.
export const APP = z.object({ name: z.string() }).parse(JSON.parse(read('package.json'))).name;
