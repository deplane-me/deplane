import type { StorybookConfig } from '@storybook/react-vite';

// Storybook for the Board's parts (src/components/board/, frontend/DESIGN.md):
// `npm run storybook` to look at them, and every story is a test in
// `npm test` (vite.config.ts's storybook project: renders in Chromium, and
// fails on an accessibility violation).
const config: StorybookConfig = {
  stories: ['../src/**/*.stories.tsx'],
  addons: ['@storybook/addon-docs', '@storybook/addon-a11y', '@storybook/addon-vitest'],
  framework: '@storybook/react-vite',
  // public/: the app's icon (AppIcon).
  staticDirs: ['../public'],
  core: { disableTelemetry: true },
};

export default config;
