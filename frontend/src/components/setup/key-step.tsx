import { buttonVariants } from '@/components/ui/button.tsx';

import { KeyLink } from './key-link.tsx';
import { SetupStep } from './setup-steps.tsx';
import { useKeyLine } from './use-save-key.ts';

/**
 * Step 1, done: the saved key in one line, and Change, which goes to
 * Settings › FlightAware (the key field is there, never here). The panel
 * shows only once there's a key: with none, the Overview has the key card.
 */
export function KeyStep() {
  const line = useKeyLine();
  return (
    <SetupStep
      number={1}
      state="done"
      title="FlightAware key saved"
      why={line}
      action={<KeyLink className={buttonVariants({ size: 'small' })}>Change</KeyLink>}
    />
  );
}
