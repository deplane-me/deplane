import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn } from 'storybook/test';

import { Segmented } from './segmented.tsx';
import { GlobeBackdrop, Stack } from './story-helpers.tsx';

const meta = {
  title: 'Board/Controls/Segmented',
  component: Segmented,
  args: { label: 'Theme', options: ['System', 'Light', 'Dark'], value: 'Dark' },
  parameters: {
    docs: {
      description: {
        component:
          "A choice of two to four, as a radio group: Theme (System, Light, Dark), a chart's range.\n\nUncontrolled by default; pass `value` and `onChange` to control it. `onGlass` in the toolbar. Base UI's radio group underneath: arrow keys move the choice.",
      },
    },
  },
} satisfies Meta<typeof Segmented>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Theme: Story = {
  args: { onChange: fn<(value: string) => void>() },
  play: async ({ args, canvas, userEvent }) => {
    const group = canvas.getByRole('radiogroup', { name: 'Theme' });
    await expect(group).toBeVisible();
    await userEvent.click(canvas.getByRole('radio', { name: 'Light' }));
    await expect(args.onChange).toHaveBeenCalledWith('Light');
  },
};

export const Uncontrolled: Story = {
  args: { label: 'Range', options: ['Today', '30 days', 'Year'], value: '30 days' },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('radio', { name: 'Year' }));
    await expect(canvas.getByRole('radio', { name: 'Year' })).toBeChecked();
    await expect(canvas.getByRole('radio', { name: '30 days' })).not.toBeChecked();
  },
};

export const OnGlass: Story = {
  args: { onGlass: true },
  render: (args) => (
    <GlobeBackdrop>
      <Stack>
        <Segmented {...args} />
      </Stack>
    </GlobeBackdrop>
  ),
};
