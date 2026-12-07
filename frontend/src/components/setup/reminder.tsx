import type { ReactNode } from 'react';

import { Icon, type IconName } from '@/components/board/icon.tsx';

/**
 * One line above the Overview: an icon, what's missing and why it matters,
 * the button that fixes it. Neutral, with a blue button: a step undone (the
 * last phone unpaired), a Preview Server's "Try it on your iPhone".
 * Replaces the setup panel once a server was set up.
 */
export function Reminder({
  icon = 'phones',
  title,
  children,
  actions,
}: {
  icon?: IconName;
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="flex flex-wrap items-center gap-x-3.5 gap-y-3 rounded-panel border border-line bg-panel px-4 py-3.5 text-text"
    >
      <span
        aria-hidden="true"
        className="grid size-[34px] flex-none place-items-center rounded-[10px] bg-field text-sky"
      >
        <Icon name={icon} />
      </span>
      <div className="min-w-0 flex-[1_1_320px]">
        <h2 className="m-0 text-[14px]/5 font-semibold">{title}</h2>
        <p className="m-0 text-dim">{children}</p>
      </div>
      {actions === undefined ? null : <div className="ml-auto flex gap-sm">{actions}</div>}
    </section>
  );
}
