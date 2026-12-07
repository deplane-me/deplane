// @vitest-environment node
import { readFileSync } from 'node:fs';

import { generated } from './codegen.ts';

// src/gql/ is what `npm run codegen` makes now: a query changed without it,
// the backend's schema changed under it (backend/schema.graphql, an input of
// this package's tests: turbo.json), or a generated file edited by hand,
// fails here. The fix is `npm run codegen --workspace frontend`, then commit
// what it wrote.
const files = await generated();

describe('the GraphQL types (src/gql/)', () => {
  it('has files', () => {
    expect(files.size).toBeGreaterThan(0);
  });

  it.each([...files.keys()])('%s is up to date (npm run codegen)', (file) => {
    expect(readFileSync(file, 'utf8')).toBe(files.get(file));
  });
});
