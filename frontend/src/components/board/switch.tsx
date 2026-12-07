import { type ReactNode, useId } from 'react';

import { Switch as SwitchPrimitive } from '@/components/ui/switch.tsx';

/**
 * An on/off setting on a settings row, green when on, like the system's
 * switch. For something that takes effect at once. The label says what's on
 * ("Push to iPhones"), not "Enable push".
 */
export function Switch({
  label,
  defaultChecked,
  checked,
  onCheckedChange,
  disabled,
}: {
  label: ReactNode;
  defaultChecked?: boolean;
  /** With `onCheckedChange`, controlled. */
  checked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    // The whole row is the label: a click on the words flips it, as on the Mac.
    <label className="flex cursor-pointer items-center gap-md px-lg py-md">
      <span id={id} className="flex-1">
        {label}
      </span>
      <SwitchPrimitive
        aria-labelledby={id}
        defaultChecked={defaultChecked}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(next) => onCheckedChange?.(next)}
      />
    </label>
  );
}
