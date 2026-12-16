import { queryOptions } from '@tanstack/react-query';

import { graphql } from '@/gql';

import { request } from './graphql.ts';
import { queryKey } from './keys.ts';
import type { Mode } from './mode.ts';

// The month's spend, as the Spend page shows it and the Overview's strip
// reads it: the caps and their use, the last 31 days by purpose, what it
// went on, and the latest calls. One query, so both pages share the cache.

const SPEND = graphql(`
  query SpendDetail($timeZone: String!) {
    usage {
      month
      spentUsd
      caps {
        monthlyCapUsd
        dailyCapUsd
        hourlyCapUsd
      }
      calls
      exhausted
      projectedMonthUsd
      monthResetsAt
      hourSpentUsd
      hourFreesAt
      daySpentUsd
      dayFreesAt
      byDay(days: 31, timeZone: $timeZone) {
        date
        calls
        spentUsd
        purposes {
          purpose
          label
          spentUsd
        }
      }
      byPurpose {
        purpose
        label
        calls
        spentUsd
      }
      recentCalls {
        at
        endpoint
        purpose
        status
        costUsd
        flightId
        flightName
      }
      flightData {
        id
        name
        madeUp
      }
    }
    serverInfo {
      realFlightData {
        name
      }
    }
  }
`);

/** The browser's zone, whose days the chart counts. */
export const browserTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The month's spend in detail, its days counted in `timeZone`; `keyProvider` as usageSummary's. */
export const spendDetail = (mode: Mode, timeZone: string) =>
  queryOptions({
    queryKey: queryKey('usage', mode, 'detail', timeZone),
    queryFn: async ({ signal }) => {
      const { usage, serverInfo } = await request(SPEND, { mode, signal, variables: { timeZone } });
      return { ...usage, keyProvider: serverInfo.realFlightData.name };
    },
  });
