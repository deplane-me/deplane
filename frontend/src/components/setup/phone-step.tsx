import { useState } from 'react';

import { Button } from '@/components/board/button.tsx';
import type { SetupStatus } from '@/model/setup.ts';

import { PairInline } from './pair-inline.tsx';
import { SetupStep } from './setup-steps.tsx';

/** Why pair now: what pairing gets you, before or after the key. */
function why(status: SetupStatus): string {
  if (status.phonesPaired > 0) {
    return 'It shows made-up flights until the key is in.';
  }
  return status.keySet
    ? 'Scan the code with the Deplane app.'
    : 'Works now, with the made-up flights. They turn real once the key is in.';
}

/** Step 2: pair the iPhone. Its code shows at once once the key's in; before that, on asking. */
export function PhoneStep({ status }: { status: SetupStatus }) {
  const [asked, setAsked] = useState(false);
  const done = status.phonesPaired > 0;
  const open = !done && (status.keySet || asked);
  return (
    <SetupStep
      number={2}
      state={done ? 'done' : status.keySet ? 'current' : 'next'}
      title={done ? 'iPhone paired' : 'Pair your iPhone'}
      why={why(status)}
      action={
        open || done ? undefined : (
          <Button
            small
            onClick={() => {
              setAsked(true);
            }}
          >
            Show Pairing Link
          </Button>
        )
      }
    >
      {open ? <PairInline /> : undefined}
    </SetupStep>
  );
}
