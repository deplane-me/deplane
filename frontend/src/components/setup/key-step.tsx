import { useState } from 'react';

import { Button } from '@/components/board/button.tsx';
import type { SetupStatus } from '@/model/setup.ts';

import { KeyEntry } from './key-entry.tsx';
import { KeyGuide } from './key-guide.tsx';
import { SetupStep } from './setup-steps.tsx';
import { useKeyLine, useSaveAndTest } from './use-save-key.ts';

/** Step 1: the key field, and how to get a key folded under it; once saved, one line with Change (which opens them again). */
export function KeyStep({ status }: { status: SetupStatus }) {
  const [changing, setChanging] = useState(false);
  const save = useSaveAndTest(() => {
    setChanging(false);
  });
  const line = useKeyLine(save.data);
  const done = status.keySet && !changing;
  return (
    <SetupStep
      id="setup-key"
      number={1}
      state={done ? 'done' : 'current'}
      title={status.keySet ? 'FlightAware key saved' : 'Add your FlightAware key'}
      why={
        status.keySet ? line : 'Flight times, gates and positions come from FlightAware’s AeroAPI.'
      }
      action={
        status.keySet ? (
          <Button
            small
            onClick={() => {
              setChanging(!changing);
            }}
          >
            {changing ? 'Cancel' : 'Change'}
          </Button>
        ) : undefined
      }
    >
      {done ? undefined : (
        <>
          <KeyEntry save={save} />
          <KeyGuide className="mt-3" />
        </>
      )}
    </SetupStep>
  );
}
