import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';

import { SidebarStatus } from './sidebar-status.tsx';
import { Sidebar } from './sidebar.tsx';
import { GlobeBackdrop } from './story-helpers.tsx';

const meta = {
  title: 'Board/Navigation/SidebarStatus',
  component: SidebarStatus,
  args: {
    tone: 'ok',
    title: 'All normal',
    help: 'The server, FlightAware and your iPhone are all working.\n\ndeplane.home · 42-abc1234',
  },
  decorators: [
    (Story) => (
      <GlobeBackdrop>
        <Sidebar className="w-[264px]">
          <Story />
        </Sidebar>
      </GlobeBackdrop>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component:
          "The sidebar's top, the Mac's SidebarStatusCard: the app's icon, its name and the Overview's verdict in a word, and the verdict's dot with its halo. A link to the Overview, which says it at length; the tooltip has the verdict's sentence, the host and the version.\n\nThe verdict's line is grey while all's well (or there's nothing to say yet) and takes the tone's colour otherwise, when the box is outlined in it too.",
      },
    },
  },
} satisfies Meta<typeof SidebarStatus>;
export default meta;
type Story = StoryObj<typeof meta>;

export const AllNormal: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('link', { name: 'Deplane Server, All normal' })).toBeVisible();
  },
};

export const Warning: Story = {
  args: {
    tone: 'late',
    title: 'iPhone not seen for 3 days',
    help: 'The server is fine; your iPhone hasn’t reached it since Nov 28, 2026.',
  },
};

export const Broken: Story = {
  args: {
    tone: 'broken',
    title: 'Server unreachable',
    help: 'This page can’t reach the server. It keeps trying.',
  },
};

export const Checking: Story = {
  args: { tone: 'neutral', title: 'Checking…', help: 'Reading the server’s status.' },
};
