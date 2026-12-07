import type { ReactNode } from 'react';

import { cn } from '@/lib/utils.ts';

import { Eyebrow } from './eyebrow.tsx';
import { type Tone, toneFill } from './tone.ts';

/**
 * A figure: its label with a tone dot, the value in mono (`words` for one in
 * words), a note under it. A missing value shows "—".
 */
export function StatValue({
  label,
  tone,
  value,
  words = false,
  note,
}: {
  label: string;
  tone?: Tone;
  value?: ReactNode;
  words?: boolean;
  note?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-sm rounded-panel border border-line bg-panel p-lg">
      <div className="flex items-center justify-between gap-sm">
        <Eyebrow>{label}</Eyebrow>
        {tone === undefined ? null : (
          <span aria-hidden="true" className={cn('size-2 rounded-pill', toneFill[tone])} />
        )}
      </div>
      <div
        className={cn(
          'text-text tabular-nums',
          words ? 'text-value-words' : 'font-mono text-value',
        )}
      >
        {value === undefined || value === null || value === '' ? '—' : value}
      </div>
      {note === undefined ? null : <div className="text-note text-dim">{note}</div>}
    </div>
  );
}
