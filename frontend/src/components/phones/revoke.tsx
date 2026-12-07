import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { pairedDevices, revokePairedDevice } from '@/api/pairing.ts';
import { ConfirmDialog } from '@/components/board/confirm-dialog.tsx';

/** What the dialog asks about: the key, and its words. */
export interface RevokeQuestion {
  keyId: string;
  title: string;
  sentence: string;
  confirm: string;
}

/**
 * Revoking a key after a confirm dialog (Unpair, Revoke): `ask` opens it,
 * `dialog` is it, to render beside the list. The list is read again after.
 */
export function useRevoke() {
  const client = useQueryClient();
  const [asking, setAsking] = useState<RevokeQuestion | null>(null);
  const revoke = useMutation({
    mutationFn: revokePairedDevice,
    onSuccess: async () => {
      setAsking(null);
      await client.invalidateQueries({ queryKey: pairedDevices().queryKey });
    },
  });
  const dialog = (
    <ConfirmDialog
      open={asking !== null}
      onOpenChange={(open) => {
        if (!open) {
          setAsking(null);
          revoke.reset();
        }
      }}
      title={asking?.title ?? ''}
      confirm={asking?.confirm ?? 'Revoke'}
      busy={revoke.isPending}
      onConfirm={() => {
        if (asking !== null) {
          revoke.mutate(asking.keyId);
        }
      }}
    >
      {asking?.sentence}
      {revoke.error === null ? null : (
        <span role="alert" className="mt-sm block text-red">
          {revoke.error.message}
        </span>
      )}
    </ConfirmDialog>
  );
  return { ask: setAsking, dialog };
}
