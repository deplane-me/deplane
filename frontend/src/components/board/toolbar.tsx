import type { ReactNode } from 'react';

/**
 * The glass bar over a page: its title on the left, then the page's controls
 * (glass buttons, a search, the LivePill). No Refresh: the server pushes.
 */
export function Toolbar({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <header className="glass-bar flex min-h-[34px] flex-wrap items-center gap-2.5 rounded-2xl py-2 pr-2.5 pl-lg text-text">
      <div className="flex-auto text-headline">{title}</div>
      {children}
    </header>
  );
}
