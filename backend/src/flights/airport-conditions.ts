/**
 * Airports' conditions (their delays, AeroAPI's /airports/{id}/delays) are
 * switched off: no screen of the iPhone app has shown them since
 * deplane-ios #49, yet each saved flight's polls still paid for them (about
 * a quarter of a homelab's FlightAware spend). Off, a poll never fetches or
 * stores them (conditions.service.ts, polling.ts's conditionsDue), and
 * `airportConditions` / `myFlights { conditions notices }` answer empty
 * lists, so apps that still ask keep working.
 *
 * Set it to `true` to turn them back on: the schedule's bands' `conditions`
 * (poll-schedule.ts) are fetched again on the polls that cross them, each
 * airport one $0.010 call reused for `conditions.reuseWithin`, about $0.05 a
 * flight, and the API answers them. A server can also turn them on without
 * a release: POLL_SCHEDULE_JSON `{"conditions":{"enabled":true}}`. The code
 * stays tested with them on (CONDITIONS_ON in the specs).
 */
export const AIRPORT_CONDITIONS_ENABLED = false;
