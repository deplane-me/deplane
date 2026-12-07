import type { HTMLAttributes, ReactNode } from 'react';

import { Input } from '@/components/ui/input.tsx';
import { Label } from '@/components/ui/label.tsx';
import { cn } from '@/lib/utils.ts';

/** The input, or the input behind its prefix ("$"). */
function Prefixed({ prefix, children }: { prefix?: string; children: ReactNode }) {
  if (prefix === undefined) {
    return children;
  }
  return (
    <span className="relative flex flex-[0_1_120px]">
      <span aria-hidden="true" className="absolute top-2 left-2.5 font-mono text-time text-dim">
        {prefix}
      </span>
      {children}
    </span>
  );
}

interface TextFieldProps {
  id: string;
  label: ReactNode;
  type?: string;
  /** The field's name in its form's FormData. */
  name?: string;
  defaultValue?: string;
  value?: string;
  onValueChange?: (value: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  autoComplete?: string;
  mono?: boolean;
  prefix?: string;
  action?: ReactNode;
  error?: string;
  inputMode?: HTMLAttributes<HTMLInputElement>['inputMode'];
}

/** The input's own attributes: its value's change as a string, and its error as aria. */
function inputProps({
  onValueChange,
  error,
  id,
}: Pick<TextFieldProps, 'onValueChange' | 'error' | 'id'>) {
  return {
    ...(onValueChange === undefined
      ? {}
      : {
          onChange: (event: { currentTarget: HTMLInputElement }) => {
            onValueChange(event.currentTarget.value);
          },
        }),
    'aria-invalid': error === undefined ? undefined : true,
    'aria-describedby': error === undefined ? undefined : `${id}-error`,
  };
}

/**
 * A labelled field on a settings row: the label left, the input right, an
 * optional `prefix` ("$") and `action` (a button). `mono` for keys, ids and
 * money. Always give it an `id`. Uncontrolled from `defaultValue`, or
 * controlled with `value` and `onValueChange`; `error` says what's wrong
 * under it (and marks the input invalid).
 */
export function TextField({
  id,
  label,
  type = 'text',
  mono = false,
  prefix,
  action,
  error,
  onValueChange,
  ...input
}: TextFieldProps) {
  return (
    <div className="flex flex-col gap-1 px-lg py-md">
      <div className="flex items-center gap-md">
        <Label htmlFor={id} className="flex-[1_1_140px]">
          {label}
        </Label>
        <Prefixed prefix={prefix}>
          <Input
            id={id}
            type={type}
            {...input}
            {...inputProps({ onValueChange, error, id })}
            className={cn(
              mono && 'text-right font-mono text-time tabular-nums',
              prefix === undefined ? 'min-w-0 flex-[2_1_200px]' : 'pl-[22px]',
            )}
          />
        </Prefixed>
        {action}
      </div>
      {error === undefined ? null : (
        <p id={`${id}-error`} className="m-0 text-right text-note text-red">
          {error}
        </p>
      )}
    </div>
  );
}
