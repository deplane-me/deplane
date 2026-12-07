import type { Meta, StoryObj } from '@storybook/react-vite';

import { DayStrip } from './day-strip.tsx';

const cents = [
  3, 5, 4, 6, 2, 8, 7, 5, 4, 9, 11, 6, 5, 4, 7, 8, 6, 5, 10, 25, 9, 6, 5, 7, 4, 6, 8, 7, 5, 4,
];
const november = cents.map((value, index) => ({
  value: value / 100,
  label: `Nov ${String(index + 1)}: $${(value / 100).toFixed(2)}`,
  today: index === cents.length - 1,
  none: index === 4,
}));

const meta = {
  title: 'Board/Figures/DayStrip',
  component: DayStrip,
  args: {
    height: 160,
    cap: 0.25,
    capLabel: 'DAY CAP $0.25',
    label: 'Spend per day in November',
    axis: ['NOV 1', 'NOV 15', 'TODAY $0.04'],
    days: november,
  },
  parameters: {
    docs: {
      description: {
        component:
          'Thirty days as bars: greys for spend, today in ink, a day at or over its cap in amber, a day with no data a full raised bar. An optional dashed cap line.\n\nColour means status, so the bars are greys. Pass `axis` labels the chart really reaches (first day, middle, today).',
      },
    },
  },
} satisfies Meta<typeof DayStrip>;
export default meta;
type Story = StoryObj<typeof meta>;

export const WithCap: Story = {};

export const NoCap: Story = {
  args: { cap: undefined, capLabel: undefined, height: 120 },
};
