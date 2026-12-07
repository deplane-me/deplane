import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';

import { GlobeBackdrop } from './story-helpers.tsx';
import { TabBar } from './tab-bar.tsx';

const meta = {
  title: 'Board/Navigation/TabBar',
  component: TabBar,
  args: {
    children: (
      <>
        <TabBar.Item icon="overview" label="Overview" current />
        <TabBar.Item icon="flights" label="Flights" />
        <TabBar.Item icon="spend" label="Spend" />
        <TabBar.Item icon="phones" label="Phones" />
        <TabBar.Item icon="settings" label="Settings" />
      </>
    ),
  },
  decorators: [
    (Story) => (
      <GlobeBackdrop>
        <div className="w-[366px]">
          <Story />
        </div>
      </GlobeBackdrop>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component:
          'The phone\'s glass tab bar: the Sidebar\'s place under ~840px, at the bottom of the screen. Up to five `TabBar.Item`s, icon over label: Overview, Flights, Spend, Phones, Settings.\n\nGlass, as all navigation. `current` marks the page with the field fill and `aria-current="page"`.',
      },
    },
  },
} satisfies Meta<typeof TabBar>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Phone: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('navigation', { name: 'Pages' })).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Overview' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(canvas.getAllByRole('link')).toHaveLength(5);
  },
};
