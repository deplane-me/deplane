import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn } from 'storybook/test';

import { Panel } from './panel.tsx';
import { Switch } from './switch.tsx';

const meta = {
  title: 'Board/Controls/Switch',
  component: Switch,
  args: { label: 'Push to iPhones', defaultChecked: true },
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
          'An on/off setting on a settings row, green when on, like the system\'s switch.\n\nFor something that takes effect at once. The label says what\'s on ("Push to iPhones"), not "Enable push". Base UI\'s switch underneath: `onCheckedChange` gets the new state.',
      },
    },
  },
} satisfies Meta<typeof Switch>;
export default meta;
type Story = StoryObj<typeof meta>;

export const On: Story = {};

export const Off: Story = {
  args: {
    label: 'Poll while no phone is paired',
    defaultChecked: false,
    onCheckedChange: fn<(checked: boolean) => void>(),
  },
  play: async ({ args, canvas, userEvent }) => {
    const control = canvas.getByRole('switch', { name: 'Poll while no phone is paired' });
    await expect(control).not.toBeChecked();
    // The words are the label: a click on them flips it.
    await userEvent.click(canvas.getByText('Poll while no phone is paired'));
    await expect(control).toBeChecked();
    await expect(args.onCheckedChange).toHaveBeenCalledWith(true);
  },
};

export const Disabled: Story = { args: { label: 'Push to iPhones', disabled: true } };
