import type { Meta, StoryObj } from '@storybook/react-vite';

import { Button } from './button.tsx';
import { KeyValueRow } from './key-value-row.tsx';
import { SettingsGroup } from './settings-group.tsx';
import { Switch } from './switch.tsx';
import { TextField } from './text-field.tsx';

const meta = {
  title: 'Board/Controls/SettingsGroup',
  component: SettingsGroup,
  args: {
    title: 'FlightAware',
    footer: 'Polls stop at a cap and pick up again when it resets. Testing the key costs nothing.',
    children: (
      <>
        <TextField
          id="aeroapi-key"
          label="AeroAPI key"
          type="password"
          defaultValue="xxxxxxxxxxxxxxxx"
          action={<Button>Test Key</Button>}
        />
        <KeyValueRow label="Key" tone="ok">
          Works · $1.42 used
        </KeyValueRow>
        <TextField id="monthly-cap" label="Monthly cap" prefix="$" mono defaultValue="5.00" />
      </>
    ),
  },
  decorators: [
    (Story) => (
      <div className="max-w-[640px]">
        <Story />
      </div>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component:
          'A Settings section: a title, a panel of rows, a footer sentence (the grouped form on macOS).\n\nRows are TextField, Switch, KeyValueRow or a Segmented in a KeyValueRow. The footer says what follows from the setting.',
      },
    },
  },
} satisfies Meta<typeof SettingsGroup>;
export default meta;
type Story = StoryObj<typeof meta>;

export const FlightAware: Story = {};

export const Pushes: Story = {
  args: {
    title: 'Pushes',
    footer: 'Live Activities and alerts go to every paired iPhone.',
    children: (
      <>
        <Switch label="Push to iPhones" defaultChecked />
        <Switch label="Poll while no phone is paired" />
      </>
    ),
  },
};
