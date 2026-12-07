import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';

import { cn } from '@/lib/utils.ts';

/**
 * A choice of two to four, as a radio group (Base UI's: arrow keys move the
 * choice): Theme (System, Light, Dark), a chart's range. Uncontrolled from
 * `value` (or the first option); pass `value` and `onChange` to control it.
 * `onGlass` in the toolbar.
 */
export function Segmented({
  options,
  value,
  onChange,
  label,
  onGlass = false,
}: {
  options: string[];
  value?: string;
  onChange?: (value: string) => void;
  label: string;
  onGlass?: boolean;
}) {
  const controlled = value !== undefined && onChange !== undefined;
  return (
    <RadioGroup
      aria-label={label}
      value={controlled ? value : undefined}
      defaultValue={controlled ? undefined : (value ?? options[0])}
      onValueChange={(next) => {
        if (typeof next === 'string') {
          onChange?.(next);
        }
      }}
      className={cn(
        'inline-flex rounded-control border p-[3px]',
        onGlass ? 'border-transparent bg-field' : 'border-line bg-well',
      )}
    >
      {options.map((option) => (
        // Radio.Root is an inline <span>: inline-flex gives it its height and
        // centres the label, so the pill fills the group evenly.
        <Radio.Root
          key={option}
          value={option}
          className="inline-flex h-7 cursor-pointer items-center justify-center rounded-[7px] px-3.5 font-sans text-note font-medium text-dim data-checked:bg-raised data-checked:text-text data-checked:shadow-[0_1px_2px_rgb(0_0_0/0.2)]"
        >
          {option}
        </Radio.Root>
      ))}
    </RadioGroup>
  );
}
