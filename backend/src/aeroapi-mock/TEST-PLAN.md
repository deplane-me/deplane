# Test plan: the AeroAPI mock

What has to be true for the mock to be worth testing the backend against: it
answers in AeroAPI's shapes, with the right values at the right times, as a
flight goes from the timetable to the gate, and the backend, polling it as it
polls FlightAware, sees the same story it would have seen.

The behaviour it copies comes from what FlightAware actually answered on
2026-11-27/28 (the smoke test and the $1 live test, captures kept outside the
repo): the rules below are written from those, the data in the mock is made
up.

## The model under test

A flight is a row in the mock's own Postgres schema (`aeroapi_mock`,
`aeroapi-mock.table.ts`): its schedule (gate out,
runway off, runway on, gate in), its aircraft, codeshares and a scenario.
The scenario becomes a plan: how late it really pushes back, taxis, flies and
taxis in, and a list of announcements, each with the instant it becomes
known (a delay, a gate change, a cancellation, a diversion). The answer for
an instant `now` is a pure function of the row, its announcements and `now`:
the same question at the same `now` always gets the same answer, and asking
at an earlier `now` gets the earlier answer.

`now` is the backend's clock: the mock data source's polls and searches reach the
mock in the backend's process, at the backend's time, so a test that moves
the backend's clock moves the mock's flights with it. A request to the
mock's own HTTP routes (`/api/aeroapi-mock/…`) may send its own time instead,
as `X-Mock-Now` (an ISO instant).

Every answer is recorded (`served`): the flight, the `now` it was for, its
status and times. A status change between two answers is a transition, and
the mock checks it against the allowed graph as it records it.

### The timeline (no jitter, no delay)

With S = scheduled out, the plan's taxi-out, air time and taxi-in as
scheduled:

| from         | status                   | what changes                                                                                 |
| ------------ | ------------------------ | -------------------------------------------------------------------------------------------- |
| S − 2 days   | `Scheduled`              | appears on `/flights/{ident}`; before that only on `/schedules` (with `fa_flight_id: null`)  |
| S − 2 h      | `Scheduled`              | `gate_origin` and `gate_destination` assigned (null before)                                  |
| S            | `Taxiing / Left Gate`    | `actual_out`; `estimated_off` = `actual_out` + planned taxi-out                              |
| off          | `En Route / On Time`     | `actual_off`, `estimated_off` = `actual_off`; `progress_percent` still 0 (FlightAware's lag) |
| off + 3 min  | `En Route / On Time`     | `progress_percent` = floor(elapsed / air time × 100), 1–99                                   |
| on − 30 min  | `En Route / On Time`     | `baggage_claim` assigned                                                                     |
| on           | `Landed / Taxiing`       | `actual_on`, `estimated_on` = `actual_on`, progress 100; `estimated_in` frozen from here     |
| in           | `Arrived / Gate Arrival` | `actual_in`; `estimated_in` stays the frozen estimate (FlightAware does this)                |
| in + 10 days | —                        | gone from `/flights/{ident}`                                                                 |

`departure_delay` = (`actual_out` ?? `estimated_out`) − `scheduled_out`, in
seconds; `arrival_delay` the same from the `_in` times. A delay of 15
minutes or more makes `Scheduled / Delayed` and `En Route / Delayed`.

## Levels

1. **Lifecycle (unit, pure)**: the answer at chosen instants, for each
   scenario, with jitter off so the values are exact.
2. **Invariants (unit, property)**: every scenario, 50 seeds each, stepping
   `now` a minute at a time from S − 3 h to in + 1 h, with jitter on.
3. **HTTP (backend e2e)**: AeroAPI as the mock answers it at
   `/api/aeroapi-mock/aeroapi/…`: endpoints, parameters, windows, errors,
   pagination, codeshares, `X-Mock-Now`, the admin API, the database.
4. **The mock data source (backend e2e)**: requests with `X-Flights-Mode: mock`,
   AeroAPI's real adapter on the mock, the backend's clock moved poll by poll; what
   the GraphQL API says at each step.
5. **Fidelity (local script, not CI)**: the mock's sequences beside the
   captured FlightAware ones (`npm run cli -- mock-compare <captures dir>`), which
   stay outside the repo.
6. **Conformance (production data, not CI)**: level 2's invariants over the
   real answers the backend kept (`npm run cli -- conformance`), each break
   an edge case the mock doesn't make.

## 1. Lifecycle (exact values)

The golden flight: UA 500, KSFO → KLAX, scheduled out 2026-12-01T16:00Z,
off 16:15, on 17:25, in 17:35; jitter off.

| ID    | scenario    | `now`                                      | expected                                                                                                                                                                                     |
| ----- | ----------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1.1  | on-time     | 13:59Z                                     | `Scheduled`, gates null, `estimated_out` 16:00, delays 0, progress 0                                                                                                                         |
| L1.2  | on-time     | 14:00Z                                     | gates assigned                                                                                                                                                                               |
| L1.3  | on-time     | 16:00Z                                     | `Taxiing / Left Gate`, `actual_out` 16:00, `estimated_off` 16:15, progress 0                                                                                                                 |
| L1.4  | on-time     | 16:15Z                                     | `En Route / On Time`, `actual_off` 16:15, `estimated_off` 16:15, progress 0                                                                                                                  |
| L1.5  | on-time     | 16:18Z                                     | progress 4 (3 of 70 minutes)                                                                                                                                                                 |
| L1.6  | on-time     | 16:50Z                                     | progress 50; no baggage claim                                                                                                                                                                |
| L1.7  | on-time     | 16:55Z                                     | baggage claim set                                                                                                                                                                            |
| L1.8  | on-time     | 17:25Z                                     | `Landed / Taxiing`, `actual_on` 17:25, progress 100, `estimated_in` 17:35                                                                                                                    |
| L1.9  | on-time     | 17:35Z                                     | `Arrived / Gate Arrival`, `actual_in` 17:35                                                                                                                                                  |
| L1.10 | delayed     | 14:29Z / 14:30Z                            | before the first announcement `estimated_out` 16:00; from it 16:25, `Scheduled / Delayed`, `departure_delay` 1500                                                                            |
| L1.11 | delayed     | 15:25Z                                     | second announcement: `estimated_out` 16:45, `departure_delay` 2700                                                                                                                           |
| L1.12 | delayed     | 16:00Z–16:44Z                              | still `Scheduled / Delayed` past S, nothing actual                                                                                                                                           |
| L1.13 | delayed     | 16:45Z, 17:00Z                             | `actual_out` 16:45; then `En Route / Delayed`, `arrival_delay` 2700                                                                                                                          |
| L1.14 | late-delay  | 16:04Z / 16:05Z                            | `Scheduled`, `estimated_out` 16:00 past S; at S + 5 min a 30 minute delay is announced: 16:30                                                                                                |
| L1.15 | early       | 15:55Z, 17:05Z                             | pushes back 5 min early (`departure_delay` −300) and lands 20 min early                                                                                                                      |
| L1.16 | gate-change | 15:14Z / 15:15Z                            | departure gate changes at S − 45 min                                                                                                                                                         |
| L1.17 | gate-change | before / after half the flight             | arrival gate changes in the air                                                                                                                                                              |
| L1.18 | cancelled   | 13:59Z / 14:00Z                            | `Cancelled`, `cancelled: true` from S − 2 h; nothing actual ever after, even at 18:00Z                                                                                                       |
| L1.19 | diverted    | 16:56Z / 16:57Z                            | one record; then (off + 60% of the air time) two with the same `fa_flight_id`: the diversion's (first, to the nearest other airport, KSJC, `diverted: true`) and the original's (`Diverted`) |
| L1.20 | diverted    | after landing                              | the diversion's lands at the alternate; the original never does                                                                                                                              |
| L1.21 | runway-only | all of the above                           | `actual_out` and `actual_in` never set; `actual_off`, `actual_on` are                                                                                                                        |
| L1.22 | any         | S − 2 days − 1 min                         | not on `/flights/{ident}`; on `/schedules` with `fa_flight_id: null`                                                                                                                         |
| L1.23 | any         | in + 10 days                               | gone from `/flights/{ident}`                                                                                                                                                                 |
| L1.24 | overnight   | a long-haul over the date line (SFO → MEL) | arrives two local dates later; the instants are right in UTC                                                                                                                                 |

## 2. Invariants (every scenario, every minute, 50 seeds)

- I1 Status only moves forward along the graph: `Scheduled` →
  `Scheduled / Delayed` ⇄ `Scheduled` → `Taxiing / Left Gate` → `En Route /
  *` → `Landed / Taxiing` → `Arrived / Gate Arrival`; `Cancelled` and
  `Diverted` (the original record) from any state before landing, and
  nothing after them.
- I2 Once an `actual_*` is set it never changes, and later answers have it.
- I3 `actual_out` ≤ `actual_off` ≤ `actual_on` ≤ `actual_in`, and every
  `actual_*` ≤ `now` (nothing is known before it happens).
- I4 `estimated_off` = `actual_off` once off, `estimated_on` = `actual_on`
  once on.
- I5 `progress_percent` is 0 on the ground before off, 100 from on, between
  0 and 99 in the air, and never decreases.
- I6 In the last 10 minutes before on, `estimated_on` is within 2 minutes of
  `actual_on`; in cruise within the scenario's drift.
- I7 `departure_delay` and `arrival_delay` match the times they're from.
- I8 Determinism: the same seed, flight and `now` give the same JSON; a
  different seed can give another plan.
- I9 Rewinding: answering `now` = T, then T + 1 h, then T gives the first
  answer again.
- I10 Every record parses with the fields the backend reads
  (`backend/src/providers/aeroapi/schemas.ts`), in level 4.

## 3. HTTP

| ID  | what                                                                                                                                                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H1  | No `x-apikey` → 401 in AeroAPI's error shape (`title`, `reason`, `detail`, `status`)                                                                                |
| H2  | `/flights/{ident}` by designator (ICAO `UAL500`, IATA `UA500`), by `fa_flight_id`, by registration; newest first; `num_pages`, `links`                              |
| H3  | A codeshare designator (`ANZ9060`) answers with the operated flight, `ident` the operator's                                                                         |
| H4  | `end` past now + 2 days → 400 `INVALID_ARGUMENT` "time is too far in the future (limit: 2 days)"; `start` past 10 days back → 400                                   |
| H5  | `start`/`end` select by `scheduled_out`; with neither, now − 10 days to now + 2 days                                                                                |
| H6  | An ident with no flights → 200 `{ flights: [] , num_pages: 1 }`                                                                                                     |
| H6a | `/flights/{id}/track` with `include_surface_positions=true`: a point every 15 s while it taxis, out then in, none in the air; without it, none; an unknown id → 404 |
| H7  | `/schedules/{start}/{end}` by `airline` + `flight_number` (+ `include_codeshares`), by `origin` (+ `destination`); `fa_flight_id` only within 2 days                |
| H8  | `/schedules` pages: 15 a result set, `max_pages` caps them, `num_pages` = the sets returned, `links.next` when there are more                                       |
| H9  | `/schedules` past a year ahead or 3 months back → 400                                                                                                               |
| H11 | `/operators/{id}`, `/airports/{id}` from the catalogue; unknown → 404 in the error shape                                                                            |
| H12 | Any other path → 404                                                                                                                                                |
| H13 | `X-Mock-Now` sets the time; a bad one → 400; the backend's clock without it                                                                                         |
| H14 | `POST /api/aeroapi-mock/flights` makes a flight with a scenario, now-relative (`departInMinutes`) or absolute; it's found by number and id                          |
| H15 | `POST /api/aeroapi-mock/flights/{id}/events` adds a delay, cancellation, gate change or diversion; one after the plan has moved past it → 409                       |
| H16 | `POST /api/aeroapi-mock/faults` answers the next N matching calls with a status (429, 500) or a delay; then normal again                                            |
| H17 | `GET /api/aeroapi-mock/requests` lists the calls with their `now`; `GET /api/aeroapi-mock/flights/{id}` the plan, the announcements, what was served, transitions   |
| H18 | `GET /api/aeroapi-mock/flights?on=` lists a day with each flight's status; `POST /api/aeroapi-mock/reset` empties the schema, and the timetable comes back the same |

## 4. The mock data source (e2e)

`backend/test/aeroapi-mock-world.e2e-spec.ts` (level 3 is
`aeroapi-mock.e2e-spec.ts` and `aeroapi-mock-admin.e2e-spec.ts`): requests in the
mock data source (`X-Flights-Mode: mock`), its provider AeroAPI's adapter on the
mock in this process (`backend/src/providers/factories.ts`). Every step
moves the backend's clock a minute and runs the polls due (`startApp`'s
`poll`), then reads GraphQL.

| ID  | what                                                                                                                                                            |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | The mock data source is apart: live doesn't see its flights; its calls are at the backend's clock (the mock's request log)                                      |
| B2  | Search: `flightsByNumber` finds a mock flight on its date; a route search lists the day's flights                                                               |
| B3  | On time, saved, polled through: phase SCHEDULED → TAXIING (or the backend's names) → EN_ROUTE → LANDED → ARRIVED, each first seen at the poll after it happened |
| B4  | The changes the backend writes for it: gate assigned, left the gate, took off, landed, arrived, with the mock's times                                           |
| B5  | Delayed: the departure estimate moves at the polls after each announcement; the change says "delayed"                                                           |
| B6  | Cancelled: the flight goes CANCELLED and polling stops                                                                                                          |
| B7  | Diverted: the flight lands at the alternate, `arrival.timeZone` the alternate's, and the planned destination kept                                               |
| B8  | Spend: the ledger records each call at AeroAPI's prices in the mock data source, as it would against FlightAware, and none in live                              |
| B9  | A 429 from the mock (a fault) is a refused poll that the next poll recovers from                                                                                |
| B10 | Runway-only (never a gate time): LANDED, polled every 5 minutes for the hour after wheels on, the last poll at the hour, then polling stops                     |

## 5. Fidelity (local only)

`npm run cli -- mock-compare <captures dir>` (in `backend/`) reads the
captured trails (`audit_events.jsonl`, each `provider.call`'s raw body) and,
for each captured flight, makes a mock flight with the same schedule and
asks the mock at the same instants. It prints the two side by side and
flags:

- F1 a status in a different order, or a status FlightAware used that the
  mock never does;
- F2 a field set at a different stage (gates, baggage, `actual_*`);
- F3 the progress lag after take-off and the frozen `estimated_in`;
- F4 delays off by more than the scenario explains.

Nothing it reads or prints goes in the repo.

### What it found (2026-11-30, the four flights of 2026-11-28)

The first run flagged 17 differences; the model was changed for three of
them, and one is left:

- FlightAware estimates gate arrival from the real taxi time, not the
  timetable's: the mock called a flight landing 7 minutes early "En Route /
  Delayed". Now the estimate is the plan's taxi-in, give or take
  (`inEstimateError`).
- Gate arrival shows a minute or two after it happens (one flight was still
  "Landed / Taxiing" past its `actual_in`); gate out likewise. Now
  `outSeenAfter` and `inSeenAfter` hold them back (0 with jitter off).
- One flight never had a baggage belt. Now about 1 in 5 doesn't.
- Left: FlightAware's progress on a short flight jumps (45 → 56 → 80 in
  eleven minutes: by distance flown, not time). The mock's is by time.

## 6. Conformance (production data, not CI)

Level 2's invariants are what the mock assumes of FlightAware. They're
`invariants.ts`'s checks, which the mock's spec runs; `cli conformance`
(`conformance.ts`) runs the same ones over the live data source's AeroAPI
answers in `flight_observations`, a flight (leg and `fa_flight_id`) at a
time in the order they were asked. A flight that breaks one is an edge case
labelled by the invariant, found without anyone judging it.

    npm run cli -- conformance [--days 30] [--examples 5] [--json]   (in backend/)

It only reads: `DATABASE_URL` can be a read-only login to the server's
database, or it runs in the pod (`kubectl exec -n deplane deploy/deplane -- /nodejs/bin/node
dist/cli.js conformance`). What it prints is FlightAware's data: it stays out
of the repo, as level 5's does.

I7 isn't checked: the stored record is the parsed one
(`providers/aeroapi/schemas.ts`), which has no `departure_delay` or
`arrival_delay`.

### What it found (2026-12-02, 24 flights over 60 days)

Nine flights broke one, in three ways; none broke I1 or I2/I3:

- I4 (4 flights): FlightAware can keep an `estimated_off` that isn't the
  `actual_off` after take-off, one for hours. The mock always makes them
  equal.
- I5 (2 flights): progress went back a point near landing (98 → 97); and a
  record with status `result unknown`, progress 100 and no scheduled or
  actual times at all (FlightAware lost the flight), a status the mock never
  answers.
- I6 (4 flights): in the last 10 minutes the landing estimate was 3 to 5
  minutes out, not within 2.

## Not modelled (known gaps)

- A late inbound plane delaying the next leg: `inbound_fa_flight_id` links
  the rotation, but its delay doesn't carry over.
- `/flights/{id}/position`, `/flights/search`, `/history/*`: the backend
  doesn't call them.
- `/flights/{id}/track` has only the ground, on a made-up path that doesn't
  follow the airport's taxiways, and always has coverage.
- The diverted record's exact shape: not seen for real yet (docs/status.md,
  "Not verified without a real key").
- The rate limit: the backend's ledger keeps to it in the mock data source as in
  live; the mock itself never answers 429 unless a fault says so.
