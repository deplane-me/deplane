import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import { useLayoutEffect, useRef } from 'react';

import { cn } from '@/lib/utils.ts';

/**
 * A group that scrolls keeps its checked pill in view, after each render: its
 * own scroll, never the page's. The group's ref.
 */
function useCheckedInView() {
  const group = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = group.current;
    const checked = row?.querySelector<HTMLElement>('[data-checked]');
    if (!row || !checked || row.scrollWidth <= row.clientWidth) {
      return;
    }
    // The group is `relative`: offsetLeft is from its own left edge.
    const start = checked.offsetLeft;
    const end = start + checked.offsetWidth;
    if (start < row.scrollLeft) {
      row.scrollLeft = start;
    } else if (end > row.scrollLeft + row.clientWidth) {
      row.scrollLeft = end - row.clientWidth;
    }
  });
  return group;
}

/**
 * A choice of a few, as a radio group (Base UI's: arrow keys move the
 * choice): Theme (System, Light, Dark), a chart's range, Activity's filter.
 * Uncontrolled from `value` (or the first option); pass `value` and
 * `onChange` to control it. `onGlass` in the toolbar. On a phone the pills
 * close up, and a group still wider than its space scrolls sideways (its
 * own row, never the page), the checked pill kept in view.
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
  const group = useCheckedInView();
  return (
    <RadioGroup
      ref={group}
      aria-label={label}
      value={controlled ? value : undefined}
      defaultValue={controlled ? undefined : (value ?? options[0])}
      onValueChange={(next) => {
        if (typeof next === 'string') {
          onChange?.(next);
        }
      }}
      className={cn(
        'relative inline-flex max-w-full overflow-x-auto rounded-control border p-[3px] [scrollbar-width:none]',
        onGlass ? 'border-transparent bg-field' : 'border-line bg-well',
      )}
    >
      {options.map((option) => (
        // Radio.Root is an inline <span>: inline-flex gives it its height and
        // centres the label, so the pill fills the group evenly.
        <Radio.Root
          key={option}
          value={option}
          className="inline-flex h-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] px-2.5 font-sans whitespace-nowrap sm:px-3.5 text-note font-medium text-dim data-checked:bg-raised data-checked:text-text data-checked:shadow-[0_1px_2px_rgb(0_0_0/0.2)]"
        >
          {option}
        </Radio.Root>
      ))}
    </RadioGroup>
  );
}
