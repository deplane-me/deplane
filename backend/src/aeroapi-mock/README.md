# The AeroAPI mock

A stand-in for FlightAware's AeroAPI inside the backend, so the app and the
backend can be tried and tested against flights that behave like real ones
(delays, gate changes, cancellations, diversions, FlightAware's own lags
and quirks) without spending, and at any time of day. It costs nothing and
touches nothing of the real world: live tracking is unaffected.

## Using it

Any request can ask for it with **`X-Flights-Mode: mock`**, as `preview` asks
for Preview. That's a data source of its own (`src/data-source.ts`): its saved flights,
polls, pushes and spend are the mock data source's, apart from Live's and
Preview's, like Preview's in the app's tables. Its provider is AeroAPI's real
adapter (`src/providers/aeroapi/`), so every answer is parsed, priced,
capped and ledgered exactly as FlightAware's would be; only the transport is
different: the call is answered in this process (`mock.service.ts`'s
`transport`), at the backend's clock.

The mock's own data is in a Postgres schema of its own, **`aeroapi_mock`**
(`aeroapi-mock.table.ts`, migration `drizzle/0008_aeroapi_mock.sql`): its
flights and their plans, the announcements, every answer it served and the
status transitions between them, its request log, airports' delays and
injected faults.

The flights: a timetable of about 25 lines (`catalog.ts`) flies every day
(some on set days), each day's scenario rolled from a fixed seed, so every
deployment has the same flights. Some lines always fly one scenario, so
there's always something to look at:

| Flight  | Route     | Always      |
| ------- | --------- | ----------- |
| UA 501  | LAX → SFO | gate-change |
| AA 2400 | DFW → ORD | cancelled   |
| DL 400  | ATL → LAX | delayed     |
| DL 1580 | BOS → SEA | diverted    |
| B6 615  | JFK → MCO | late-delay  |
| WN 1234 | DAL → HOU | early       |
| AS 300  | SEA → SFO | runway-only |

The scenarios (`scenarios.ts`, and `GET /api/aeroapi-mock/scenarios`) are
on-time, delayed, late-delay, early, gate-change, cancelled, diverted and
runway-only. How a flight goes from the timetable to the gate, and what
FlightAware shows when, is TEST-PLAN.md's "The timeline".

Gates are made up (a terminal's letter and a number), except at JFK, whose
terminals 1, 4, 5 and 8 hand out gates JFK really has (`JFK_GATES` in
`airports.ts`), so a mock JFK flight's gate is on the server's map of JFK
(docs/airport-layouts.md).

## The clock

The mock data source has a clock of its own (`clock.service.ts`, kept in
`aeroapi_mock.clock`), so a whole journey can be watched in minutes:
it can run faster than real time (up to 600×), be paused, or jump ahead.
Only forward: what the backend saw and pushed stays as it was, so going
back would contradict it; `resetMockWorld` starts it again.

Everything the backend does for the mock data source runs on it (`Clock.at(MOCK)`,
`src/clock.ts`): the mock's answers, polls and their plan, alerts and Live
Activity updates, spend and its caps, the audit trail. The job queue runs on
the real clock, so the mock data source's jobs are due when the real clock reaches
their time (`Clock.realAt`), and re-timed whenever the clock changes. Live
and Preview never leave the real clock.

Live Activities: iOS's own dates (`timestamp`, `stale-date`,
`dismissal-date`) are real; the flight's times in the content state are the
mock data source's, and the state carries `clock` (`{ real, world, speed }`, whole
seconds) so the widget counts down in real seconds to the real moment the
data source's time gets there.

Over GraphQL (any key; always the mock data source's):

| Field                                                                 | What                                                                                                    |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `mockClock`                                                           | Its time now, speed, and anchors (a client keeps the time itself between asks)                          |
| `setMockClock(speed, jumpTo, jumpMinutes)`                            | Speed 0 (paused) to 600, and/or a jump ahead; what came due runs at once                                |
| `startMockJourney(scenario, origin, destination, speed, leadMinutes)` | A flight leaving 2 h 50 from the mock's now, saved in the mock data source, and the clock going at 60×  |
| `resetMockWorld`                                                      | The mock data source's flights, saves, polls, pushes, spend and trail gone; the clock back on real time |
| `mockScenarios`                                                       | The scenarios a journey can fly                                                                         |

`backend/test/aeroapi-mock-timelapse.e2e-spec.ts` flies a delayed journey at
60× through the job queue, with an APNs stub: push-started Live Activity,
updates, alerts and the end, in under ten minutes of real time.

## The admin API

At `/api/aeroapi-mock`, with any `flights` key (`Authorization: Bearer …`),
left out of openapi.json. Each request is answered at the backend's clock,
or at `X-Mock-Now` (an ISO instant) when it sends one.

| Route                                | What                                                                                                                                                                                |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET aeroapi/…`                      | AeroAPI as the mock answers it: `aeroapi/flights/UA500`, `aeroapi/schedules/2026-12-01/2026-12-02?origin=KSFO`                                                                      |
| `GET flights?on=YYYY-MM-DD`          | A (UTC) day's flights, each with its scenario and status now                                                                                                                        |
| `POST flights`                       | A flight of your own: `{airline, number, origin, destination, departure \| departInMinutes, taxiOutMinutes, airMinutes, taxiInMinutes, scenario, jitter}`                           |
| `GET flights/{fa_flight_id}`         | Its plan, what really happens when, the announcements, its records now, what was served and the transitions                                                                         |
| `POST flights/{fa_flight_id}/events` | Something happens: `{kind: delay, minutes}`, `{kind: cancel}`, `{kind: gate_origin \| gate_destination, gate}`, `{kind: divert, to}`, at `at` (default now). 409 when it's too late |
| `POST airports/{code}/delays`        | An airport's delays: `{color, reason, delayMinutes, from, until}`                                                                                                                   |
| `POST faults`                        | The next `count` calls whose path has `match` answer `status` (429, 500…) or wait `delayMs`                                                                                         |
| `GET requests?limit=100`             | The AeroAPI calls it answered, with their `now`                                                                                                                                     |
| `GET transitions[?bad]`              | Every status change served; `bad` for those that broke the allowed order                                                                                                            |
| `GET scenarios`, `GET health`        | The scenarios; the flight count and its `now`                                                                                                                                       |
| `POST reset`                         | Empties the schema (the timetable is made again, the same)                                                                                                                          |

For example, a flight leaving in 20 minutes that will divert, to follow on
the phone in the mock data source:

```sh
curl -H "Authorization: Bearer $DEPLANE_API_KEY" -H 'content-type: application/json' \
  -d '{"airline":"UA","number":"9001","origin":"SFO","destination":"LAX","departInMinutes":20,"scenario":"diverted","jitter":true}' \
  "$DEPLANE_URL/api/aeroapi-mock/flights"
```

## The code

`catalog.ts`, `airports.ts`, `timetable.ts`: the mock's world (airports, airlines,
the timetable). `scenarios.ts`: a flight's plan. `lifecycle.ts`, `record.ts`:
the answer at an instant, pure. `flights.ts`: making flights. `aeroapi.ts`,
`answers.ts`, `reference.ts`: AeroAPI's endpoints. `store.ts`, `log.ts`: the
schema's queries. `mock.service.ts`, `admin.ts`, `mock.controller.ts`: the
transport and the admin API. `mock-world.ts`: what ProvidersModule takes.

## Testing

TEST-PLAN.md says what's checked and why, in six levels. Levels 1–2 are
the unit tests here (`lifecycle.spec.ts`, `invariants.spec.ts`, whose checks
are `invariants.ts`), 3–4 the
e2e tests `backend/test/aeroapi-mock.e2e-spec.ts` (AeroAPI over HTTP),
`aeroapi-mock-admin.e2e-spec.ts` (the admin API) and
`aeroapi-mock-world.e2e-spec.ts` (the mock data source). Level 5 compares the mock with
captured FlightAware answers kept outside the repo:
`npm run cli -- mock-compare <captures dir>`. Level 6 runs level 2's checks
over the real answers the database kept, read-only:
`npm run cli -- conformance` (`conformance.ts`).

## Taking it out

Everything is in this folder, but for:

- `backend/test/aeroapi-mock*.e2e-spec.ts` and `backend/test/support/aeroapi-mock.ts`;
- `MOCK` in `src/data-source.ts` (and `dataSourceFrom`'s accepting it, its spec);
- the mock data source's branch in `src/providers/factories.ts`, and `MOCK_WORLD`
  (`mock-world.ts`) in `src/providers/providers.module.ts`;
- `MockClockResolver` in `src/graphql/extras.resolvers.ts` and `AeroApiMockModule` in
  `src/graphql/features.ts`; `Clock`'s warps (`src/clock.ts`) can stay, unused;
- `mock-compare` and `conformance` in `src/cli.ts`, and the `flights` scope's description in
  `src/api-keys/api-key.ts`;
- the schema: a new migration with `DROP SCHEMA aeroapi_mock CASCADE` (the
  committed `0008_aeroapi_mock.sql` stays, as migrations do). The mock
  data source's rows in the app's tables (`data_source = 'mock'`) can be deleted with it.

`AeroApiClient`'s `Transport` parameter can stay: it's fetch by default.
