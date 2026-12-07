import type { Decorator, Preview } from '@storybook/react-vite';

import '../src/index.css';

// The theme is the toolbar's (Dark, the app's default, or Light), set as the
// app sets it: `data-theme` on <html>, which the tokens read.
const withTheme: Decorator = (Story, context) => {
  document.documentElement.dataset.theme = context.globals.theme === 'light' ? 'light' : 'dark';
  return <Story />;
};

const preview: Preview = {
  tags: ['autodocs'],
  decorators: [withTheme],
  globalTypes: {
    theme: {
      description: "The Board's theme",
      toolbar: {
        title: 'Theme',
        icon: 'mirror',
        items: [
          { value: 'dark', title: 'Dark' },
          { value: 'light', title: 'Light' },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: {
    theme: 'dark',
    backgrounds: { value: 'board' },
  },
  parameters: {
    // The board under every story: `bg`, which follows the theme.
    backgrounds: {
      options: { board: { name: 'Board', value: 'var(--color-bg)' } },
    },
    controls: { expanded: true },
    // An accessibility violation fails the story's test (npm test).
    a11y: { test: 'error' },
  },
};

export default preview;
