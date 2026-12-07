import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';

import { InviteLink } from './invite.tsx';

const meta = {
  title: 'People/Invite Link',
  component: InviteLink,
  args: {
    invite: {
      link: 'deplane://pair?code=K7QM-3XPD-9T4B&invite=1&url=https%3A%2F%2Fdeplane.example.com',
      shareUrl:
        'https://deplane.me/join#code=K7QM-3XPD-9T4B&invite=1&url=https%3A%2F%2Fdeplane.example.com',
    },
    phone: false,
  },
  parameters: {
    docs: {
      description: {
        component:
          'An invite just made, as People shows it: the QR code of the app’s `deplane://pair?…&invite=1` link, for a friend’s iPhone beside you; the deplane.me/join link to send, with Copy Link; and Open in Deplane. On a phone (the web UI open on the friend’s phone) Open in Deplane comes first, prominent. Neither link holds a key; the code works once, for 7 days.',
      },
    },
  },
} satisfies Meta<typeof InviteLink>;
export default meta;
type Story = StoryObj<typeof meta>;

export const OnAComputer: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByTitle('Invite QR code')).toBeVisible();
    await expect(canvas.getByText(/^https:\/\/deplane\.me\/join#/u)).toBeVisible();
    const open = canvas.getByRole('link', { name: 'Open in Deplane' });
    await expect(open.getAttribute('href')).toMatch(/^deplane:\/\/pair\?.*invite=1/u);
    await expect(canvas.getByRole('button', { name: 'Copy Link' })).toBeVisible();
  },
};

export const OnAPhone: Story = {
  args: { phone: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Is it your friend’s iPhone? Tap to join.')).toBeVisible();
  },
};
