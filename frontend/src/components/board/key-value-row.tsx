import type { ReactNode } from 'react';

import { cn } from '@/lib/utils.ts';

import { StatusTag } from './status-tag.tsx';
import type { Tone } from './tone.ts';

/**
 * A label and its value on a panel: words, `mono` for ids, versions and money,
 * or a `tone` to show it as a StatusTag. In `Panel rows` or a SettingsGroup.
 */
export function KeyValueRow({
  label,
  children,
  mono = false,
  tone,
}: {
  label: ReactNode;
  children: ReactNode;
  mono?: boolean;
  tone?: Tone;
}) {
  return (
    <div className="flex min-h-5 items-center gap-md px-lg py-md">
      <span className="flex-1">{label}</span>
      {tone === undefined ? (
        <span className={cn('text-right text-dim', mono && 'font-mono text-time tabular-nums')}>
          {children}
        </span>
      ) : (
        <StatusTag tone={tone}>{children}</StatusTag>
      )}
    </div>
  );
}
