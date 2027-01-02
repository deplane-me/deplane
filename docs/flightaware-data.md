# How Deplane handles FlightAware data

Deplane's real flight data comes from FlightAware's AeroAPI. This page says
who holds that data, what a Deplane server fetches and stores, how long it
keeps each part, and where the code that does it is, so that a server owner,
or FlightAware, can check it.

In short: each server owner is the licensee, on their own AeroAPI key. A
server fetches data only for the flights its users save. FlightAware's raw
data is cleared automatically 25 days after it was received (the licenses
allow 30). What stays is each user's own log of the flights they saved, in
Deplane's own fields, and numbers Deplane works out from it. That log
includes each flight's gates, terminals, belt, tail number, aircraft type and
seat counts, which are values as FlightAware gave them: a closer call,
explained under [What's kept, and why](#whats-kept-and-why).

> **A good-faith measure, not legal advice.** The clean-up described here is
> Deplane's good-faith effort to help a server stay within AeroAPI's license
> terms: those terms allow raw AeroAPI data to be kept up to 30 days from
> receipt, and Deplane clears it at 25, apart from the few details it keeps
> in each user's flight log (below). It is not legal advice, and it isn't
> a promise that any particular use complies. Each server's operator holds
> their own AeroAPI key and is FlightAware's licensee, responsible for how
> their server, its users and its backups use FlightAware's data under the
> license and FlightAware's terms. Read them yourself, and ask FlightAware
> or a lawyer if you're unsure.

## The license terms this follows

Each AeroAPI tier's license says what may be stored, and for how long:

> Store AeroAPI data in raw format as received via AeroAPI for a period
> longer than thirty (30) days from the date first received by Licensee.
> Derivative Works may be stored in perpetuity.

That is item 11 under "Licensee Shall Not" in the
[AeroAPI Personal License (July 2026)](https://www.flightaware.com/commercial/aeroapi/AeroAPI_Personal_License_Jul2026_v2.pdf),
and item 9 in the
[AeroAPI Premium License (January 2025)](https://www.flightaware.com/commercial/aeroapi/AeroAPI_Premium_License_Jan2025.pdf).
The
[AeroAPI Standard License (November 2022)](https://www.flightaware.com/commercial/aeroapi/AeroAPI_Standard_License.pdf)
has the first sentence as its item 9, without the second. All three allow
the licensee to "Create and use new data points derived from AeroAPI Data
(the "Derivative Works")" (item 4 under "Licensee May").

The
[FlightAware Terms and Conditions (February 2024)](https://www.flightaware.com/commercial/flightaware-terms-conditions-Feb2024.pdf),
which each license incorporates, add in §3.4:

> iii. Licensee may retain and store FlightAware Data for a maximum of
> twenty-four (24) hours from receipt, or as otherwise allowed in the Order.
>
> iv. Licensee shall maintain reasonable and appropriate processes and
> mechanisms to store FlightAware Data in compliance with the time limits of
> the license. Upon expiration or termination of the Order, Licensee will
> eliminate FlightAware Data from Licensee's data centers and other systems.

Deplane reads the AeroAPI license's 30 days as the "otherwise allowed in the
Order" of §3.4.iii. The job below is the process §3.4.iv asks for, and
`cli flightaware purge` is the way to eliminate the data when a subscription
ends.

## Who the licensee is

Deplane is software that people run themselves: on a Mac, in Docker, or on
Kubernetes. Each server is set up by its owner with their own AeroAPI key,
saved in that server's settings (or its `AEROAPI_KEY`). The server calls
AeroAPI directly with that key and stores what comes back in its own
database. The owner is the licensee, under whichever AeroAPI tier their key
is on.

Deplane's authors run no service that flight data passes through. They never
receive anyone's key or flight data. The iPhone app on the App Store talks
only to the server it's paired with; it holds no key and calls no
FlightAware API. It keeps a copy of what its server last showed, on the
phone, to show offline; that copy is in Deplane's model, not AeroAPI's, and
is replaced by each new answer from the server. The push relay that delivers notifications to the App
Store app (relay/README.md) forwards each notification to Apple and stores
nothing: no database, nothing on disk, no payload in its logs.

Without a key, a server shows Preview: flights made up from templates on the
server's clock (`backend/src/providers/fake/`). They aren't FlightAware's
data, and nothing here applies to them.

## What is fetched, and when

A server asks AeroAPI for:

- **A search** a user makes (a flight number, or a route on a day), cached
  for 6 hours so the same search again costs nothing.
- **A flight a user saves**, then polls of it at intervals that tighten
  around departure and arrival, until it arrives (docs/server.md, "What it
  costs", has the schedule). Near departure it also fetches the flight
  bringing the aircraft in.
- **An airport or airline** a flight names that the bundled reference data
  doesn't have (`/airports/{id}`, `/operators/{id}`).

Nothing is fetched for flights no one saved, and reading a flight never
calls AeroAPI: only polls, searches and saving a flight do. Every call goes
through a ledger (`backend/src/providers/usage/ledger.ts`) that enforces the
owner's monthly, daily and hourly spend caps and AeroAPI's rate limit.

## What is stored, and for how long

Only the `live` data source holds FlightAware's data. Preview's made-up
flights, and the AeroAPI mock's (`aeroapi_mock` schema, a simulator used for
testing, whose data is generated), are separate data sources in the same
database and aren't touched.

Each value's clock starts when it was received. An answer that's received
again (each poll fetches the flight again) starts a new clock for what it
carries; a value that stops being sent keeps the time of the last answer
that had it. 25 days after that, the retention job clears what the table
says goes. The default leaves five days' margin under the licenses' 30, so a
day or two when the job can't run (the server switched off) still keeps none
of that past 30.

"Saved" in the table means at least one user has the flight saved. A flight
nobody has saved is one a user removed, or one the server fetched for a
saved flight's sake, such as the one bringing its aircraft in.

| Table (column)                                                                            | What it holds                                                                                            | Kept                                                                                                                                               |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `flight_observations.payload`                                                             | Each answer about a saved flight, as AeroAPI sent it                                                     | 25 days from `observed_at`, then set to null                                                                                                       |
| `flight_observations.normalized`                                                          | Deplane's reading of that answer                                                                         | The flight, its airports' codes and its times are kept; its gates, aircraft, ids, codeshares and status words are cleared at 25 days, saved or not |
| `flight_state`: `dep_gate`, `dep_terminal`, `arr_gate`, `arr_terminal`, `baggage`         | Gates, terminals and the baggage belt                                                                    | Saved: kept, as the user's flight log (below). Not saved: 25 days from the last answer that wrote the state (`observed_at`), then null             |
| `flight_state`: `aircraft_registration`, `aircraft_type_code`                             | The tail number and the aircraft type                                                                    | As above                                                                                                                                           |
| `flight_state`: `seats_first`, `seats_business`, `seats_economy`                          | The seat counts per cabin                                                                                | As above                                                                                                                                           |
| `flight_state`: `inbound_external_id`, `provider_status`                                  | The inbound flight's `fa_flight_id`; FlightAware's status words                                          | 25 days from `observed_at`, then null, saved or not                                                                                                |
| `flight_state.reported`                                                                   | The values last told to the user, field by field                                                         | The gate, terminal, belt, tail and type entries are kept, or go, with those columns                                                                |
| `flight_changes` (gate, terminal, belt, tail, type)                                       | "Gate changed from G98 to G94" and the like                                                              | Saved: kept. Not saved: deleted 25 days from `created_at`. Changes to times, the phase and a diversion are always kept                             |
| `flight_designators` (codeshares)                                                         | The other airlines' numbers FlightAware lists for the flight                                             | Deleted 25 days from `received_at`, the last answer that listed it. The flight's own number is kept                                                |
| `provider_refs`                                                                           | FlightAware's `fa_flight_id` for the flight                                                              | Deleted 25 days from `received_at`                                                                                                                 |
| `aircraft`                                                                                | Tail numbers and their types                                                                             | Deleted 25 days from `updated_at`                                                                                                                  |
| `usual_terminals`: `departure`, `arrival`                                                 | The terminals a saved flight's number usually uses, from its last 10 days (one look per flight)          | Set to null 25 days from `received_at`, or once the flight isn't polled any more (finished, or taken off)                                          |
| `flight_positions`                                                                        | Positions (none are fetched any more; older servers have some)                                           | Deleted 25 days from `fetched_at`                                                                                                                  |
| `search_cache`                                                                            | Search answers                                                                                           | Deleted 6 hours after they were fetched (each minute's tidy); the job is a backstop at 25 days                                                     |
| `push_outbox`                                                                             | Notifications to send, with their text                                                                   | Deleted a week after they're sent; the job is a backstop at 25 days                                                                                |
| `live_activities.last_state`                                                              | What a Live Activity last showed                                                                         | Set to null 25 days from its last update                                                                                                           |
| `audit_events` (polls, provider calls with their answers, ingests, pushes, phone reports) | The server's own log of what it fetched, decided and sent                                                | Deleted 25 days from `at`                                                                                                                          |
| `audit_events` (pairing, invites, members, settings, devices, saves, APNs answers)        | Events with no flight data in them                                                                       | The trail's own 90 days                                                                                                                            |
| `provider_calls`                                                                          | The ledger: each call's endpoint, purpose, cost and status                                               | Kept (its own accounting); a failed call's message, which can quote FlightAware's answer, cleared at 25 days                                       |
| `airports`, `airlines` with source `aeroapi`                                              | One filled in from `/airports/{id}` or `/operators/{id}`                                                 | Refreshed or reduced at 25 days from `updated_at` (next section)                                                                                   |
| `flight_legs`, `flight_state` times and phase, `saved_flights`                            | Which flight it is (airline, number, origin, date), its scheduled, estimated and actual times, its phase | Kept: the user's flight log (below)                                                                                                                |
| `layout_match_stats`                                                                      | Counts of how gates and terminals matched airports' layouts; for a miss, the value's shape (`A-99`)      | Not FlightAware's data: counts and shapes only, never a gate or terminal. Kept 180 days                                                            |

A saved flight reads the same after the clean-up, but for its codeshares.
Where the gates and the rest are cleared too (a purge, or a flight nobody has
saved), the flight is still readable: the API's fields for gates,
terminals, the belt, the aircraft and codeshares are all optional, and the
web UI and the iPhone app show a flight without them, as they do before
FlightAware has given them. The route map is drawn as a great circle between
the airports, from their coordinates, not from a track.

### The retention job

`backend/src/retention/` runs every day (Graphile Worker's cron, at 04:43
UTC) and once each time the server starts, so a server that was off catches
up straight away. It works in batches of 500 rows, picks rows by the times
above, and leaves them so the next run doesn't pick them again: run twice,
the second run clears nothing. Each run logs one line with how many rows of
each kind it cleared, and records the same counts (and nothing else) in the
audit trail as a `flightaware.retention` event, with what started it (the
daily run, the run at start-up, or `cli flightaware`). The web UI's Activity
page shows each run (under All, and its own filter, Clean-ups), in live data:
when it ran and what it cleared, in
words. A run that found nothing to clear shows too, but a day's such runs
fold into one line, "nothing over 25 days old (3 runs)", so the daily and
start-up runs don't crowd out the rest. A run from the CLI shows when the
page next reloads: the CLI is a separate process, so the running server's
live updates don't hear of it.

`FLIGHTAWARE_RETENTION_DAYS` sets the 25. The server refuses to start with
more than 30.

## Reference data: airports, airlines, aircraft types

- **Airports** are bundled with Deplane, built from
  [OurAirports](https://ourairports.com/data/) (public domain), about 8,200
  of them, each with a time zone worked out from its coordinates
  (`scripts/build-reference.ts`).
- **Airlines** are bundled too, written by hand for Deplane
  (`backend/src/reference/data/airlines.json`).
- **Aircraft type names** ("Boeing 787-9" for B789) are written by hand
  (`backend/src/reference/aircraft-types.ts`).
- **A plane's details** (when it was built, its serial number, engines, the
  planes its tail number was on before and the rest of its type) are bundled from the FAA's public aircraft registry
  (`scripts/build-aircraft.ts`), found by the tail number a flight has.

Whether a user has been on a plane before (`Flight.samePlane`) is looked up
in the flights they saved when it's asked for, and never stored. It looks at
every flight in their log that left and has a tail number, and the answer
says when the earliest of those was. Servers up to 0.3.1 cleared tail
numbers at 25 days; a flight cleared then stays cleared, and isn't fetched
again.

When a flight names an airport or airline that isn't bundled, the server
asks AeroAPI for it once and stores the answer with source `aeroapi`. Those
records are FlightAware's data like any other, so 25 days after they were
received the job:

1. rewrites it from the bundled data, if the bundled data has it by then
   (source `ourairports` or `bundled`);
2. else, if a flight still being tracked needs it, asks AeroAPI again,
   through the ledger and inside the spend caps (a new receipt, with its own
   clock); if the call is refused or fails, it goes on to 3;
3. else reduces it to its codes: the name becomes the code, and the city,
   country and coordinates are cleared (source `expired`). An airport keeps
   a time zone, worked out by Deplane from its coordinates before they're
   cleared ([tz-lookup](https://github.com/photostructure/tz-lookup)), so
   old flights' times still read in local time.

The rows themselves stay, because flights point at them. A new flight that
names an expired airport or airline fills it in again from AeroAPI. An
expired airport has no coordinates, so the API gives its `coordinates` as
null, and no distance for its flights. The web UI and the apps
draw no route or pin for it.

## What's kept, and why

Deplane keeps each user's record of the flights they saved: which flight it
was (airline, number, origin, date, destination), its scheduled, estimated
and actual times at the gate and on the runway, its phase (scheduled, in the
air, landed, arrived, cancelled, diverted, and where it diverted to), its
gates, terminals and baggage belt, the plane (tail number, aircraft type and
seats per cabin), and what Deplane works out from those: minutes late, block
and air time, the
distance, progress, the flight number's record over past days
(`backend/src/flights/history.ts`), and the change log: the times, the phase,
and the gates, terminals, belt and aircraft as they changed.

Numbers worked out from FlightAware's data, such as how late a flight was,
are new data points derived from it, which the licenses allow and let be
stored indefinitely. The times and the phase are a closer call, and this is
Deplane's reading, not FlightAware's: they are the user's own flight log,
held in Deplane's own fields and model (`flight_state`'s columns, Deplane's
own phases), not in the form AeroAPI sent them, which is cleared at 25 days.

The tail number, aircraft type, gates, terminals, belt and seat counts are a
closer call than the times. The licenses bar keeping AeroAPI data "in raw
format as received" past 30 days, and let derived works be kept. These are
single values, each as FlightAware gave it: Deplane derives nothing from them
by storing them. Deplane keeps them only for a flight somebody has saved, as
part of that user's log, the way a paper logbook has the plane and the gate;
the answers they came in are cleared at 25 days. That is Deplane's reading of
the license, not FlightAware's, and FlightAware hasn't confirmed it.

An owner who reads the license more strictly can:

- **Remove a flight** (in the apps or the web UI). Once no user has it saved,
  the next daily run clears its gates, terminals, belt, aircraft and seats,
  if they're past 25 days by then. Its times and phase stay in the database,
  though no one's log shows it.
- **Run `cli flightaware purge`**, which clears those details from every
  flight and keeps the times. It clears what's there when it's run, so flights
  saved afterwards need it run again.
- **Run `cli flightaware purge --flights`**, which deletes every live flight,
  times and all.

## The audit trail

The audit trail (docs/DESIGN.md, "The audit trail") records what the server
fetched, decided and sent for each flight. A provider call's event about a
tracked flight holds the answer's body (bounded to 48 KB), and ingest and
push events hold the values they wrote and sent. In the live data source,
those events go 25 days after they happened, with the raw answers in them.
Events that hold no flight data (pairing, invites, members, settings,
devices, saves, APNs' answers, the retention job's own) are kept 90 days.

The server also writes each audit event's one-line summary to its log
(stdout), and a summary can name a gate change. Where the logs are collected
(Docker, Kubernetes, a log service), keep them no longer than 30 days too.

## When a server stops using FlightAware

Removing the key (Settings › FlightAware › Remove Key) stops new calls, and
the job goes on clearing what was stored on its schedule: the answers and the
rest of the raw data are gone 25 days after the last answer. The job doesn't
clear the gates, terminals, belt, aircraft and seats in users' flight logs.
The purge does.

To clear it all at once, those details included (FlightAware's Terms
§3.4.iv, when a subscription ends):

```sh
node dist/cli.js flightaware purge --dry-run    # what it would clear; changes nothing
node dist/cli.js flightaware purge --yes        # all raw FlightAware data, and the logs' gates, aircraft and seats, now
node dist/cli.js flightaware purge --flights --yes   # and every live flight, times and all
```

(From a checkout, `npm run cli --workspace backend -- flightaware purge …`;
in Docker, `docker compose exec deplane /nodejs/bin/node dist/cli.js
flightaware purge …`; on Kubernetes, `kubectl exec deploy/deplane --
/nodejs/bin/node dist/cli.js flightaware purge …`.) Remove the key first,
or the next poll fetches more. `flightaware sweep [--dry-run]` runs the
daily job's sweep now.

## Backups

Database backups hold FlightAware's data as of the moment they were taken.
Keep backups no longer than 30 days (25 is safer), or purge before a backup
you mean to keep longer. With `DATABASE=pglite`, the server keeps its own
daily backups, the newest 7. Postgres backups (a managed service, CNPG,
`pg_dump`) are the owner's to set.

## Other terms worth knowing

These aren't about storage, but they're in the same licenses:

- **No mixing with other flight data providers.** The licenses forbid using
  AeroAPI data with, or as a backfill for, another real-time flight data
  provider without FlightAware's permission. Deplane has one real provider,
  FlightAware. Preview's flights are made up, not a provider, and never mix
  with live data (separate data sources).
- **No passenger compensation claims.** The licenses forbid using AeroAPI
  data to substantiate passenger claims against airlines (EU 261/2004 and
  the like). Deplane has no feature for that, and its flight history
  shouldn't be used that way.
- **The Personal tier is for personal, non-business use** by the
  individual who holds it.
- **Friends.** A server owner can invite others to their server, who then
  see their own saved flights, fetched on the owner's key. Whether a tier
  allows showing AeroAPI data to other people is for the owner to check:
  the Standard and Premium licenses (item 9 under "Licensee May") allow
  providing it to third parties in other than raw format, inside the
  licensee's product; the Personal license's terms are written for the
  individual licensee's own use.

## Where the code and tests are

| What                                                                          | Where                                                                             |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| What's raw and what's kept, as data and plain functions                       | `backend/src/retention/rules.ts`, tested in `backend/src/retention/rules.spec.ts` |
| The sweep's steps, in order, and what a purge clears besides (`keepLog`)      | `backend/src/retention/clear.ts`                                                  |
| Each table's step                                                             | `backend/src/retention/flight-steps.ts`, `backend/src/retention/other-steps.ts`   |
| Airports and airlines from AeroAPI                                            | `backend/src/retention/reference.ts`                                              |
| The service: the sweep, the purge, dry runs, the record                       | `backend/src/retention/retention.service.ts`                                      |
| The daily and start-up runs                                                   | `backend/src/jobs/worker.service.ts`, `backend/src/jobs/tasks.service.ts`         |
| `cli flightaware`                                                             | `backend/src/retention/cli.ts`                                                    |
| The setting and its limit of 30                                               | `backend/src/env.ts`, tested in `backend/src/env.spec.ts`                         |
| The columns and indexes the job uses                                          | `backend/drizzle/0022_flightaware_retention.sql`                                  |
| End to end: table by table, the 25-day boundary, run twice, Preview untouched | `backend/test/flightaware-retention.e2e-spec.ts`                                  |
| End to end: airports and airlines, the purge and the CLI                      | `backend/test/flightaware-retention-reference.e2e-spec.ts`                        |
| Every call through the ledger and the caps                                    | `backend/src/providers/usage/ledger.ts`                                           |
| AeroAPI's answers, read                                                       | `backend/src/providers/aeroapi/`                                                  |

None of FlightAware's data is in this repository: the tests use records
made up in AeroAPI's shape (`backend/test/support/aeroapi-fixtures.ts`).
