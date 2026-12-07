import type { Meta, StoryObj } from '@storybook/react-vite';

import { Panel } from './panel.tsx';
import { TimeFigure } from './time-figure.tsx';

const meta = {
  title: 'Board/Figures/TimeFigure',
  component: TimeFigure,
  args: { label: 'Estimated', value: '11:42 AM', tone: 'late' },
  parameters: {
    docs: {
      description: {
        component:
          'A small figure inside a panel: a dim label over a mono value, in a tone’s ink or plain `text`.\n\nA flight’s times and its polling, three to a row (`grid-cols-3`). A StatValue is a card of its own; this sits in one. "—" for a time not known yet.',
      },
    },
  },
} satisfies Meta<typeof TimeFigure>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const ThreeTimes: Story = {
  render: () => (
    <Panel eyebrow="Arrives" detail="San Francisco · Terminal 3">
      <div className="grid grid-cols-3 gap-2.5">
        <TimeFigure label="Scheduled" value="11:35 AM" tone="neutral" />
        <TimeFigure label="Estimated" value="11:42 AM" tone="late" />
        <TimeFigure label="At gate" value="—" />
      </div>
    </Panel>
  ),
};

export const Polling: Story = {
  render: () => (
    <Panel eyebrow="Polling this flight">
      <div className="grid grid-cols-3 gap-2.5">
        <TimeFigure label="Next poll" value="04:12" tone="late" />
        <TimeFigure label="Polls" value="23" />
        <TimeFigure label="Cost so far" value="$0.12" />
      </div>
    </Panel>
  ),
};
