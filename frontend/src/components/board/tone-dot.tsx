import { cn } from '@/lib/utils.ts';

import { type Tone, toneFill, toneHalo } from './tone.ts';

/**
 * A status as a dot in its tone. `halo` only for the page's verdict; `label`
 * when the dot stands alone (beside a word it's decoration).
 */
export function ToneDot({
  tone = 'neutral',
  halo = false,
  label,
  className,
}: {
  tone?: Tone;
  halo?: boolean;
  label?: string;
  className?: string;
}) {
  return (
    <span
      role={label === undefined ? undefined : 'img'}
      aria-label={label}
      aria-hidden={label === undefined ? true : undefined}
      className={cn(
        'inline-block flex-none rounded-pill',
        toneFill[tone],
        halo ? cn('size-3', toneHalo[tone]) : 'size-2',
        className,
      )}
    />
  );
}
