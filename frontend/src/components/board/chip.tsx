import type { ReactNode } from 'react';

/**
 * A fact in a small raised box, in mono: a gate, a belt, how late ("Gate
 * C71", "Belt 4", "+7 min"). A row of them under a flight's times. Not a
 * button: it does nothing.
 */
export function Chip({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center rounded-row bg-raised px-[9px] py-[5px] font-mono text-note whitespace-nowrap text-text">
      {children}
    </span>
  );
}
