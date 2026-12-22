import { queryOptions } from '@tanstack/react-query';

import { graphql } from '@/gql';

import { request } from './graphql.ts';
import { queryKey } from './keys.ts';
import type { Mode } from './mode.ts';

// What the Overview reads besides the shell's queries (api/shell.ts) and
// the spend (api/spend.ts): the tracked flights with where they fly, for the
// globe and the list, and the audit trail's latest, for the verdict, the
// cards and LATELY.

const FLIGHTS = graphql(`
  query OverviewFlights {
    myFlights {
      flights {
        id
        number
        airline {
          iata
          icao
        }
        phase
        nextPollAt
        progress
        origin {
          iata
          icao
          coordinates {
            latitude
            longitude
          }
        }
        destination {
          iata
          icao
          coordinates {
            latitude
            longitude
          }
        }
        departure {
          scheduledOut
          estimatedOut
          timeZone
        }
        arrival {
          scheduledIn
          estimatedIn
          actualIn
          actualOn
          timeZone
        }
        position {
          latitude
          longitude
        }
      }
    }
  }
`);

/** The tracked flights, with their airports' places, their arrival and where they are. */
export const overviewFlights = (mode: Mode) =>
  queryOptions({
    queryKey: queryKey('flights', mode, 'overview'),
    queryFn: async ({ signal }) => (await request(FLIGHTS, { mode, signal })).myFlights.flights,
  });

const ACTIVITY = graphql(`
  query OverviewActivity($timeZone: String!) {
    dailyActivity(days: 7, timeZone: $timeZone) {
      date
      polls
      pollsRefused
      pollsFailed
      pushesSent
    }
    latest: latestAuditEvents(limit: 40) {
      id
      at
      kind
      flightId
      deviceId
      summary
      detail
    }
    lastCall: latestAuditEvents(limit: 1, kinds: ["provider.call"]) {
      id
      at
      kind
      summary
      detail
    }
    lastPoll: latestAuditEvents(limit: 1, kinds: ["poll.finished"]) {
      id
      at
      kind
      summary
      detail
    }
  }
`);

/**
 * The last week's polls and pushes (today last), the latest events, the
 * last provider call and the last poll.
 */
export const overviewActivity = (mode: Mode, timeZone: string) =>
  queryOptions({
    queryKey: queryKey('audit', mode, 'overview', timeZone),
    queryFn: ({ signal }) => request(ACTIVITY, { mode, signal, variables: { timeZone } }),
  });
