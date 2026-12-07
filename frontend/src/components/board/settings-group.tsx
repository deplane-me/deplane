import type { ReactNode } from 'react';

import { panelRows } from './rules.ts';

/**
 * A Settings section: a title, a panel of rows (TextField, Switch,
 * KeyValueRow), a footer sentence that says what follows from the setting.
 */
export function SettingsGroup({
  title,
  footer,
  children,
  id,
}: {
  title?: string;
  footer?: ReactNode;
  children: ReactNode;
  /** For a link to the group (`/settings#id`). */
  id?: string;
}) {
  return (
    <section id={id} aria-label={title} className="flex scroll-mt-24 flex-col gap-sm">
      {title === undefined ? null : (
        <h2 className="mx-md my-0 text-body font-semibold text-dim">{title}</h2>
      )}
      <div className="overflow-hidden rounded-panel border border-line bg-panel text-text">
        <div className={panelRows}>{children}</div>
      </div>
      {footer === undefined ? null : <p className="mx-md my-0 text-note text-dim">{footer}</p>}
    </section>
  );
}
