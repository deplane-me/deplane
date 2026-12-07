import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, screen, waitFor } from 'storybook/test';

import { removeKeyText } from '@/model/settings.ts';

import { Button } from './button.tsx';
import { ConfirmDialog } from './confirm-dialog.tsx';

const meta = {
  title: 'Board/Controls/ConfirmDialog',
  component: ConfirmDialog,
  args: {
    open: true,
    onOpenChange: fn<(open: boolean) => void>(),
    title: 'Unpair Dale’s iPhone?',
    children: 'Its key stops working at once. The phone can pair again with a new code.',
    confirm: 'Unpair',
    onConfirm: fn<() => void>(),
  },
  parameters: {
    docs: {
      description: {
        component:
          'Asks before something that can’t be undone: unpairing a phone, revoking a key. A title as a question, a sentence that says what follows, Cancel and the action in red (Base UI’s alert dialog: focus stays in it, Escape cancels). Never for something that can be undone.',
      },
    },
  },
} satisfies Meta<typeof ConfirmDialog>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({ args }) => {
    const dialog = await screen.findByRole('alertdialog', { name: 'Unpair Dale’s iPhone?' });
    await expect(dialog).toBeVisible();
    screen.getByRole('button', { name: 'Unpair' }).click();
    await expect(args.onConfirm).toHaveBeenCalledOnce();
  },
};

/** Settings › FlightAware's Remove Key, on a server with no AEROAPI_KEY to fall back to. */
export const RemoveKey: Story = {
  args: {
    title: 'Remove the FlightAware key?',
    children: removeKeyText(false),
    confirm: 'Remove Key',
  },
  play: async () => {
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove the FlightAware key?' });
    await expect(dialog).toHaveTextContent(/made-up Preview flights/u);
  },
};

function RevokeFromARow(args: Parameters<typeof ConfirmDialog>[0]) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        small
        variant="destructive"
        onClick={() => {
          setOpen(true);
        }}
      >
        Revoke
      </Button>
      <ConfirmDialog
        {...args}
        title="Revoke cli on build-box?"
        confirm="Revoke Key"
        open={open}
        onOpenChange={setOpen}
      >
        Whatever uses it gets a 401 from now on.
      </ConfirmDialog>
    </>
  );
}

/** From a row's button: Cancel closes it, nothing done. */
export const FromAButton: Story = {
  args: { open: false },
  render: (args) => <RevokeFromARow {...args} />,
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Revoke' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(async () => {
      await expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    await expect(args.onConfirm).not.toHaveBeenCalled();
  },
};
