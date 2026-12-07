import tsconfigPaths from 'vite-tsconfig-paths';
import { defineConfig } from 'vitest/config';

// CI's runner pods cap Vitest's workers with VITEST_MAX_WORKERS. Vitest
// applies the variable to every project after its config, over e2e's
// fileParallelism: false, so the e2e files ran four at a time, each with its
// own Postgres, and the check job was OOM-killed. Read it here as the cap and
// hide it from Vitest, so e2e stays one file at a time.
const maxWorkers = Number(process.env.VITEST_MAX_WORKERS) || undefined;
delete process.env.VITEST_MAX_WORKERS;

// E2E_WORKERS: how many e2e files at once; three in CI, else one. Each holds
// its own Postgres, ~0.9 GB, so it's what memory allows: four took the 44
// files from 232 s to 140 s on an 8-core Linux machine, peaking at 3.6 GB (2026-12-02).
// Three fit CI's 6 GiB runners beside the frontend's Storybook tests.
const e2eWorkers = Number(process.env.E2E_WORKERS) || (process.env.CI === undefined ? 1 : 3);

// Two projects, one run: `npm test` (unit), `npm run test:e2e`, or both with
// coverage (`npm run test:cov`, which `npm run check` uses), so coverage
// counts what the e2e tests exercise too.
export default defineConfig({
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`.
  plugins: [tsconfigPaths()],
  resolve: {
    // graphql ships CommonJS (index.js, what Node loads) and an ES module
    // (index.mjs, what Vite prefers). @nestjs/graphql requires the first, so
    // the app's own imports must get the same copy, as they do under Node:
    // two copies can't share a schema.
    alias: [{ find: /^graphql$/u, replacement: 'graphql/index.js' }],
  },
  test: {
    globals: true,
    root: './',
    maxWorkers,
    // GitHub's ubuntu-latest runners take 5-6 s for the heavier e2e tests
    // (a PGlite Postgres and the whole app per file), over vitest's 5 s
    // default; self-hosted runners took under 5. Both projects inherit these.
    testTimeout: 30_000,
    hookTimeout: 60_000,
    projects: [
      // Projects with their own maxWorkers run as groups, one after the
      // other: the unit tests, then the e2e files.
      {
        extends: true,
        test: { name: 'unit', include: ['**/*.spec.ts'], sequence: { groupOrder: 0 } },
      },
      {
        extends: true,
        test: {
          name: 'e2e',
          include: ['**/*.e2e-spec.ts'],
          // One file at a time unless E2E_WORKERS says more (above): each
          // starts its own Postgres (PGlite), so files in parallel need that
          // much memory per worker.
          fileParallelism: e2eWorkers > 1,
          maxWorkers: e2eWorkers,
          sequence: { groupOrder: 1 },
          // A Postgres per test file, as DATABASE_URL (test/support/database.ts).
          setupFiles: ['test/support/database.ts'],
          // The app logs every request; the tests' own output is what matters.
          // A low rate limit, so a test can reach it.
          // WEB_ROOT: a stand-in for frontend/dist.
          // The poller off: the tests poll when they choose (startApp's poll).
          // The provider's rate limit high, but for the tests of it.
          // OPEN_ACCESS off, the default, said here so a local .env can't turn
          // it on: the tests are about keys, and a request with none is
          // refused; test/open-access.e2e-spec.ts turns it on.
          // PUSH off, where unset is Deplane's own relay: the push tests'
          // stubs set their own (test/support/apns-stub.ts, relay-stub.ts),
          // and test/push-default.e2e-spec.ts unsets it.
          env: {
            PUSH: 'off',
            OPEN_ACCESS: 'off',
            LOG_LEVEL: 'silent',
            RATE_LIMIT_PER_MINUTE: '20',
            WEB_ROOT: 'test/fixtures/web',
            POLLER: 'off',
            AEROAPI_RESULT_SETS_PER_MINUTE: '1000',
          },
        },
      },
    ],
    coverage: {
      include: ['src/**'],
      // Bootstrap (and the CLI's), tracing, which only runs with OTEL_* set, and
      // the tables' declarations, which drizzle-kit reads (test/migrations.spec.ts).
      exclude: [
        'src/main.ts',
        'src/cli.ts',
        'src/tracing.ts',
        'src/**/*.d.ts',
        'src/**/*.table.ts',
        // The seed's data, not code.
        'src/**/*.json',
      ],
      // A little under what the tests cover now: falling below fails
      // `npm run check`. Raise them as it rises. Branches start at half: many
      // are the compiler's decorator metadata.
      thresholds: { statements: 95, branches: 50, functions: 95, lines: 95 },
    },
  },
});
