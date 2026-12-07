import type { Meta, StoryObj } from '@storybook/react-vite';

import { GUIDE } from '@/test/guide.ts';

import { GuideCards } from './guide-cards.tsx';

const meta = {
  title: 'Setup/GuideCards',
  component: GuideCards,
  args: { steps: GUIDE.steps.map((step) => ({ ...step, image: null })) },
  parameters: {
    docs: {
      description: {
        component:
          'How to get a FlightAware key, as numbered cards: the steps of the website’s guide.json (https://deplane.me/flightaware/guide.json, read by guide.ts), folded under the key field until asked for (KeyGuide). Each step’s screenshot is the website’s, by its absolute URL: until it has loaded, or when it doesn’t, a dashed box saying what goes there, never a broken image. Numbers in grey, links in blue: nothing here is amber. These stories use a copy of guide.json (src/test/flightaware-guide.json).',
      },
    },
  },
} satisfies Meta<typeof GuideCards>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Four across, in the Overview’s setup panel: dashed boxes while the screenshots aren’t there. */
export const Placeholders: Story = {};

/** Two across, in Settings. */
export const TwoAcross: Story = {
  args: { columns: 2 },
  decorators: [
    (Story) => (
      <div className="max-w-[760px]">
        <Story />
      </div>
    ),
  ],
};

/** Once the screenshots load (the app icon standing in for them). */
export const Filled: Story = {
  args: {
    steps: GUIDE.steps.map((step) => ({ ...step, image: '/app-icon-128.png' })),
  },
};
