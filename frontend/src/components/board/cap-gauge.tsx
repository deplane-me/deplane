import { cn } from '@/lib/utils.ts';

import { capShare } from './rules.ts';
import { capTone, type Tone, toneFill, toneInk } from './tone.ts';

/**
 * A cap's use as a linear gauge, tinted by its share: green under 80%, amber
 * from 80%, red once reached, grey with no cap (`capTone`).
 */
export function CapGauge({
  label,
  used,
  cap,
  text,
  tone,
}: {
  label: string;
  used: number;
  cap?: number;
  text?: string;
  tone?: Tone;
}) {
  const shown = tone ?? capTone(used, cap);
  const { share, percent } = capShare(used, cap);
  const words = text === undefined || text === '' ? percent : `${text} · ${percent}`;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex justify-between gap-sm text-note">
        <span>{label}</span>
        <span className={cn('font-mono tabular-nums', toneInk[shown])}>{words}</span>
      </div>
      <div
        // Not <meter>: browsers draw that their own way; the fill is the tone.
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={cap ?? 0}
        aria-valuenow={used}
        aria-valuetext={words}
        className="h-1.5 overflow-hidden rounded-[3px] bg-raised"
      >
        <div
          style={{ width: `${String(share * 100)}%` }}
          className={cn('h-full rounded-[3px]', toneFill[shown])}
        />
      </div>
    </div>
  );
}
