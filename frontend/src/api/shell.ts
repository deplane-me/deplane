import { queryOptions } from '@tanstack/react-query';

import { graphql } from '@/gql';

import { request } from './graphql.ts';
import { queryKey } from './keys.ts';
import type { Mode } from './mode.ts';

// What the shell (the sidebar's tracked flights and footer, the toolbar)
// reads. Pages read their own; any page may use these too, and gets
// the same cache.

const SERVER = graphql(`
  query Server {
    serverInfo {
      startedAt
      build
      openAccess
    }
  }
`);

/** The server process: when it started, its build, whether it's open (no topic: refetched on reconnect). */
export const serverInfo = (mode: Mode) =>
  queryOptions({
    queryKey: queryKey('server', mode),
    queryFn: async ({ signal }) => (await request(SERVER, { mode, signal })).serverInfo,
  });

const USAGE = graphql(`
  query UsageSummary {
    usage {
      month
      spentUsd
      caps {
        monthlyCapUsd
      }
      exhausted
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

/**
 * This month's provider spend against the cap, and who it's for as the
 * server names it; `keyProvider` the real provider a key turns on
 * ("FlightAware"), to say so while the flights are made up.
 */
export const usageSummary = (mode: Mode) =>
  queryOptions({
    queryKey: queryKey('usage', mode, 'summary'),
    queryFn: async ({ signal }) => {
      const answer = await request(USAGE, { mode, signal });
      return { ...answer.usage, keyProvider: answer.serverInfo.realFlightData.name };
    },
  });

const TRACKED = graphql(`
  query TrackedFlights {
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
        }
        destination {
          iata
          icao
        }
        departure {
          scheduledOut
          estimatedOut
          timeZone
        }
      }
    }
  }
`);

/** The saved flights not finished yet, soonest first. */
export const trackedFlights = (mode: Mode) =>
  queryOptions({
    queryKey: queryKey('flights', mode, 'tracked'),
    queryFn: async ({ signal }) => (await request(TRACKED, { mode, signal })).myFlights.flights,
  });
