import { useState } from 'react';

import type { KeyTest } from '@/api/settings.ts';
import { Button } from '@/components/board/button.tsx';
import { TextField } from '@/components/board/text-field.tsx';
import { ToneDot } from '@/components/board/tone-dot.tsx';
import { keyTestText } from '@/model/settings.ts';

import { KEY_FIELD } from './fields.ts';
import type { SaveAndTest } from './use-save-key.ts';

/** What the test after saving said: the key works (and what's been spent), or FlightAware's refusal. */
function KeyTested({ result }: { result: KeyTest | undefined }) {
  if (result === undefined) {
    return null;
  }
  return (
    <output className="mt-2.5 flex items-center gap-sm text-note">
      <ToneDot tone={result.ok ? 'ok' : 'broken'} />
      {keyTestText(result)}
    </output>
  );
}

/**
 * The setup's key field: paste, Save and Test. The same key Settings
 * changes (setFlightAwareKey), tested at once on FlightAware's free call.
 */
export function KeyEntry({ save }: { save: SaveAndTest }) {
  const [draft, setDraft] = useState('');
  return (
    <>
      <form
        // The key runs from the label to the button, left-aligned (a settings row's is on the right).
        className="mt-3.5 rounded-[12px] bg-raised [&_input]:flex-[1_1_200px] [&_input]:text-left [&_label]:flex-none [&>div]:px-3 [&>div]:py-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (draft.trim() !== '') {
            save.mutate(draft);
          }
        }}
      >
        <TextField
          id={KEY_FIELD.overview}
          label={<span className="font-semibold whitespace-nowrap">AeroAPI key</span>}
          type="password"
          mono
          autoComplete="off"
          placeholder="Paste your key"
          value={draft}
          onValueChange={(value) => {
            setDraft(value);
            save.reset();
          }}
          error={save.error?.message}
          action={
            <Button variant="prominent" type="submit" disabled={save.isPending}>
              {save.isPending ? 'Saving…' : 'Save and Test'}
            </Button>
          }
        />
      </form>
      <KeyTested result={save.data} />
    </>
  );
}
