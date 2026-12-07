import type { ReactNode } from 'react';

import { KeyLink } from './key-link.tsx';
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
 * on a phone (no sidebar) above the page. Its link goes to Settings ›
 * FlightAware's key field. Null when there's nothing to say: the sidebar
 * shows its usual status.
 */
export function SetupCard({ className }: { className?: string }) {
  const view = useSetupView();
  if (view?.card === undefined) {
    return null;
  }
  const { card } = view;
  return (
    <PreviewCard tone={card.tone} title={card.title} className={className}>
      {card.text}
      {card.link === undefined ? null : (
        <>
          <KeyLink>{card.link.words}</KeyLink>
          {card.link.after}
        </>
      )}
    </PreviewCard>
  );
}
