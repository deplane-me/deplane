import type { Meta, StoryObj } from '@storybook/react-vite';

import { StatusTag } from './status-tag.tsx';
import { Row, Stack } from './story-helpers.tsx';

const meta = {
  title: 'Board/Status/StatusTag',
  component: StatusTag,
  args: { tone: 'air', children: 'In the air' },
  parameters: {
    docs: {
      description: {
        component:
          'A status as a dot and a word in its tone ("IN THE AIR", "DELAYED 35 MIN").\n\n`pill` for a row\'s or header\'s one status; `dot={false}` where a column of them lines up. Keep the words short: a state, not a sentence.',
      },
    },
  },
} satisfies Meta<typeof StatusTag>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const States: Story = {
  render: () => (
    <Stack>
      <Row>
        <StatusTag tone="air">In the air</StatusTag>
        <StatusTag tone="ok">On time</StatusTag>
        <StatusTag tone="late">Delayed 35 min</StatusTag>
        <StatusTag tone="broken">Cancelled</StatusTag>
        <StatusTag tone="neutral">Landed</StatusTag>
      </Row>
      <Row>
        <StatusTag tone="ok" pill>
          Connected
        </StatusTag>
        <StatusTag tone="late" pill>
          Near cap
        </StatusTag>
        <StatusTag tone="neutral" dot={false}>
          Stopped
        </StatusTag>
      </Row>
    </Stack>
  ),
};
