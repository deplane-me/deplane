import type { TestApp } from './app.js';

// The GraphQL the e2e tests send most, as the app sends it.

/** The fields of a flight the tests look at. */
const FLIGHT = `
  id number localDepartureDate phase codeshares saved observedAt nextPollAt distanceMiles progress
  airline { icao iata name }
  origin { icao iata timeZone } destination { icao iata } divertedTo { icao iata }
  aircraft { type typeCode registration seats { first business economy total } }
  departure { gate gateWas gateChangedAt terminal scheduledOut estimatedOut actualOut scheduledOff actualOff }
  arrival { gate baggage scheduledIn estimatedIn actualIn actualOn }
  changes { at field old new text }
`;

export interface Flight {
  id: string;
  phase: string;
  saved: boolean;
  codeshares: string[];
  nextPollAt: string | null;
  observedAt: string | null;
  departure: Record<string, string | null>;
  arrival: Record<string, string | null>;
  changes: { field: string; text: string; old: string | null; new: string | null }[];
  divertedTo: { iata: string } | null;
  [key: string]: unknown;
}

export const byNumber = (t: TestApp, airline: string, number: string, on = '2026-11-27') =>
  t.gql<{ flightsByNumber: Flight[] }>(
    `query($airline: String!, $number: String!, $on: LocalDate!) {
      flightsByNumber(airline: $airline, number: $number, on: $on) { ${FLIGHT} }
    }`,
    { airline, number, on },
  );

export const addFlight = (t: TestApp, id: string) =>
  t.gql<{ addFlight: Flight }>(`mutation($id: ID!) { addFlight(id: $id) { ${FLIGHT} } }`, { id });

export const flight = (t: TestApp, id: string) =>
  t.gql<{ flight: Flight | null }>(`query($id: ID!) { flight(id: $id) { ${FLIGHT} } }`, { id });

/** Each error's code and message. */
export const errorsOf = async (t: TestApp, query: string) =>
  (await t.gql(query)).errors?.map((error) => [error.extensions.code, error.message]);
