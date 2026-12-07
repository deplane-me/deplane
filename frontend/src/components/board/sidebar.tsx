import type { CSSProperties, ReactNode } from 'react';

import { cn } from '@/lib/utils.ts';

/**
 * The app's glass sidebar: its rows (a SidebarStatus box on top, NavItems,
 * `Sidebar.Section`s of them), a footer. Glass is for navigation only; solid
 * with reduced transparency. 264px wide.
 */
export function Sidebar({
  footer,
  children,
  label = 'Pages',
  className,
  style,
}: {
  footer?: ReactNode;
  children: ReactNode;
  label?: string;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <nav
      aria-label={label}
      style={style}
      className={cn(
        'glass box-border flex w-[264px] flex-col gap-0.5 rounded-glass px-2.5 pt-3.5 pb-2.5 text-text shadow-glass',
        className,
      )}
    >
      {children}
      {footer === undefined ? null : (
        <div className="mt-auto border-t border-glass-line pt-sm">{footer}</div>
      )}
    </nav>
  );
}

/** A titled group of NavItems in the sidebar ("Tracked flights", "Server"). */
function SidebarSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <div className="px-2.5 pt-lg pb-1.5 text-small font-semibold text-dim">{title}</div>
      {children}
    </>
  );
}
Sidebar.Section = SidebarSection;
