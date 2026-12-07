import type { Meta, StoryObj } from '@storybook/react-vite';

import { VerdictHeader } from './verdict-header.tsx';

const meta = {
  title: 'Board/Figures/VerdictHeader',
  component: VerdictHeader,
  args: {
    tone: 'ok',
    title: 'All normal',
    detail: '4 flights tracked · last poll 2 min ago · flight data answering',
  },
  parameters: {
    docs: {
      description: {
        component:
          'The Overview\'s verdict: the tone dot with its halo, the title ("All normal"), a sentence of why.\n\nOne per app, at the top of the Overview, over the globe. The title is the state in two or three words; the detail says what it\'s based on.',
      },
    },
  },
} satisfies Meta<typeof VerdictHeader>;
export default meta;
type Story = StoryObj<typeof meta>;

export const AllNormal: Story = {};

export const NearTheCap: Story = {
  args: {
    tone: 'late',
    title: 'Near the day cap',
    detail: '$0.21 of $0.25 today · polls slowed to every 30 min',
  },
};

export const Broken: Story = {
  args: {
    tone: 'broken',
    title: 'Polls stopped',
    detail: 'FlightAware refused the key at 9:42 AM · check it in Settings',
  },
};
