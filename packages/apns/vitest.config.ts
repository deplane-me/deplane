import { defineConfig } from 'vitest/config';

// The APNs client against its local stub (src/stub.ts): never Apple.
export default defineConfig({
  test: {
    globals: true,
    include: ['src/**/*.spec.ts'],
    coverage: {
      include: ['src/**'],
      exclude: ['src/index.ts'],
      // A little under what the tests cover now: falling below fails the check.
      thresholds: { statements: 90, branches: 80, functions: 90, lines: 90 },
    },
  },
});
