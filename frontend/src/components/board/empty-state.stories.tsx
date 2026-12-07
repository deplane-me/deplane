import type { Meta, StoryObj } from '@storybook/react-vite';

import { Button } from './button.tsx';
import { EmptyState } from './empty-state.tsx';
import { Panel } from './panel.tsx';

const meta = {
  title: 'Board/Layout/EmptyState',
  component: EmptyState,
  args: {
    icon: 'flights',
    children: 'No flights tracked. Save one in Deplane on your iPhone and it’s polled from here.',
    action: <Button variant="prominent">Pair a Phone…</Button>,
  },
  decorators: [
    (Story) => (
      <Panel eyebrow="Tracked flights">
        <Story />
      </Panel>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component:
          'Nothing to show, on a panel: a quiet icon, a sentence that says what\'s empty and what to do, and the one action.\n\nNever leave a panel blank or show "—" where a sentence would say why.',
      },
    },
  },
} satisfies Meta<typeof EmptyState>;
export default meta;
type Story = StoryObj<typeof meta>;

export const NoFlights: Story = {};

export const NoAction: Story = {
  args: {
    icon: 'activity',
    action: undefined,
    children: 'Nothing has happened yet. Polls and pushes show here as they happen.',
  },
};
