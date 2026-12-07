import type { Meta, StoryObj } from '@storybook/react-vite';

import { NavItem } from './nav-item.tsx';
import { SidebarStatus } from './sidebar-status.tsx';
import { Sidebar } from './sidebar.tsx';
import { GlobeBackdrop } from './story-helpers.tsx';
import { ToneDot } from './tone-dot.tsx';

const meta = {
  title: 'Board/Navigation/Sidebar',
  component: Sidebar,
  args: {
    footer: <div className="px-2.5 py-1 font-mono text-small text-dim">0.1.0 · web</div>,
    children: (
      <>
        <SidebarStatus tone="ok" title="All normal" />
        <NavItem icon="overview" label="Overview" current />
        <NavItem icon="flights" label="Flights" badge="4" />
        <NavItem icon="spend" label="Spend" />
        <NavItem icon="activity" label="Activity" />
        <Sidebar.Section title="Tracked flights">
          <NavItem lead={<ToneDot tone="air" />} label="UA 60" />
          <NavItem lead={<ToneDot tone="late" />} label="QF 3" />
        </Sidebar.Section>
        <Sidebar.Section title="Server">
          <NavItem icon="phones" label="Phones" badge="2" />
          <NavItem icon="logs" label="Logs" />
          <NavItem icon="settings" label="Settings" />
        </Sidebar.Section>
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
          "The app's glass sidebar: the SidebarStatus box on top, sections of NavItems (`Sidebar.Section`), a footer.\n\nGlass is for navigation only: this, the Toolbar and the phone's tab bar. Over the Overview's globe it frosts what's behind it. Falls back to a solid fill with reduced transparency. 264px wide; on a phone it becomes a bottom tab bar.",
      },
    },
  },
} satisfies Meta<typeof Sidebar>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
