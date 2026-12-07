import type { Meta, StoryObj } from '@storybook/react-vite';

import { AppIcon } from './app-icon.tsx';
import { Button } from './button.tsx';
import { LivePill } from './live-pill.tsx';
import { GlobeBackdrop } from './story-helpers.tsx';
import { Toolbar } from './toolbar.tsx';

const meta = {
  title: 'Board/Navigation/Toolbar',
  component: Toolbar,
  args: {
    title: 'UA 60',
    children: (
      <>
        <Button variant="glass">Poll Now · $0.005</Button>
        <Button variant="destructive">Stop Tracking</Button>
        <LivePill>Live</LivePill>
      </>
    ),
  },
  decorators: [
    (Story) => (
      <GlobeBackdrop>
        <Story />
      </GlobeBackdrop>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component:
          "The glass bar over a page: its title on the left, then the page's controls (glass buttons, a search, the LivePill).\n\nOn a phone the app's shell puts the app's icon and name beside the title (the sidebar has them on a desktop). No Refresh button: the server pushes changes.",
      },
    },
  },
} satisfies Meta<typeof Toolbar>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Flight: Story = {};

/** On a phone (no sidebar): the app's icon and name over the page's title, as the app's shell lays it out. */
export const PhoneBrand: Story = {
  args: {
    title: (
      <div className="flex items-center gap-2.5">
        <AppIcon size={32} className="-my-0.5" />
        <div className="flex flex-col">
          <span className="text-[12px] leading-[15px] font-semibold text-dim">Deplane Server</span>
          <span className="text-headline">Overview</span>
        </div>
      </div>
    ),
    children: <LivePill>Live</LivePill>,
  },
  decorators: [
    (Story) => (
      <div className="w-[358px]">
        <Story />
      </div>
    ),
  ],
};

export const Reconnecting: Story = {
  args: { title: 'Overview', children: <LivePill tone="late">Reconnecting…</LivePill> },
};
