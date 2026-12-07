import { fileURLToPath } from 'node:url';

import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

// The backend serves the built app (dist/) from the same origin, so the app
// calls /graphql with relative URLs. In development Vite serves it instead,
// and passes /graphql, /api and /health to the backend (`npm run dev` at the
// root runs both).
const backend = 'http://localhost:3375';

export default defineConfig({
  // The router plugin goes before react(): it writes src/routeTree.gen.ts
  // from src/routes/, and splits each route into its own chunk.
  plugins: [tanstackRouter({ target: 'react', autoCodeSplitting: true }), react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('src', import.meta.url)) },
  },
  server: {
    proxy: { '/graphql': backend, '/api': backend, '/health': backend },
  },
  // Bundled up front: found only when a story reaches it (src/live/connection.ts),
  // Vite optimised it mid-run and reloaded the browser under the storybook
  // tests, so whichever story was loading timed out ("did not become ready").
  optimizeDeps: { include: ['eventsource-parser'] },
  test: {
    // Two projects, one run (`npm test`, with coverage over both):
    projects: [
      // unit: the specs, in jsdom.
      {
        extends: true,
        test: {
          name: 'unit',
          globals: true,
          environment: 'jsdom',
          // codegen.spec.ts: src/gql/ is what `npm run codegen` makes.
          include: ['src/**/*.spec.{ts,tsx}', 'codegen.spec.ts'],
          setupFiles: ['src/test/setup.ts'],
          restoreMocks: true,
          // GitHub's ubuntu-latest runners take 5-6 s for the heavier page
          // specs (whole pages rendered in jsdom, with coverage on), over
          // vitest's 5 s default; self-hosted runners took under 5.
          testTimeout: 20_000,
        },
      },
      // storybook: each story (src/**/*.stories.tsx) rendered in headless
      // Chromium, failing on an accessibility violation (.storybook/preview.tsx).
      // CI installs the browser (ci.yml); locally `npx playwright install chromium`.
      {
        extends: true,
        plugins: [
          storybookTest({ configDir: fileURLToPath(new URL('.storybook', import.meta.url)) }),
        ],
        test: {
          name: 'storybook',
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: 'chromium' }],
          },
        },
      },
    ],
    coverage: {
      include: ['src/**'],
      // Generated code, the bootstrap, the stories, and shadcn/ui's copied-in
      // components.
      exclude: [
        'src/**/*.gen.ts',
        'src/gql/**',
        'src/main.tsx',
        'src/test/**',
        'src/**/*.stories.tsx',
        'src/components/ui/**',
      ],
      // A little under what the tests cover now: falling below fails
      // `npm run check`. Raise them as it rises.
      thresholds: { statements: 85, branches: 75, functions: 85, lines: 85 },
    },
  },
});
