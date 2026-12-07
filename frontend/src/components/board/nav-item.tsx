import type { ComponentPropsWithRef, ReactNode } from 'react';

import { cn } from '@/lib/utils.ts';

import { Icon, type IconName } from './icon.tsx';

/** A row's small mono text: the route after a flight, or the badge on the right. */
function Aside({
  children,
  current,
  className,
}: {
  children: ReactNode;
  current: boolean;
  className: string;
}) {
  return (
    <span
      className={cn('font-mono text-small', current ? 'text-on-accent' : 'text-dim', className)}
    >
      {children}
    </span>
  );
}

type NavItemProps = {
  label: string;
  icon?: IconName;
  lead?: ReactNode;
  badge?: ReactNode;
  detail?: ReactNode;
  code?: boolean;
  current?: boolean;
  href?: string;
} & Omit<ComponentPropsWithRef<'a'>, 'children'>;

/**
 * A sidebar row: icon, label, an optional mono badge (a count). `current`
 * fills it with accent and sets `aria-current="page"`. `lead` instead of an
 * icon for a flight's ToneDot, with `code` for a mono label and `detail` for
 * its route after it. Any other anchor props (a router's `onClick`) pass
 * through, so a router can wrap it (`createLink`).
 */
export function NavItem({
  label,
  icon,
  lead,
  badge,
  detail,
  code = false,
  current = false,
  href = '#',
  className,
  ...anchor
}: NavItemProps) {
  return (
    <a
      {...anchor}
      href={href}
      aria-current={current ? 'page' : undefined}
      className={cn(
        'group flex h-[34px] items-center gap-2.5 rounded-control px-2.5 font-medium text-text no-underline',
        current ? 'bg-accent font-semibold text-on-accent' : 'hover:bg-field',
        className,
      )}
    >
      {/* Current: the icon takes the row's on-accent ink. */}
      {icon === undefined ? (
        lead
      ) : (
        <Icon name={icon} className={cn('flex-none', !current && 'text-dim')} />
      )}
      <span className={cn(code && 'w-[58px] flex-none font-mono text-[12px] font-bold')}>
        {label}
      </span>
      {/* Spaces between the parts, for the link's name ("UA 60 EWR → SFO"); flex lays them out of sight. */}
      {detail === undefined ? null : ' '}
      {detail === undefined ? null : (
        <Aside current={current} className="min-w-0 truncate">
          {detail}
        </Aside>
      )}
      {badge === undefined ? null : ' '}
      {badge === undefined ? null : (
        <Aside current={current} className="ml-auto tabular-nums">
          {badge}
        </Aside>
      )}
    </a>
  );
}
