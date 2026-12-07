import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';

import { SidebarStatus } from '@/components/board/sidebar-status.tsx';
import { Sidebar } from '@/components/board/sidebar.tsx';
import { GlobeBackdrop } from '@/components/board/story-helpers.tsx';

import { PreviewCard } from './preview-card.tsx';

const meta = {
  title: 'Setup/PreviewCard',
  component: PreviewCard,
  args: {
    tone: 'late',
    title: 'Preview flights',
    children: (
      <>
        Made up, so you can look around. <a href="#key">Add a FlightAware key</a> for real ones.
      </>
    ),
  },
  decorators: [
    (Story) => (
      <GlobeBackdrop>
        <Sidebar className="w-[264px]">
          <SidebarStatus tone="ok" title="All normal" />
          <Story />
        </Sidebar>
      </GlobeBackdrop>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component:
          'The sidebar’s top while the server shows made-up flights: the one place preview is said, and the only amber on the page. It sits under the status box. Red once real flights stopped for want of a key. Everything else (the flights, the badges, the toolbar’s pill, the footer) stays as it is for real flights.',
      },
    },
  },
} satisfies Meta<typeof PreviewCard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const PreviewFlights: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('region', { name: 'Preview flights' })).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Add a FlightAware key' })).toBeVisible();
  },
};

export const PreviewServer: Story = {
  args: {
    title: 'Preview Server',
    children: 'Made-up flights for anyone to try. Real flights are switched off here.',
  },
};

export const KeyRemoved: Story = {
  args: {
    tone: 'broken',
    title: 'No FlightAware key',
    children: (
      <>
        Your real flights stopped updating. <a href="#key">Add a key</a>.
      </>
    ),
  },
};
