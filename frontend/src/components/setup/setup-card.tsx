import { Link, useLocation } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { focusSoon, KEY_FIELD } from './fields.ts';
import { PreviewCard } from './preview-card.tsx';
import { useSetupView } from './use-setup.ts';

/**
 * The sidebar's top: `children` (the usual status box), and under it the
 * preview card while there's one to show.
 */
export function SidebarPreview({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <SetupCard className="mt-2.5" />
    </>
  );
}

/**
 * The preview card (model/setup.ts says when and what), in the sidebar, or
 * on a phone (no sidebar) above the page. Its link goes to the key field:
 * the Overview's setup steps while they show, else Settings'. Null when
 * there's nothing to say: the sidebar shows its usual status.
 */
export function SetupCard({ className }: { className?: string }) {
  const onSettings = useLocation({ select: (location) => location.pathname === '/settings' });
  const view = useSetupView();
  if (view?.card === undefined) {
    return null;
  }
  const { card } = view;
  const toSteps = view.lead === 'steps' && !onSettings;
  const field = toSteps ? KEY_FIELD.overview : KEY_FIELD.settings;
  return (
    <PreviewCard tone={card.tone} title={card.title} className={className}>
      {card.text}
      {card.link === undefined ? null : (
        <>
          <Link
            to={toSteps ? '/' : '/settings'}
            hash={toSteps ? 'setup-key' : undefined}
            onClick={() => {
              focusSoon(field);
            }}
          >
            {card.link.words}
          </Link>
          {card.link.after}
        </>
      )}
    </PreviewCard>
  );
}
