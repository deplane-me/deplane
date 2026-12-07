import type { ComponentPropsWithRef, ReactNode } from 'react';

import { cn } from '@/lib/utils.ts';

import { Icon, type IconName } from './icon.tsx';

/**
 * The phone's glass tab bar, at the bottom of the screen in place of the
 * Sidebar (under ~840px): up to five TabBar.Items, icon over label. Glass,
 * as all navigation; solid with reduced transparency.
 */
export function TabBar({
  children,
  label = 'Pages',
  className,
}: {
  children: ReactNode;
  label?: string;
  className?: string;
}) {
  return (
    <nav
      aria-label={label}
      className={cn(
        'glass-bar grid auto-cols-fr grid-flow-col rounded-[24px] p-1.5 text-text shadow-glass',
        className,
      )}
    >
      {children}
    </nav>
  );
}

/**
 * A tab: icon over a short label. `current` marks it (`aria-current="page"`)
 * with the field fill; other anchor props pass through, for a router's link.
 */
function TabBarItem({
  icon,
  label,
  current = false,
  href = '#',
  className,
  ...anchor
}: {
  icon: IconName;
  label: string;
  current?: boolean;
  href?: string;
} & Omit<ComponentPropsWithRef<'a'>, 'children'>) {
  return (
    <a
      {...anchor}
      href={href}
      aria-current={current ? 'page' : undefined}
      className={cn(
        'flex min-h-[52px] flex-col items-center justify-center gap-[3px] rounded-[18px] text-[10.5px] font-medium no-underline',
        current ? 'bg-field text-text' : 'text-dim hover:text-text',
        className,
      )}
    >
      <Icon name={icon} size={20} />
      {label}
    </a>
  );
}
TabBar.Item = TabBarItem;
