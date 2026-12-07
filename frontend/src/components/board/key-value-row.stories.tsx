import type { Meta, StoryObj } from '@storybook/react-vite';

import { KeyValueRow } from './key-value-row.tsx';
import { Panel } from './panel.tsx';

const meta = {
  title: 'Board/Layout/KeyValueRow',
  component: KeyValueRow,
  args: { label: 'Running as', mono: true, children: 'Kubernetes · deplane-7c9d4b' },
  decorators: [
    (Story) => (
      <Panel rows>
        <Story />
      </Panel>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component:
          'A label and its value on a panel: words, `mono` for ids, versions and money, or a `tone` to show it as a StatusTag.\n\nUse inside `Panel rows` or `SettingsGroup`. The label is what a person calls it ("Database"), not a field name.',
      },
    },
  },
} satisfies Meta<typeof KeyValueRow>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Mono: Story = {};

export const Tone: Story = {
  args: { label: 'AeroAPI key', mono: false, tone: 'ok', children: 'Works' },
};

export const Words: Story = {
  args: { label: 'Updates', mono: false, children: 'From your deploy, not the app' },
};
