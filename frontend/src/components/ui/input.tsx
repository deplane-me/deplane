import { Input as InputPrimitive } from '@base-ui/react/input';
import type * as React from 'react';

import { cn } from '@/lib/utils.ts';

// shadcn's input (Base UI): a field on a panel, sunk to the board (`well`).
function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        'box-border h-8 w-full min-w-0 rounded-row border border-line bg-well px-2.5 font-sans text-body text-text placeholder:text-faint disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-red',
        className,
      )}
      {...props}
    />
  );
}

export { Input };
