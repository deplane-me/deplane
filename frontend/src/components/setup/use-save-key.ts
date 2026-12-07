import { useQuery } from '@tanstack/react-query';

import { flightAwareSettings } from '@/api/settings.ts';
import { useUsage } from '@/components/overview/queries.ts';
import { keyLine } from '@/model/setup-copy.ts';

/** The saved key's line: "Key ending omkY · $0.00 used this month". */
export function useKeyLine(): string {
  const hint = useQuery(flightAwareSettings()).data?.keyHint;
  const spent = useUsage()?.spentUsd;
  return keyLine({ hint, spentUsd: spent });
}
