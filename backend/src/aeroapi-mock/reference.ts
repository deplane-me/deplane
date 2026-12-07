import { airportOf } from './airports.js';
import { type Answer, type Context, failure } from './answers.js';
import { airlineOf } from './catalog.js';

// AeroAPI's answers about airports and operators: an airport's delays (the
// admin API's, at `now`), an airport, an operator, from the catalogue.

export async function delays(code: string, context: Context): Promise<Answer> {
  const airport = airportOf(code);
  if (airport === undefined) {
    return failure(404, 'NOT_FOUND', `Unknown airport ${code}`);
  }
  const active = await context.store.airportDelays(airport.icao, context.now);
  const rank = { green: 0, yellow: 1, red: 2 } as const;
  const worst = active.toSorted((a, b) => rank[b.color] - rank[a.color])[0];
  return {
    status: 200,
    body: {
      airport: airport.icao,
      category: worst?.category ?? null,
      color: worst?.color ?? 'green',
      delay_secs: worst?.delaySecs ?? 0,
      reasons: active.flatMap((item) =>
        item.reasons.map((reason) => ({
          category: item.category,
          color: item.color,
          delay_secs: item.delaySecs,
          reason,
        })),
      ),
    },
    resultSets: 1,
    faFlightIds: [],
  };
}

export function airportInfo(code: string): Answer {
  const airport = airportOf(code);
  if (airport === undefined) {
    return failure(404, 'NOT_FOUND', `Unknown airport ${code}`);
  }
  return {
    status: 200,
    body: {
      airport_code: airport.icao,
      code_icao: airport.icao,
      code_iata: airport.iata,
      code_lid: airport.lid,
      name: airport.name,
      type: 'Airport',
      elevation: null,
      city: airport.city,
      state: null,
      longitude: airport.longitude,
      latitude: airport.latitude,
      timezone: airport.timeZone,
      country_code: airport.countryCode,
      wiki_url: null,
      airport_flights_url: `/airports/${airport.icao}/flights`,
      alternatives: [],
    },
    resultSets: 1,
    faFlightIds: [],
  };
}

export function operator(code: string): Answer {
  const airline = airlineOf(code);
  if (airline === undefined) {
    return failure(404, 'NOT_FOUND', `Unknown operator ${code}`);
  }
  return {
    status: 200,
    body: {
      icao: airline.icao,
      iata: airline.iata,
      callsign: airline.callsign,
      name: airline.name,
      country: airline.country,
      location: null,
      phone: null,
      shortname: airline.name,
      url: airline.url,
      wiki_url: null,
      alternatives: [],
    },
    resultSets: 1,
    faFlightIds: [],
  };
}
