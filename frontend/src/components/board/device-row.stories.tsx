import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactNode } from 'react';

import { Button } from './button.tsx';
import { DeviceRow } from './device-row.tsx';
import { Panel } from './panel.tsx';
import { ToneDot } from './tone-dot.tsx';
import type { Tone } from './tone.ts';

/** A last contact as Phones shows it: a dot in its tone and dim words (readable in light too). */
function Seen({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5 text-note text-dim">
      <ToneDot tone={tone} />
      {children}
    </span>
  );
}

const meta = {
  title: 'Board/Layout/DeviceRow',
  component: DeviceRow,
  args: {
    icon: 'phones',
    name: 'Dale’s iPhone',
    detail: 'Paired Nov 3',
    status: <Seen tone="ok">Seen 1 min ago</Seen>,
    action: (
      <Button small variant="destructive">
        Unpair
      </Button>
    ),
  },
  decorators: [
    (Story) => (
      <Panel eyebrow="Paired phones" rows>
        <Story />
      </Panel>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component:
          'A paired phone or an API key on Phones, in `Panel rows`: the phone’s tile (no `icon` for a key), the name, a dim detail (`mono` for a key’s id), its status (a ToneDot and dim words: green seen today, grey after, amber past 3 days) and the row’s one action. Wraps at phone width.',
      },
    },
  },
} satisfies Meta<typeof DeviceRow>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Phone: Story = {};

export const QuietPhone: Story = {
  args: {
    name: 'iPad',
    detail: 'Paired Nov 18',
    status: <Seen tone="late">Seen 4 days ago</Seen>,
  },
};

export const ApiKey: Story = {
  args: {
    icon: undefined,
    name: 'cli on build-box',
    detail: 'key 3f2a9c41',
    mono: true,
    status: <span className="text-note text-dim">Used Nov 29</span>,
    action: (
      <Button small variant="destructive">
        Revoke
      </Button>
    ),
  },
};
