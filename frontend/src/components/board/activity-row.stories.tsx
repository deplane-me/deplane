import type { Meta, StoryObj } from '@storybook/react-vite';

import { ActivityRow } from './activity-row.tsx';
import { Panel } from './panel.tsx';

const meta = {
  title: 'Board/Flights/ActivityRow',
  component: ActivityRow,
  args: {
    time: '9:43 AM',
    tone: 'late',
    news: true,
    cost: '$0.005',
    children: 'Arrival estimate moved 11:35 → 11:42 AM',
  },
  decorators: [
    (Story) => (
      <Panel eyebrow="What happened" rows>
        <Story />
      </Panel>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component:
          'A line of what happened: time, a dot in its tone, the sentence, what it cost.\n\n`news` colours the sentence in its tone for the line that matters (a delay, a cancellation). Times are 12-hour.',
      },
    },
  },
} satisfies Meta<typeof ActivityRow>;
export default meta;
type Story = StoryObj<typeof meta>;

export const News: Story = {};

export const Timeline: Story = {
  render: () => (
    <>
      <ActivityRow time="9:58 AM" tone="air" cost="$0.005">
        Position · over Nebraska, ETA 11:42 AM
      </ActivityRow>
      <ActivityRow time="9:43 AM" tone="late" news cost="$0.005">
        Arrival estimate moved 11:35 → 11:42 AM
      </ActivityRow>
      <ActivityRow time="7:31 AM" tone="ok" cost="$0.005">
        Took off from Newark, runway 22R
      </ActivityRow>
    </>
  ),
};
