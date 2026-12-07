import type { ReactNode } from 'react';

import { cn } from '@/lib/utils.ts';

import { StatusTag } from './status-tag.tsx';
import type { Tone } from './tone.ts';

/**
 * A label and its value on a panel: words, `mono` for ids, versions and money,
 * or a `tone` to show it as a StatusTag. In `Panel rows` or a SettingsGroup.
 * A long value wraps under itself, between words first and inside one (a
 * host, a path) only when it must, so it never runs off a phone's edge.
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
    <div className="flex min-h-5 items-center justify-between gap-md px-lg py-md">
      {/* On one line up to half the row, so a long value wraps rather than squeezing its label. */}
      <span className="max-w-1/2 shrink-0">{label}</span>
      {tone === undefined ? (
        <span
          className={cn(
            'min-w-0 text-right wrap-anywhere text-dim',
            mono && 'font-mono text-time tabular-nums',
          )}
        >
          {children}
        </span>
      ) : (
        <StatusTag tone={tone}>{children}</StatusTag>
      )}
    </div>
  );
}
