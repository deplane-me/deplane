import { queryOptions } from '@tanstack/react-query';

import { graphql } from '@/gql';

import { request } from './graphql.ts';
import { queryKey } from './keys.ts';
import type { Mode } from './mode.ts';

// The Flights page and a flight's page: the saved flights (tracked and
// finished), one flight with its times and gates, what its polls cost (the
// `usage` topic: a query of its own), and saving, finding and removing
// flights. The sidebar's tracked flights are shell.ts's.

const FLIGHT_LIST = graphql(`
  query FlightList {
    myFlights {
      flights {
        ...ListedFlight
      }
      past {
        ...ListedFlight
      }
    }
  }

  fragment ListedFlight on Flight {
    id
    number
    localDepartureDate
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
      actualOut
      scheduledOff
      timeZone
    }
    arrival {
      scheduledIn
      estimatedIn
      actualIn
      scheduledOn
      estimatedOn
      actualOn
      timeZone
    }
  }
`);

/** The saved flights: those still to finish (or finished today), and the finished ones. */
export const flightList = (mode: Mode) =>
  queryOptions({
    queryKey: queryKey('flights', mode, 'list'),
    queryFn: async ({ signal }) => (await request(FLIGHT_LIST, { mode, signal })).myFlights,
  });

const FLIGHT = graphql(`
  query FlightDetail($id: ID!) {
    flight(id: $id) {
      id
      number
      localDepartureDate
      saved
      airline {
        iata
        icao
        name
      }
      phase
      progress
      nextPollAt
      observedAt
      distanceMiles
      codeshares
      aircraft {
        type
        typeCode
        registration
      }
      origin {
        ...MapAirport
      }
      destination {
        ...MapAirport
      }
      divertedTo {
        ...MapAirport
      }
      departure {
        terminal
        gate
        gateWas
        scheduledOut
        estimatedOut
        actualOut
        scheduledOff
        estimatedOff
        actualOff
        timeZone
      }
      arrival {
        terminal
        gate
        baggage
        scheduledIn
        estimatedIn
        actualIn
        scheduledOn
        estimatedOn
        actualOn
        timeZone
      }
      position {
        latitude
        longitude
        altitudeFeet
        groundSpeedMph
      }
      changes {
        at
        field
        text
      }
    }
  }

  fragment MapAirport on Airport {
    icao
    iata
    name
    city
    coordinates {
      latitude
      longitude
    }
  }
`);

/**
 * One flight as stored (null when nothing is: an unknown id). Asks the
 * provider nothing. Not retried: an id that isn't one is refused at once,
 * and a change or a reconnect reads it again anyway.
 */
export const flightDetail = (mode: Mode, id: string) =>
  queryOptions({
    queryKey: queryKey('flights', mode, 'flight', id),
    retry: false,
    queryFn: async ({ signal }) =>
      (await request(FLIGHT, { mode, variables: { id }, signal })).flight,
  });

const FLIGHT_CALLS = graphql(`
  query FlightCalls($id: ID!) {
    flight(id: $id) {
      id
      calls {
        at
        endpoint
        purpose
        status
        costUsd
      }
      spend {
        calls
        spentUsd
      }
    }
  }
`);

/** A flight's provider calls (its polls) and what they cost: the `usage` topic. */
export const flightCalls = (mode: Mode, id: string) =>
  queryOptions({
    queryKey: queryKey('usage', mode, 'flight', id),
    queryFn: async ({ signal }) =>
      (await request(FLIGHT_CALLS, { mode, variables: { id }, signal })).flight,
  });

const ADD = graphql(`
  mutation AddFlight($id: ID!) {
    addFlight(id: $id) {
      id
    }
  }
`);

/** Saves a flight (a search result's id) and starts tracking it. */
export const addFlight = (mode: Mode, id: string) =>
  request(ADD, { mode, variables: { id } }).then((data) => data.addFlight.id);

const REMOVE = graphql(`
  mutation RemoveFlight($id: ID!) {
    removeFlight(id: $id)
  }
`);

/** Takes a flight off the saved ones; tracking stops. True if it was saved. */
export const removeFlight = (mode: Mode, id: string) =>
  request(REMOVE, { mode, variables: { id } }).then((data) => data.removeFlight);
