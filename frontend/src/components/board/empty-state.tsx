import type { ReactNode } from 'react';

import { Icon, type IconName } from './icon.tsx';

/**
 * Nothing to show, on a panel: a quiet icon, a sentence that says what's empty
 * and what to do, and the one action.
 */
export function EmptyState({
  icon = 'empty',
  children,
  action,
}: {
  icon?: IconName;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-md px-lg py-xxl text-center text-dim">
      <Icon name={icon} size={28} className="text-faint" />
      <p className="m-0 max-w-[36ch]">{children}</p>
      {action}
    </div>
  );
}
