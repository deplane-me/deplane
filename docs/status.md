# Status

What hasn't been tried against real flights, phones and networks yet, and
the gaps that are known. The tests cover each of these against the fake
provider, a stub of AeroAPI or a stub of APNs; what's below is what only
the real thing can show.

## Not verified without a real key

- Whether AeroAPI bills a 4xx or a 404 (recorded as unbilled).
- The diverted record's shape (taken as `destination` naming the new
  airport, with `diverted: true`).
- `max_pages` and `num_pages` on `/schedules` for a very busy route.
- That `/flights/{ident}` refuses a `start` more than about 10 days back the
  way it refuses an `end` past 2 days ahead (the adapter keeps within both).
- How late the polling schedule notices a delay on a real flight: the audit
  trail shows it (docs/server.md, "Changing the schedule").

## Not verified without a phone

The pushes are tested against a local stub of APNs, which checks the
provider token's signature and the headers but isn't Apple:

- That Apple takes the provider token and the headers as sent, in the sandbox
  and production.
- That ActivityKit decodes the content state and attributes as the app
  declares them, and starts an activity from the push-to-start.
- How often APNs holds back priority-5 updates, and whether the activity
  shows its stale state at `stale-date`.
- That a redraw in the air (the same content state again, priority 5, a new
  `timestamp` and `stale-date`: docs/DESIGN.md "Redrawn in the air") gets the
  widget drawn again on a phone, as Apple's docs say every ActivityKit push
  does.

## Not verified about Iroh

- A server behind different NATs and firewalls: whether the endpoint goes
  direct (UDP out, hole punching) or stays on the relay.
  `flights.iroh.connections.open` by `path` says which.

## Known gaps

- Iroh runs on n0's public relays and DNS discovery, "development and
  hobby" infrastructure: Deplane needs its own iroh-relay before a release.
  Requests over Iroh all come from 127.0.0.1 to the HTTP server, so they
  share one rate-limit bucket (docs/server.md, "Iroh").
- AeroAPI's alerts (webhooks) aren't in its Personal tier, so the server
  polls. With them, polling would back off to a safety net.
- A route search with no destination (the iPhone app 1.0.0's "anywhere";
  later builds always ask for one) returns the origin's first 45 flights of
  the day (3 pages): the timetable is sorted by departure, so at a hub that's
  the first hour or two. Deprecated, and to be required in a future API
  version (docs/api.md, "Searching").
- An airport neither seeded nor known to the provider can't be saved (its
  coordinates are required).
- `usage` asked in the same request as a search shows that search's call as
  `pending`, at its estimate: a query's fields resolve concurrently, and
  waiting for the request's other calls would need the ledger to know the
  request. Ask `usage` in its own request for settled calls.
- The fake provider's flights repeat daily, so the fake's history is only
  what was saved and stored.
- The audit trail's correlation ids cover a poll, a send and a GraphQL
  request's top-level fields; the preview's daily seed (before the request's
  resolvers) gets one of its own. A push APNs took just before a crash,
  before its attempt was recorded, shows as untried until its lease is up
  and it's sent again.
- A process killed mid-poll or mid-send (no SIGTERM: out of memory, a lost
  machine) holds its job until the minute's tidy frees it, 10 minutes on,
  and the leg's poll or the push is that late. A job still running after 10
  minutes would be freed and run again; none comes near it (a poll or a
  send takes seconds, a rate-limited one at most a minute more).
- The push relay's limits are basic: its topics only, Apple's sizes,
  in-memory rate limits per address, server and token, one relay process,
  and anyone may ask for a handle for a token they know (relay/README.md).
- Airport layouts are the 30 large US hubs' (docs/airport-layouts.md), and
  only as good as OpenStreetMap's mapping there. At Philadelphia, gates A14
  to A18 and A3 are mapped inside the Terminal A ticketing halls' outlines,
  so those halls count as having gates; no rule without names fixes that
  without moving others' gates (it's for OpenStreetMap). At JFK, Terminal 5's multipolygon takes in
  the TWA hotel and a parking garage, so they're drawn as Terminal 5. A
  terminal outline is "inside" another when its corners are, not its edges.
  FlightAware's gate names were checked against 41 real gates at the hubs.
