import { useState } from 'react';

import type { KeyTest } from '@/api/settings.ts';
import { Button } from '@/components/board/button.tsx';
import { ConfirmDialog } from '@/components/board/confirm-dialog.tsx';
import { ToneDot } from '@/components/board/tone-dot.tsx';
import { keyTestText, removeKeyText } from '@/model/settings.ts';

import { useSaveKey } from './use-save-key.ts';

// Parts of Settings' FlightAware key (flightaware.tsx): what Test Key said,
// and Remove Key. Removing the key is how to get back to the setup.

/** What the key test said, with what it cost: nothing. */
export function KeyTestLine({
  result,
  error,
}: {
  result: KeyTest | undefined;
  error: Error | null;
}) {
  if (result === undefined && error === null) {
    return null;
  }
  const tone = result === undefined ? 'late' : result.outcome === 'ACCEPTED' ? 'ok' : 'broken';
  return (
    <output className="flex flex-wrap items-center gap-sm px-lg py-2.5 text-note">
      <ToneDot tone={tone} />
      <span className="flex-1">{result === undefined ? error?.message : keyTestText(result)}</span>
      {result === undefined ? null : (
        <span className="font-mono text-time text-dim">$0.000 · free call</span>
      )}
    </output>
  );
}

/**
 * Remove Key, for a key saved in Settings, after saying what follows: the
 * server's AEROAPI_KEY when it has one, else made-up Preview flights.
 */
export function RemoveKey({
  environmentKeySet,
  onRemoved,
}: {
  environmentKeySet: boolean;
  onRemoved: (said: string) => void;
}) {
  const [asking, setAsking] = useState(false);
  const remove = useSaveKey(() => {
    setAsking(false);
    onRemoved(
      environmentKeySet ? 'Removed the key: back to the server’s own.' : 'Removed the key.',
    );
  });
  return (
    <>
      <Button
        type="button"
        onClick={() => {
          setAsking(true);
        }}
      >
        Remove Key
      </Button>
      <ConfirmDialog
        open={asking}
        onOpenChange={(open) => {
          setAsking(open);
          if (!open) {
            remove.reset();
          }
        }}
        title="Remove the FlightAware key?"
        confirm="Remove Key"
        busy={remove.isPending}
        onConfirm={() => {
          remove.mutate(null);
        }}
      >
        {removeKeyText(environmentKeySet)}
        {remove.error === null ? null : (
          <span role="alert" className="mt-sm block text-red">
            {remove.error.message}
          </span>
        )}
      </ConfirmDialog>
    </>
  );
}
