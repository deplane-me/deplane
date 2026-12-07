import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent } from 'storybook/test';

import { GUIDE } from '@/test/guide.ts';

import { FoldedGuide, GuideFallback } from './key-guide.tsx';

// KeyGuide reads the website's guide.json and shows one of these: the
// stories give FoldedGuide a copy of it (src/test/flightaware-guide.json),
// with no screenshots, so nothing here reaches the website.
const guide = { ...GUIDE, steps: GUIDE.steps.map((step) => ({ ...step, image: null })) };

const meta = {
  title: 'Setup/KeyGuide',
  component: FoldedGuide,
  args: { guide },
  decorators: [
    (Story) => (
      <div className="max-w-[1100px]">
        <Story />
      </div>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component:
          'How to get a FlightAware key, under Settings › FlightAware’s key field while there’s no key (the one place it shows: the Overview’s card goes there), from the website’s guide.json: its title and summary on one line, and Show the Guide opens its steps (GuideCards), notes and a link to the whole page, two across in Settings (four on a wider page). While it’s read, or when it can’t be (offline), GuideFallback: one line and the website’s page.',
      },
    },
  },
} satisfies Meta<typeof FoldedGuide>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Folded: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('button', { name: 'Show the guide' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await expect(canvas.queryByRole('heading', { name: /Create a FlightAware account/u })).toBe(
      null,
    );
  },
};

export const Open: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Show the guide' }));
    await expect(canvas.getByRole('button', { name: 'Hide the guide' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await expect(
      canvas.getByRole('heading', { name: /Create a FlightAware account/u }),
    ).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Open the full guide ↗' })).toBeVisible();
  },
};

/** Two across, as Settings has it. */
export const InSettings: Story = {
  args: { columns: 2, level: 3 },
  decorators: [
    (Story) => (
      <div className="max-w-[760px]">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Show the guide' }));
  },
};

/** Offline, or a guide this page can’t read: one line, and the website’s page. */
export const Fallback: Story = {
  render: () => <GuideFallback />,
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('link', { name: 'Open the full guide ↗' })).toHaveAttribute(
      'href',
      'https://deplane.me/flightaware/',
    );
  },
};
