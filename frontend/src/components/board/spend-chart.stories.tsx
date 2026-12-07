import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';

import { SpendChart } from './spend-chart.tsx';

const cents = [
  5, 7, 6, 9, 4, 12, 10, 7, 6, 13, 16, 9, 8, 6, 11, 12, 9, 7, 15, 26, 14, 9, 8, 11, 6, 9, 12, 10,
];
const days = cents.map((value, index) => {
  const track = (value * 0.5) / 100;
  const search = (value * 0.3) / 100;
  const other = (value * 0.2) / 100;
  return {
    date: `2026-11-${String(index + 1).padStart(2, '0')}`,
    name: `Nov ${String(index + 1)}`,
    total: value / 100,
    today: index === cents.length - 1,
    spent: { track, search, conditions: other },
  };
});

const meta = {
  title: 'Board/Figures/SpendChart',
  component: SpendChart,
  args: {
    days,
    series: [
      { key: 'track', label: 'Tracking saved flights' },
      { key: 'search', label: 'Searches' },
      { key: 'conditions', label: 'Airport delays' },
    ],
    cap: 0.25,
    capLabel: 'DAY CAP $0.25',
    label: 'Spend per day in November, by what it paid for',
  },
  parameters: {
    docs: {
      description: {
        component:
          "Spend per day as stacked bars (Recharts): one grey per purpose, the biggest three and Other (model/spend.ts's `spendSeries`), a legend above, the day cap as a dashed amber line, a day's figures on hover.\n\nColour means status, so the series are greys. For the Spend page; the Overview's small strip is `DayStrip`.",
      },
    },
  },
} satisfies Meta<typeof SpendChart>;
export default meta;
type Story = StoryObj<typeof meta>;

export const ByPurpose: Story = {
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('img', { name: 'Spend per day in November, by what it paid for' }),
    ).toBeInTheDocument();
    await expect(canvas.getByText('Airport delays')).toBeInTheDocument();
  },
};

export const NoCap: Story = {
  args: { cap: undefined, height: 180 },
};
