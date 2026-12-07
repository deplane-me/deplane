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
          "A choice of a few, as a radio group: Theme (System, Light, Dark), a chart's range, Activity's filter. On a phone the pills close up, and a group still too wide scrolls sideways on its own.\n\nUncontrolled by default; pass `value` and `onChange` to control it. `onGlass` in the toolbar. Base UI's radio group underneath: arrow keys move the choice.",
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

export const ManyOnAPhone: Story = {
  args: {
    label: 'Show',
    options: ['All', 'Polls', 'Pushes', 'Phones', 'Settings', 'Clean-ups'],
    value: 'Clean-ups',
  },
  parameters: {
    docs: {
      description: {
        story:
          "Activity's filter in a phone's width: wider than its space, the group scrolls sideways on its own, the checked pill kept in view.",
      },
    },
  },
  render: (args) => (
    <div style={{ width: 280 }}>
      <Segmented {...args} />
    </div>
  ),
  play: async ({ canvas }) => {
    const group = canvas.getByRole('radiogroup', { name: 'Show' });
    await expect(group.scrollWidth).toBeGreaterThan(group.clientWidth);
    await expect(group.scrollLeft).toBeGreaterThan(0);
    await expect(canvas.getByRole('radio', { name: 'Clean-ups' })).toBeChecked();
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
