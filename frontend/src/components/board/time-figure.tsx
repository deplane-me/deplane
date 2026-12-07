import { cn } from '@/lib/utils.ts';

import { type Tone, toneInk } from './tone.ts';

/**
 * A small figure inside a panel: a dim label over a mono value, the value in
 * a tone's ink or plain `text`. A flight's times (Scheduled, Estimated, At
 * gate) and its polling (Next poll, Polls, Cost so far), three to a row.
 */
export function TimeFigure({
  label,
  value,
  tone = 'text',
}: {
  label: string;
  value: string;
  tone?: Tone | 'text';
}) {
  return (
    <div className="flex min-w-0 flex-col gap-xs">
      <span className="text-note text-dim">{label}</span>
      <span
        className={cn(
          'truncate font-mono text-value tabular-nums',
          tone === 'text' ? 'text-text' : toneInk[tone],
        )}
      >
        {value}
      </span>
    </div>
  );
}
