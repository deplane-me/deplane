import type { Meta, StoryObj } from '@storybook/react-vite';

import { CapGauge } from './cap-gauge.tsx';
import { KeyValueRow } from './key-value-row.tsx';
import { Panel } from './panel.tsx';

const meta = {
  title: 'Board/Layout/Panel',
  component: Panel,
  args: {
    eyebrow: 'Spend',
    detail: 'November',
    children: <p className="m-0 text-headline">$1.42 of the $5 monthly cap</p>,
  },
  parameters: {
    docs: {
      description: {
        component:
          "Content on the board: solid, a hairline, 14px corners, with an eyebrow head and an optional detail.\n\nEverything that isn't navigation sits on a panel. Never glass, never a shadow. `rows` for a list whose children are separated by hairlines (FlightRow, ActivityRow, KeyValueRow), else the body is padded and stacked.",
      },
    },
  },
} satisfies Meta<typeof Panel>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const BodyAndRows: Story = {
  render: () => (
    <div className="grid grid-cols-2 gap-md">
      <Panel eyebrow="Spend" detail="November">
        <p className="m-0 text-headline">$1.42 of the $5 monthly cap</p>
        <CapGauge label="This month" used={1.42} cap={5} text="$1.42 / $5" />
      </Panel>
      <Panel eyebrow="Server" rows>
        <KeyValueRow label="Database" mono>
          Postgres 17
        </KeyValueRow>
        <KeyValueRow label="Version" mono>
          0.1.0 · 28-ed9ccfe
        </KeyValueRow>
        <KeyValueRow label="Relay" tone="ok">
          Connected
        </KeyValueRow>
      </Panel>
    </div>
  ),
};
