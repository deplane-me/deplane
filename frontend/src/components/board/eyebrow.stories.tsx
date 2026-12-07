import type { Meta, StoryObj } from '@storybook/react-vite';

import { Eyebrow } from './eyebrow.tsx';
import { Row } from './story-helpers.tsx';

const meta = {
  title: 'Board/Layout/Eyebrow',
  component: Eyebrow,
  args: { children: 'Next poll' },
  parameters: {
    docs: {
      description: {
        component:
          "A panel's or a figure's label: small mono caps, tracked 1.5, in dim.\n\nUse it to name a panel (\"TRACKED FLIGHTS\"), a figure (\"NEXT POLL\") or a column. Never a sentence, never a heading of the page: the page's title is the toolbar's.\n\n**You supply:** the words, in any case (it's uppercased).",
      },
    },
  },
} satisfies Meta<typeof Eyebrow>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Labels: Story = {
  render: () => (
    <Row className="gap-xl">
      <Eyebrow>Next poll</Eyebrow>
      <Eyebrow>Tracked flights</Eyebrow>
      <Eyebrow>Spend · November</Eyebrow>
    </Row>
  ),
};
