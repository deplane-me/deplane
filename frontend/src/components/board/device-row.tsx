import type { ReactNode } from 'react';

import { cn } from '@/lib/utils.ts';

import { Icon, type IconName } from './icon.tsx';

/**
 * A paired phone or an API key, in `Panel rows`: an `icon` in its tile (a
 * phone; none for a key), the name, a dim detail ("Paired Nov 3", a key's
 * id, `mono`), a status (a ToneDot and dim words: "Seen 1 min ago") and the row's one
 * action (Unpair, Revoke). Wraps under itself at phone width.
 */
export function DeviceRow({
  icon,
  name,
  detail,
  mono = false,
  status,
  action,
}: {
  icon?: IconName;
  name: ReactNode;
  detail?: ReactNode;
  mono?: boolean;
  status?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-md gap-y-sm px-lg py-md">
      {icon === undefined ? null : (
        <span className="flex size-[34px] flex-none items-center justify-center rounded-row bg-raised text-dim">
          <Icon name={icon} />
        </span>
      )}
      <span className="flex min-w-0 flex-[1_1_180px] flex-col gap-0.5">
        <span className={cn('truncate', icon === undefined ? 'font-medium' : 'font-semibold')}>
          {name}
        </span>
        {detail === undefined ? null : (
          <span className={cn('truncate text-dim', mono ? 'font-mono text-time' : 'text-note')}>
            {detail}
          </span>
        )}
      </span>
      {status}
      {action}
    </div>
  );
}
