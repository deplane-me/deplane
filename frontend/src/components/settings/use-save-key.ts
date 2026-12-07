import { useMutation, useQueryClient } from '@tanstack/react-query';

import { flightAwareSettings, setFlightAwareKey } from '@/api/settings.ts';
import { setupStatus } from '@/api/setup.ts';

/**
 * Settings saving a typed key, or removing the saved one (null), then
 * reading the settings and the setup again: with no key, the guide shows in
 * Settings and the Overview leads with the setup steps (or, with real
 * flights saved, the sidebar's reminder), at once.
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
