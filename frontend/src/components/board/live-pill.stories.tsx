import type { Meta, StoryObj } from '@storybook/react-vite';

import { LivePill } from './live-pill.tsx';
import { Row } from './story-helpers.tsx';

const meta = {
  title: 'Board/Status/LivePill',
  component: LivePill,
  args: { children: 'Live' },
  parameters: {
    docs: {
      description: {
        component:
          'Whether the page is getting the server\'s pushed updates: green "Live", amber "Reconnecting…", red "Offline".\n\nIn the toolbar, always. It\'s how a web page shows what the Mac app never had to.',
      },
    },
  },
} satisfies Meta<typeof LivePill>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const States: Story = {
  render: () => (
    <Row>
      <LivePill>Live</LivePill>
      <LivePill tone="late">Reconnecting…</LivePill>
      <LivePill tone="broken">Offline · retrying in 8 s</LivePill>
    </Row>
  ),
};
