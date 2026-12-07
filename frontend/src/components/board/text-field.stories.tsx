import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';

import { Button } from './button.tsx';
import { Panel } from './panel.tsx';
import { TextField } from './text-field.tsx';

const meta = {
  title: 'Board/Controls/TextField',
  component: TextField,
  args: {
    id: 'cap-day',
    label: 'Daily cap',
    prefix: '$',
    mono: true,
    defaultValue: '0.25',
    inputMode: 'decimal',
  },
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
          'A labelled field on a settings row: the label left, the input right, an optional `prefix` ("$") and `action` (a button).\n\n`mono` for keys, ids and money. Always give it an `id`.',
      },
    },
  },
} satisfies Meta<typeof TextField>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Money: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByLabelText('Daily cap')).toHaveValue('0.25');
  },
};

export const KeyWithAction: Story = {
  args: {
    id: 'key',
    label: 'AeroAPI key',
    type: 'password',
    prefix: undefined,
    mono: false,
    inputMode: undefined,
    defaultValue: 'xxxxxxxxxxxxxxxxxxxx',
    action: <Button>Test Key</Button>,
  },
};

/** What's wrong with it, under it: the input marked invalid and described by the sentence. */
export const Invalid: Story = {
  args: {
    id: 'hourly',
    label: 'Hourly cap',
    defaultValue: '3.00',
    error: 'The hourly cap can’t be more than the daily cap.',
  },
  play: async ({ canvas }) => {
    const input = canvas.getByLabelText('Hourly cap');
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(input).toHaveAccessibleDescription(
      'The hourly cap can’t be more than the daily cap.',
    );
  },
};

export const Placeholder: Story = {
  args: {
    id: 'name',
    label: 'Server name',
    prefix: undefined,
    mono: false,
    defaultValue: undefined,
    placeholder: 'deplane.home',
  },
};
