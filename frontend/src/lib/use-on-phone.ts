import { useSyncExternalStore } from 'react';

import { NARROW, onPhone } from '@/model/pairing-link.ts';

const narrowQuery = () =>
  typeof globalThis.matchMedia === 'function' ? globalThis.matchMedia(NARROW) : undefined;

function subscribe(changed: () => void): () => void {
  const query = narrowQuery();
  query?.addEventListener('change', changed);
  return () => {
    query?.removeEventListener('change', changed);
  };
}

const now = () =>
  onPhone({
    userAgent: globalThis.navigator.userAgent,
    narrow: narrowQuery()?.matches ?? false,
  });

/** Whether the page is on a phone now (model/pairing-link.ts), following the screen's width. */
export function useOnPhone(): boolean {
  return useSyncExternalStore(subscribe, now, () => false);
}
