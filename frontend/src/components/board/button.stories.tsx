import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn } from 'storybook/test';

import { Button } from './button.tsx';
import { Row, Stack } from './story-helpers.tsx';

const meta = {
  title: 'Board/Controls/Button',
  component: Button,
  args: { children: 'Test Key', onClick: fn<() => void>() },
  argTypes: {
    variant: {
      control: 'inline-radio',
      options: ['bordered', 'prominent', 'destructive', 'glass', 'link'],
    },
  },
  parameters: {
    docs: {
      description: {
        component:
          'The app\'s buttons, in Title Case like macOS ("Pair a Phone…", "Test Key").\n\n`bordered` (default) on a panel · `prominent` the page\'s one primary action, in accent · `destructive` in red · `glass` in the toolbar · `link` for a path or "All flights →". `small` in a row. With `href` it\'s a link.',
      },
    },
  },
} satisfies Meta<typeof Button>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Bordered: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Test Key' }));
    await expect(args.onClick).toHaveBeenCalledOnce();
  },
};

export const Prominent: Story = { args: { variant: 'prominent', children: 'Pair a Phone…' } };

export const Variants: Story = {
  render: () => (
    <Stack>
      <Row>
        <Button variant="prominent">Pair a Phone…</Button>
        <Button>Test Key</Button>
        <Button variant="destructive">Stop Tracking</Button>
        <Button variant="link">All flights →</Button>
        <Button disabled>Poll Now</Button>
      </Row>
      <Row>
        <Button small>New Key…</Button>
        <Button small variant="destructive">
          Unpair
        </Button>
        <Button href="#flights" variant="link">
          A link: All flights →
        </Button>
      </Row>
    </Stack>
  ),
};
