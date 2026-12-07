import { defineConfig } from 'vitest/config';

// The relay over HTTP on this machine, sending to the local APNs stub
// (@deplane/apns/stub): never Apple.
export default defineConfig({
  test: {
    globals: true,
    include: ['src/**/*.spec.ts'],
    coverage: {
      include: ['src/**'],
      // Bootstrap: reads the environment and listens; config.ts and server.ts are what it runs.
      exclude: ['src/main.ts'],
      // A little under what the tests cover now: falling below fails the check.
      thresholds: { statements: 95, branches: 85, functions: 95, lines: 95 },
    },
  },
});
