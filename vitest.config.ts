import { defineConfig } from 'vitest/config';

// The repo's own tests (see tsconfig.json). backend/ and frontend/ run theirs.
export default defineConfig({
  test: {
    globals: true,
    include: ['scripts/**/*.spec.ts', 'test/**/*.spec.ts', 'template/**/*.spec.ts'],
  },
});
