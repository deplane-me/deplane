import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';

import { PairingLink } from './pairing.tsx';

const meta = {
  title: 'Phones/Pairing Link',
  component: PairingLink,
  args: {
    link: 'deplane://pair?code=K7QM-3XPD-9T4B&url=https%3A%2F%2Fdeplane.example.com',
    note: 'Expires in 9:41. It works once.',
    phone: false,
  },
  parameters: {
    docs: {
      description: {
        component:
          'A pairing link as Phones shows it: Open in Deplane (the `deplane://pair?…` link), its QR code, and Copy Link. The one-time code is only inside the link: pairing is a scan or a tap, never typing. On a computer the QR code leads and the buttons are small, under it. On a phone (the web UI open on the phone itself) Open in Deplane comes first, prominent, with “On this iPhone? Tap to connect.”',
      },
    },
  },
} satisfies Meta<typeof PairingLink>;
export default meta;
type Story = StoryObj<typeof meta>;

export const OnAComputer: Story = {
  play: async ({ canvas }) => {
    const open = canvas.getByRole('link', { name: 'Open in Deplane' });
    await expect(open.getAttribute('href')).toMatch(/^deplane:\/\/pair\?/u);
    const qr = canvas.getByTitle('Pairing QR code');
    // The QR code first, the button after it.
    await expect(qr.compareDocumentPosition(open) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await expect(canvas.queryByText('On this iPhone? Tap to connect.')).toBeNull();
    await expect(canvas.getByRole('button', { name: 'Copy Link' })).toBeVisible();
    await expect(canvas.queryByText('K7QM-3XPD-9T4B')).toBeNull();
  },
};

export const OnAPhone: Story = {
  args: { phone: true },
  play: async ({ canvas }) => {
    const open = canvas.getByRole('link', { name: 'Open in Deplane' });
    await expect(open.getAttribute('href')).toMatch(/^deplane:\/\/pair\?/u);
    await expect(canvas.getByText('On this iPhone? Tap to connect.')).toBeVisible();
    const qr = canvas.getByTitle('Pairing QR code');
    // The button first, the QR code after it.
    await expect(open.compareDocumentPosition(qr) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await expect(canvas.getByRole('button', { name: 'Copy Link' })).toBeVisible();
  },
};
