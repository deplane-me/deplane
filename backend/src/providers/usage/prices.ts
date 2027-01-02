// AeroAPI's per-query fees, per result set (a page of up to 15 records), as
// FlightAware's public pricing page lists them (checked 2026-11-27,
// https://flightaware.com/commercial/aeroapi/). The Personal tier pays the
// same fees, with the first $5 a month free and 10 result sets a minute; it
// has no alerts, history or Foresight. Only the endpoints this app calls (or
// called) are here: the ledger refuses any other.
//
// Others it doesn't call, and why:
//   /aircraft/types/{type}                  $0.100  type names are bundled (reference/aircraft-types.ts)
//   /airports/delays                        $0.050  airports' delays aren't shown
//   /airports/{id}/flights/to/{dest_id}     $0.050  /schedules answers a route for $0.020
//   /airports/{id}/flights/scheduled_…      $0.005  the next 24 hours only; /schedules covers any day
//   /flights/search                         $0.050  not needed
//   /history/…                              —       not in the Personal tier; history is our own
const PRICES_USD = {
  '/flights/{ident}': 0.005,
  '/flights/{id}/position': 0.01,
  '/flights/{id}/track': 0.012,
  '/schedules/{date_start}/{date_end}': 0.02,
  // Neither is called any more (airports' weather was dropped 2026-11-29,
  // airports' conditions, their delays, removed after being switched off on
  // 2026-12-07), but kept: the audit trail's cost check
  // (audit/checks/polling.ts) and the spend page price the calls recorded
  // before then by their endpoint.
  '/airports/{id}/delays': 0.01,
  '/airports/{id}/weather/observations': 0.002,
  '/operators/{id}': 0.015,
  '/airports/{id}': 0.015,
  // Free: the pricing page lists "GET /account/usage — Get AeroAPI usage
  // statistics for account — $0.000/result set" (checked 2026-11-30), as
  // FlightAware's help centre does ("How Do I Check My API Usage?"). Settings'
  // Test Key calls it (aeroapi/key-test.service.ts).
  '/account/usage': 0,
} as const;

export type Endpoint = keyof typeof PRICES_USD;

/** Whether a recorded endpoint is one the price list has (the audit checks read them back as text). */
export const isEndpoint = (endpoint: string): endpoint is Endpoint =>
  Object.hasOwn(PRICES_USD, endpoint);

/** A recorded endpoint's price per result set, or null for one the list no longer has. */
export const unitPriceOf = (endpoint: string): number | null =>
  isEndpoint(endpoint) ? PRICES_USD[endpoint] : null;

export const priceOf = (endpoint: Endpoint, pages: number): number =>
  Math.round(PRICES_USD[endpoint] * pages * 10_000) / 10_000;
