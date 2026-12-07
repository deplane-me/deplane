import type { Meta, StoryObj } from '@storybook/react-vite';

import { Chip } from './chip.tsx';
import { Row } from './story-helpers.tsx';

const meta = {
  title: 'Board/Figures/Chip',
  component: Chip,
  args: { children: 'Gate C71' },
  parameters: {
    docs: {
      description: {
        component:
          'A fact in a small raised box, in mono: a gate, a belt, how late.\n\nA row of them under a flight’s times. It does nothing: an action is a Button.',
      },
    },
  },
} satisfies Meta<typeof Chip>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const AFlightsEnd: Story = {
  render: () => (
    <Row>
      <Chip>Gate F12</Chip>
      <Chip>Gate was F10</Chip>
      <Chip>Belt 4</Chip>
      <Chip>+7 min</Chip>
    </Row>
  ),
};
