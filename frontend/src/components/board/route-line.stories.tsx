import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';

import { RouteLine } from './route-line.tsx';
import { Stack } from './story-helpers.tsx';

const meta = {
  title: 'Board/Flights/RouteLine',
  component: RouteLine,
  args: { from: 'EWR', to: 'SFO', progress: 0.64 },
  decorators: [
    (Story) => (
      <div className="max-w-[420px]">
        <Story />
      </div>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component:
          'ORIGIN ── DEST with the part flown in sky and the plane where it is.\n\n`progress` 0–1; leave it out before departure. Screen readers hear "EWR to SFO, 64% flown".',
      },
    },
  },
} satisfies Meta<typeof RouteLine>;
export default meta;
type Story = StoryObj<typeof meta>;

export const InTheAir: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('img')).toHaveAccessibleName('EWR to SFO, 64% flown');
  },
};

export const BeforeDeparture: Story = { args: { from: 'DEN', to: 'ORD', progress: undefined } };

export const Both: Story = {
  render: () => (
    <Stack>
      <RouteLine from="EWR" to="SFO" progress={0.64} />
      <RouteLine from="DEN" to="ORD" />
    </Stack>
  ),
};
