import type { Meta, StoryObj } from '@storybook/react-vite';

import { CapGauge } from './cap-gauge.tsx';
import { Stack } from './story-helpers.tsx';

const meta = {
  title: 'Board/Figures/CapGauge',
  component: CapGauge,
  args: { label: 'Today', used: 0.21, cap: 0.25, text: '$0.21 / $0.25' },
  parameters: {
    docs: {
      description: {
        component:
          "A cap's use as a linear gauge, tinted by its share: green under 80%, amber from 80%, red once reached, grey with no cap.\n\n`capTone(used, cap)` (tone.ts) gives the same tone for anything else that shows a cap.",
      },
    },
  },
} satisfies Meta<typeof CapGauge>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Shares: Story = {
  render: () => (
    <Stack className="max-w-[480px] gap-[18px]">
      <CapGauge label="This hour" used={0.02} cap={0.1} text="$0.02 / $0.10" />
      <CapGauge label="Today" used={0.21} cap={0.25} text="$0.21 / $0.25" />
      <CapGauge label="This month" used={5} cap={5} text="$5.00 / $5" />
      <CapGauge label="Per minute" used={0} cap={0} text="0 calls" />
    </Stack>
  ),
};
