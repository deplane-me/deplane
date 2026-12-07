import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';

import { OPENS_BY_ITSELF } from './guide.ts';
import { GetTheAppPanel, TryItOnIPhone } from './reminders.tsx';

const meta = {
  title: 'Setup/Try It on Your iPhone',
  component: TryItOnIPhone,
  parameters: {
    docs: {
      description: {
        component:
          'A Preview Server’s invitation, over its Overview: the App Store link (a placeholder until Deplane has a listing) and that the app opens on the demo by itself. No pairing link: a Preview Server refuses createPairing, and there’s no deep link that adds a server without one.',
      },
    },
  },
} satisfies Meta<typeof TryItOnIPhone>;
export default meta;
type Story = StoryObj<typeof meta>;

export const OnTheOverview: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText(OPENS_BY_ITSELF)).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Get Deplane on the App Store' })).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Show Pairing Link' })).toBeNull();
    await expect(canvas.queryByRole('link', { name: 'Open in Deplane' })).toBeNull();
  },
};

/** The same on Phones, in place of Make a Pairing Link. */
export const OnPhones: Story = {
  render: () => <GetTheAppPanel />,
  play: async ({ canvas }) => {
    await expect(canvas.getByText(OPENS_BY_ITSELF)).toBeVisible();
  },
};
