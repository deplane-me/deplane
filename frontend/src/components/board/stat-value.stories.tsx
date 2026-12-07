import type { Meta, StoryObj } from '@storybook/react-vite';

import { StatValue } from './stat-value.tsx';

const meta = {
  title: 'Board/Figures/StatValue',
  component: StatValue,
  args: {
    label: 'Flight data',
    tone: 'ok',
    value: '$1.42',
    note: 'FlightAware · of $5 this month',
  },
  parameters: {
    docs: {
      description: {
        component:
          'A figure: its label with a tone dot, the value in mono (`words` for one in words), a note under it.\n\nThe Overview\'s status cards. Lay several in a grid, `repeat(auto-fit, minmax(200px, 1fr))`. A missing value shows "—"; prefer a note that says why.',
      },
    },
  },
} satisfies Meta<typeof StatValue>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Overview: Story = {
  render: () => (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-md">
      <StatValue label="Server" tone="ok" value="Running" words note="Up 3 d 4 h" />
      <StatValue
        label="Flight data"
        tone="ok"
        value="$1.42"
        note="FlightAware · of $5 this month"
      />
      <StatValue label="Today" tone="late" value="$0.21" note="84% of the day cap" />
      <StatValue label="Phones" tone="neutral" value="0" note="Pair one from Phones" />
    </div>
  ),
};

export const Missing: Story = {
  args: { label: 'Next poll', tone: undefined, value: undefined, note: 'No flights tracked' },
};
