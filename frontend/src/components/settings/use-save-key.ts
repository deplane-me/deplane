import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocation } from '@tanstack/react-router';
import { useEffect } from 'react';

import { flightAwareSettings, setFlightAwareKey } from '@/api/settings.ts';
import { setupStatus } from '@/api/setup.ts';
import { FLIGHTAWARE_GROUP, KEY_FIELD } from '@/components/setup/fields.ts';

/**
 * Settings saving a typed key, or removing the saved one (null), then
 * reading the settings and the setup again: with no key, the guide shows in
 * Settings and the Overview leads with the key's card (and, with real
 * flights saved, the sidebar's card turns red), at once.
 */
export function useSaveKey(onSaved: () => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: setFlightAwareKey,
    onSuccess: async () => {
      onSaved();
      await Promise.all([
        client.invalidateQueries({ queryKey: flightAwareSettings().queryKey }),
        client.invalidateQueries({ queryKey: setupStatus().queryKey }),
      ]);
    },
  });
}

/**
 * Settings › FlightAware's side of setup/key-link.tsx's KeyLink: its group's
 * id and its key field's, and the field focused once it's there (`loaded`)
 * when the page was opened at `#flightaware`.
 */
export function useKeyLinkTarget(loaded: boolean): { group: string; field: string } {
  const linked = useLocation({ select: (location) => location.hash === FLIGHTAWARE_GROUP });
  useEffect(() => {
    if (linked && loaded) {
      document.querySelector<HTMLElement>(`#${KEY_FIELD}`)?.focus();
    }
  }, [linked, loaded]);
  return { group: FLIGHTAWARE_GROUP, field: KEY_FIELD };
}
