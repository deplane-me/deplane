import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';

import { ConfirmDialog } from '@/components/board/confirm-dialog.tsx';

/** What the dialog asks about: the id it acts on, and its words. */
export interface Question {
  id: string;
  title: string;
  sentence: ReactNode;
  confirm: string;
}

/**
 * Something done to one row after a confirm dialog (Revoke an invite,
 * Remove a member): `ask` opens it, `dialog` is it, to render beside the
 * list. The `phones` topic's queries are read again after.
 */
export function useConfirmed(act: (id: string) => Promise<boolean>) {
  const client = useQueryClient();
  const [asking, setAsking] = useState<Question | null>(null);
  const run = useMutation({
    mutationFn: act,
    onSuccess: async () => {
      setAsking(null);
      await client.invalidateQueries({ queryKey: ['phones'] });
    },
  });
  const dialog = (
    <ConfirmDialog
      open={asking !== null}
      onOpenChange={(open) => {
        if (!open) {
          setAsking(null);
          run.reset();
        }
      }}
      title={asking?.title ?? ''}
      confirm={asking?.confirm ?? 'OK'}
      busy={run.isPending}
      onConfirm={() => {
        if (asking !== null) {
          run.mutate(asking.id);
        }
      }}
    >
      {asking?.sentence}
      {run.error === null ? null : (
        <span role="alert" className="mt-sm block text-red">
          {run.error.message}
        </span>
      )}
    </ConfirmDialog>
  );
  return { ask: setAsking, dialog };
}
