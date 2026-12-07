import { type Asked, backend, NOW, operation } from './backend.ts';

// The backend (backend.ts) with what the Flights page and a flight's page
// ask: the saved flights, one flight, its calls, a search, saving and
// removing. Two days of QF 3 on one route, as the Mac app once listed.

const iso = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();

const UA60 = {
  id: 'UAL60-KSFO-2026-11-27',
  number: '60',
  localDepartureDate: '2026-11-27',
  saved: true,
  airline: { iata: 'UA', icao: 'UAL', name: 'United' },
  phase: 'EN_ROUTE',
  progress: 0.4,
  nextPollAt: iso(4),
  observedAt: iso(-3),
  distanceMiles: 7856,
  codeshares: [],
  aircraft: { type: 'Boeing 787-9', typeCode: 'B789', registration: 'N26966' },
  origin: {
    icao: 'KSFO',
    iata: 'SFO',
    name: 'San Francisco',
    city: 'San Francisco',
    coordinates: { latitude: 37.619, longitude: -122.375 },
  },
  destination: {
    icao: 'YMML',
    iata: 'MEL',
    name: 'Melbourne',
    city: 'Melbourne',
    coordinates: { latitude: -37.673, longitude: 144.843 },
  },
  divertedTo: null,
  departure: {
    terminal: 'I',
    gate: 'G98',
    gateWas: null,
    scheduledOut: '2026-11-28T06:55:00Z',
    estimatedOut: '2026-11-28T06:55:00Z',
    actualOut: '2026-11-28T06:58:00Z',
    scheduledOff: '2026-11-28T07:10:00Z',
    estimatedOff: null,
    actualOff: '2026-11-28T07:14:00Z',
    timeZone: 'America/Los_Angeles',
  },
  arrival: {
    terminal: '2',
    gate: null,
    baggage: null,
    scheduledIn: '2026-11-28T22:45:00Z',
    estimatedIn: '2026-11-28T23:05:00Z',
    actualIn: null,
    scheduledOn: '2026-11-28T22:35:00Z',
    estimatedOn: '2026-11-28T22:55:00Z',
    actualOn: null,
    timeZone: 'Australia/Melbourne',
  },
  position: null,
  changes: [{ at: iso(-40), field: 'departure.gate', text: 'Gate changed from G96 to G98' }],
};

const qf3 = (date: string, scheduledOff: string) => ({
  ...UA60,
  id: `QFA3-NZAA-${date}`,
  number: '3',
  localDepartureDate: date,
  airline: { iata: 'QF', icao: 'QFA', name: 'Qantas' },
  phase: 'SCHEDULED',
  progress: null,
  nextPollAt: null,
  origin: { ...UA60.origin, icao: 'NZAA', iata: 'AKL' },
  destination: { ...UA60.destination, icao: 'KJFK', iata: 'JFK' },
  departure: {
    ...UA60.departure,
    scheduledOut: null,
    estimatedOut: null,
    actualOut: null,
    actualOff: null,
    scheduledOff,
    timeZone: 'Pacific/Auckland',
  },
});

const PAST = {
  ...UA60,
  id: 'DAL671-KJFK-2026-11-26',
  number: '671',
  localDepartureDate: '2026-11-26',
  phase: 'ARRIVED',
  airline: { iata: 'DL', icao: 'DAL', name: 'Delta' },
};

const CALLS = [
  { at: iso(-11), endpoint: '/flights/{ident}', purpose: 'track', status: 'ok', costUsd: 0.005 },
  { at: iso(-40), endpoint: '/flights/{ident}', purpose: 'track', status: 'ok', costUsd: 0.005 },
];

/** The backend, answering the Flights pages' questions too. `found` is what a search finds. */
export function flightsBackend() {
  const server = backend();
  const state = {
    flights: [
      UA60,
      qf3('2026-11-28', '2026-11-27T16:40:00Z'),
      qf3('2026-11-29', '2026-11-28T16:46:00Z'),
    ],
    found: [{ ...UA60, id: 'UAL60-KSFO-2026-11-29', saved: false }],
    added: [] as string[],
    removed: [] as string[],
  };
  const answers: Record<string, (asked: Asked) => unknown> = {
    FlightList: () => ({ myFlights: { flights: state.flights, past: [PAST] } }),
    FlightDetail: (asked) =>
      asked.variables?.['id'] === 'UA60'
        ? { errors: [{ message: '“UA60” isn’t a flight id.' }] }
        : { flight: state.flights.find((each) => each.id === asked.variables?.['id']) ?? null },
    FlightCalls: (asked) => ({
      flight:
        asked.variables?.['id'] === UA60.id
          ? { id: UA60.id, calls: CALLS, spend: { calls: 2, spentUsd: 0.01 } }
          : null,
    }),
    FindFlight: () => ({ flightsByNumber: state.found }),
    AddFlight: (asked) => {
      state.added.push(String(asked.variables?.['id']));
      return { addFlight: { id: asked.variables?.['id'] } };
    },
    RemoveFlight: (asked) => {
      state.removed.push(String(asked.variables?.['id']));
      state.flights = state.flights.map((each) =>
        each.id === asked.variables?.['id'] ? { ...each, saved: false } : each,
      );
      return { removeFlight: true };
    },
  };
  const answer = server.answer.bind(server);
  server.answer = (asked: Asked) => {
    const mine = answers[operation(asked.query)];
    if (mine === undefined) {
      return answer(asked);
    }
    server.asked.push(asked);
    const data = mine(asked);
    // An answer with `errors` is the whole answer (a refusal), else it's the data.
    return typeof data === 'object' && data !== null && 'errors' in data ? data : { data };
  };
  return { server, state };
}
