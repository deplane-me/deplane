import { AlertDialog } from '@base-ui/react/alert-dialog';
import type { ReactNode } from 'react';

import { Button } from './button.tsx';

/**
 * Asks before something that can't be undone ("Unpair Dale’s iPhone?"): a
 * title, a sentence that says what follows, Cancel and the action, in red.
 * Base UI's alert dialog: focus stays in it, Escape cancels. Controlled:
 * open it from the row's button, close it on `onOpenChange(false)`.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  children,
  confirm,
  onConfirm,
  busy = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
  /** The action's button, in Title Case: "Unpair", "Revoke Key". */
  confirm: string;
  onConfirm: () => void;
  busy?: boolean;
}) {
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="fixed inset-0 z-40 bg-black/50" />
        <AlertDialog.Popup className="fixed top-1/2 left-1/2 z-50 flex w-[min(400px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col gap-md rounded-panel border border-line bg-panel p-lg text-text shadow-[0_16px_40px_rgb(0_0_0/0.45)]">
          <AlertDialog.Title className="m-0 text-body font-semibold">{title}</AlertDialog.Title>
          <AlertDialog.Description className="m-0 text-note text-dim">
            {children}
          </AlertDialog.Description>
          <div className="flex justify-end gap-sm pt-sm">
            <AlertDialog.Close render={<Button />}>Cancel</AlertDialog.Close>
            <Button variant="destructive" disabled={busy} onClick={onConfirm}>
              {confirm}
            </Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
