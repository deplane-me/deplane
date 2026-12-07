import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';

import { NavItem } from './nav-item.tsx';
import { Sidebar } from './sidebar.tsx';
import { GlobeBackdrop } from './story-helpers.tsx';
import { ToneDot } from './tone-dot.tsx';

const meta = {
  title: 'Board/Navigation/NavItem',
  component: NavItem,
  args: { icon: 'flights', label: 'Flights', badge: '4' },
  decorators: [
    (Story) => (
      <GlobeBackdrop>
        <Sidebar className="w-[260px]">
          <Story />
        </Sidebar>
      </GlobeBackdrop>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component:
          'A sidebar row: icon, label, an optional mono badge (a count). `current` fills it with accent and sets `aria-current="page"`.\n\nPass `lead` instead of `icon` for a flight\'s ToneDot, `code` for its number in mono and `detail` for its route. Other anchor props pass through, so the app wraps it in its router\'s link (`createLink`).',
      },
    },
  },
} satisfies Meta<typeof NavItem>;
export default meta;
type Story = StoryObj<typeof meta>;

export const WithBadge: Story = {};

export const Current: Story = {
  args: { icon: 'overview', label: 'Overview', badge: undefined, current: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('link', { name: 'Overview' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  },
};

export const Flight: Story = {
  args: {
    icon: undefined,
    badge: undefined,
    lead: <ToneDot tone="air" className="mx-[5px]" />,
    label: 'UA 60',
    code: true,
    detail: 'EWR → SFO',
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('link', { name: 'UA 60 EWR → SFO' })).toBeVisible();
  },
};

export const CurrentFlight: Story = {
  args: { ...Flight.args, current: true },
};
