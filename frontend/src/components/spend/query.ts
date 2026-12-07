import { useQuery } from '@tanstack/react-query';

import { browserTimeZone, spendDetail } from '@/api/spend.ts';
import { useMode } from '@/api/use-mode.ts';
import { useCanManageServer } from '@/api/viewer.ts';

/**
 * The month's spend in detail, in the page's data source, its days in the
 * browser's zone; asked only where this browser may manage the server (api/viewer.ts).
 */
export const useSpendDetail = () =>
  useQuery({
    ...spendDetail(useMode(), browserTimeZone()),
    enabled: useCanManageServer() === true,
  });

/** The spend as the Spend page's panels read it. */
export type SpendUsage = NonNullable<ReturnType<typeof useSpendDetail>['data']>;
