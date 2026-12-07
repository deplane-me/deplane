import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  flightAwareSettings,
  type KeyTest,
  setFlightAwareKey,
  testFlightAwareKey,
} from '@/api/settings.ts';
import { setupStatus } from '@/api/setup.ts';
import { useUsage } from '@/components/overview/queries.ts';
import { keyLine } from '@/model/setup-copy.ts';

/** Saves the key, then tests it (FlightAware's free call), then reads the settings and the setup again. */
export function useSaveAndTest(onSaved?: () => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (key: string) => {
      await setFlightAwareKey(key.trim());
      return testFlightAwareKey(null);
    },
    onSuccess: () => {
      onSaved?.();
    },
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: flightAwareSettings().queryKey }),
        client.invalidateQueries({ queryKey: setupStatus().queryKey }),
      ]);
    },
  });
}

export type SaveAndTest = ReturnType<typeof useSaveAndTest>;

/** The saved key's line: "Key ending omkY · The key works. · $0.00 used this month". */
export function useKeyLine(tested: KeyTest | undefined): string {
  const hint = useQuery(flightAwareSettings()).data?.keyHint;
  const spent = useUsage()?.spentUsd;
  return keyLine({ hint, tested, spentUsd: spent });
}
