# Design

How the backend models flights, and why. It follows the review of niva's
flight tracking (Dale's earlier project), whose one early choice caused most
of its trouble: the `flights` row _was_ the provider's response, overwritten
in place, and history, notifications, polling and search were all built
around that overwrite. Here, what providers say is stored as facts, and the
current state is worked out from them.

## The data model

Reference data, keyed by ICAO (`backend/src/reference/reference.table.ts`):

- `airports`: ICAO the key, IATA and the FAA's LID as aliases, the IANA zone,
  coordinates. Seeded at startup from `backend/src/reference/data/airports.json`
  (8,223 airports with scheduled service or an IATA code, from OurAirports,
  public domain). OurAirports has no zone column, so each airport's zone was
  looked up from its coordinates when the file was built
  (`scripts/build-reference.ts`, tz-lookup), not asked of the provider at run
  time. An airport the seed lacks is fetched from the provider once and kept.
- `airlines`: ICAO the key; IATA is an alias and _not unique_ (`airlinesFor`
  returns every match, the seeded ones first). Seeded from the iPhone app's
  bundled list; an operator the seed lacks (a regional, say) is fetched once
  with `INSERT … ON CONFLICT DO NOTHING`, so two requests filling it don't
  fight.
- `aircraft`: registration and type, as providers name them. Type names come
  from a short table in code (`backend/src/reference/aircraft-types.ts`), as
  AeroAPI charges $0.10 a lookup for them.

The flights (`backend/src/flights/flights.table.ts`):

- `flight_legs`: one operated flight on one day. Its natural key is operating
  airline, number, origin and the _local_ departure date, never the scheduled
  time: airlines retime flights, and in niva a retime made a new row and left
  the user on the stale one. The API's id is that key
  (`UAL60-KSFO-2026-11-27`), the same before and after a flight is saved. A
  number flying several legs a day has a leg per origin (`leg_seq` orders
  them).
- `flight_designators`: the numbers a leg is sold under, its own and its
  codeshares, so a marketing number (AF 2390) finds the operated flight
  (DL 671).
- `provider_refs`: a provider's id for a leg (AeroAPI's `fa_flight_id`).
  AeroAPI only has one from about two days before; a flight saved further out
  gets its ref when the poller first sees it live.
- `flight_observations`: every provider answer about a leg, raw and
  normalized, appended and never updated.
- `flight_state`: the leg now, one row: our own phase (an enum, worked out
  from the times and flags, never the provider's status words, which are kept
  only as data), the planned destination and, apart, where it was diverted
  to, the twelve out/off/on/in times (scheduled, estimated, actual; an
  estimate stays null until the provider gives one), gates, terminals, belt,
  aircraft, the inbound leg, and a `version`.
- `flight_changes`: what changed, field by field, with a sentence each: the
  app's updates.
- `saved_flights` and `tracking`: which legs are saved, and when each is
  polled next. Apart from the flight data on purpose (below).
- `provider_calls`: every call to a provider, what it cost, why.
- `search_cache`, `flight_positions`: answers kept a while (a search 6
  hours; positions are no longer fetched, so only old ones are there).
- `preview_seeds`: the days each preview data source was seeded ("Data sources", below).
- `devices`, `live_activities`, `push_outbox`: the phones to push to, their
  Live Activities, and the pushes to send ("Pushes", below).

All but the reference tables have a `data_source` (live or preview) in their keys:
"Data sources", below.

Times are UTC instants; a local date or clock is only ever worked out in the
airport's zone (`backend/src/time.ts`). Delays aren't stored: they follow from
the times (the app works them out).

## The pipeline: observation, state, changes

Every provider answer goes the same way (`backend/src/flights/ingest.service.ts`),
in one transaction:

1. The observation is placed: its airports and airline stored (filled in when
   new), its local departure date worked out, so its id
   (`backend/src/flights/placement.service.ts`). It's matched to a leg by the
   provider's id, else by its key. A search result never creates a leg; adding,
   polling, and a tracked flight's aircraft do.
2. It's appended to `flight_observations`, raw and normalized.
3. The new state is worked out from the old one and the observation
   (`backend/src/flights/state.ts`, plain functions). A timetable entry only
   moves the schedule of a live state, so a search can't blank out live data.
   A gate, terminal or belt an answer leaves out keeps its last value
   (FlightAware drops them between answers; arrival's go with a diversion);
   times and flags are taken as given, as null means something there.
4. The state is written with `UPDATE … WHERE version = n`; if another writer
   got there first, the whole transaction retries.
5. A generic diff (`backend/src/flights/changes.ts`) compares the new state,
   projected to the API's field names, with what was last _reported_, and
   writes a `flight_changes` row per difference that passes its field's rule:
   an estimate is news only once it has moved 5 minutes from the last one
   reported (so small moves add up instead of being lost), an ordinary phase
   step isn't news (its time is), a cancellation or diversion is. One table of
   fields and rules, not a hand-written comparison per field: niva's had four
   "actual time" notifications comparing columns that didn't exist.

So the history is complete and replayable, and every update can say which
observation it came from. `departure.gateWas` and `gateChangedAt` are read
from the changes, not stored twice.

So are a flight's big shifts (`Flight.bigShifts`,
`backend/src/flights/shifts.ts`), what the app's page lists: a departure or
arrival time 15 minutes or more from the last one told as a shift, or from the
schedule before any was. Small moves add up however far apart they come, ones
that cancel out say nothing, and a delay still growing the same way within an
hour is one shift. Another gate, terminal, belt or aircraft type is one too,
and a cancellation or diversion; a value given for the first time isn't.
Nothing about who looked, or when, goes into it. Alerts go by the changes, not
the shifts.

## Providers

A provider is an interface (`backend/src/providers/provider.ts`) returning our
own observation type (`backend/src/providers/observation.ts`); nothing past
the adapter sees a provider's types. Two adapters:

- AeroAPI (`backend/src/providers/aeroapi/`): its answers are untrusted input,
  parsed by hand-written zod schemas of just the fields read
  (`backend/src/providers/aeroapi/schemas.ts`, from FlightAware's OpenAPI spec
  4.17.1, which isn't in this repo). A number near its day is
  `/flights/{ident}` over the UTC window that can be that local date anywhere,
  cut to what AeroAPI takes (10 days back, 2 ahead, by the clock: it refuses
  an `end` past 2 days with a 400), with the rest of a day running past that
  from the timetable; further out, or for a codeshare that has no live record
  of its own, the timetable (`/schedules`, whose `actual_ident` names the
  operated flight). A route is always the timetable: no state, gate or
  provider id. Opening or saving a flight that's only a timetable entry, on a
  day `/flights` covers, looks it up by number once (a search, cached as
  searches are), so its page and what's saved are the live record; the list
  itself stays one `/schedules` call.
- The fake (`backend/src/providers/fake/`): the same flights every day at fixed
  local times, worked out from the clock, revealing what AeroAPI would when it
  would (the timetable only until 48 hours out, then live data and an id, the
  aircraft a day before, a gate 3 hours before), with a delay, a gate change, a
  diversion, a cancellation, codeshares and a two-leg number. It goes through
  the ledger at AeroAPI's prices, so budgets and the status page work the same.

FlightAware is the main provider, not the only one there will be, so its name
stays where the thing really is FlightAware's: its adapter and the AeroAPI
mock, Settings' FlightAware key (`flightAwareSettings`, `setFlightAwareKey`,
`testFlightAwareKey` and what they say), and errors it returned. The roles
are generic: flight data, spend and spend caps (`spendCaps`,
`setSpendCaps`), polls and calls. Where a client has to name the provider in
a generic place ("FlightAware key refused", the Overview's Flight data card),
it shows the name the API gives (`backend/src/providers/about.ts`, each
adapter's own `about.ts`): `FlightDataProvider { id name madeUp }`, as
`usage.flightData`, each `ProviderCall.flightData`, `serverInfo.flightData`
(live's provider) and `serverInfo.realFlightData` (the real one a key turns
on, for "made up until you add a FlightAware key"). Some names stay from
before: the `AEROAPI_*_CAP_USD` variables hold every provider's caps, and
`FlightAwareSettings`' caps and provider are served, deprecated.

Every call goes through the ledger (`backend/src/providers/usage/ledger.ts`):
the month's spend against the cap for the call's purpose (tracking may use all
of it, anything else stops at the search share), the trailing hour's and 24
hours' against `AEROAPI_HOURLY_CAP_USD` and `AEROAPI_DAILY_CAP_USD` (every
purpose alike, so a bug or a runaway loop can't spend the month in minutes;
0 turns one off), the per-minute limit as a sliding window over
`provider_calls` (so two pods share one limit; an interactive call waits up to
4 seconds, the poller 20, then RATE_LIMITED), a pending row at the most it
could cost before the call, settled after. Pending rows count at that
estimate, so a call in flight, or one a dead pod never settled, is spent. The
rules are plain functions (`backend/src/providers/usage/budget.ts`).

The checks and the pending row's insert are one transaction holding a
Postgres advisory lock on the provider (`pg_advisory_xact_lock`), so two calls
on any pods can't both pass a check before either is recorded. A wait for the
rate limit happens outside the lock, then everything is checked again.

Past the month's cap the error is BUDGET_EXHAUSTED; past the hour's or day's
it's BUDGET_EXHAUSTED too ("This hour's flight data budget is used up…"), with
no new code for the app, and it says when the window has room. A failed call
is recorded unbilled; a refused one isn't recorded. When the provider says
no, whatever was stored is the answer. `usage.exhausted` means the month only;
`hourSpentUsd` and `daySpentUsd` show the short windows.

Where the spend goes is read from the same rows, by GROUP BYs in
`backend/src/providers/usage/spend.service.ts` (and never a provider call):
`usage.byPurpose`, `byEndpoint`, `byFlight` (one row per leg, joined to the
leg for its id, number and airports; the calls on no leg as one row,
`noFlight`; the legs since removed keep their calls, together as one more
row) and `byDay` (bucketed by the local
day in an IANA zone the app passes, UTC by default, every day there). Each
starts at the month's UTC start, as `spentUsd` does, unless given `since`. A
refused call has no `provider_calls` row, so `usage.refusals` reads the audit
trail's `provider.refused` events and tells the window from the ledger's
sentence (`backend/src/providers/usage/breakdown.ts`, from the ledger's own
`REFUSAL_MESSAGES` in `backend/src/providers/usage/budget.ts`): RATE_LIMITED, HOUR_CAP, DAY_CAP, MONTH_CAP,
SEARCH_SHARE, MEMBER_CAP, or ERROR with the error's code. `projectedMonthUsd` is linear: the month-to-date spend over the
time the month has run (at least an hour, so its first minutes don't project
hundreds of dollars), times the month's length. The hourly and daily caps are
rolling, so `hourFreesAt` and `dayFreesAt` say when the oldest call in the
window that cost anything leaves it (null when none did); the month's starts
over at `monthResetsAt`.

What the caps are, and aren't: estimates from the published price list,
counted from this backend's own `provider_calls`, so they cover only calls
made through this backend and its database, not FlightAware's bill, another
copy or the same key used elsewhere. A new database starts at nothing spent.
So FlightAware's own host is refused under tests and CI (at startup, and by
the client before every call: `backend/src/providers/aeroapi/guard.ts`), and
outside production it needs `AEROAPI_ALLOW_LOCAL=1`; the tests run AeroAPI
against a local stub.

## Polling

Each saved leg's next poll is a job (see "Background work" below): planning
a poll writes `tracking.next_poll_at` and its reason, the record the audit
trail and the API read, and, in the same transaction, the leg's `poll-leg`
job, due then, replacing the one it had. When the job runs
(`backend/src/flights/poller.service.ts`) it claims the row only if the row
says it's due, leasing it for 3 minutes by moving `next_poll_at` on, so a
job that wakes early, or a leg a pod on older code polled, is put back to
the row's time instead of polled. After a poll, `nextPoll`
(`backend/src/flights/polling.ts`) plans the next from the phase and the
times as that poll found them, read through the schedule table
(`backend/src/flights/poll-schedule.ts`); docs/server.md has the table and what
a flight costs. Airports' conditions (their delays, AeroAPI's
`/airports/{id}/delays`) are no longer fetched: no screen of the iPhone app
showed them since its #49, so they were switched off, then removed.

Polls are the only way a flight's state is asked for. Reads (`myFlights`,
`flight`, `position`) answer from what's stored; only
`addFlight` (its first lookup) and the two searches, whose answers are kept 6
hours, ask the provider on a request. The `read-paid` audit check flags a
call for a flight's state or a position made outside a poll.

A refused poll is put off
(6 hours after the month's budget, 2 minutes after the rate limit, 10 after
the provider failing). After the hourly or daily cap it's put off until that
window has room for the call, as the ledger works it out, and at least 5
minutes, so it's neither dropped nor retried in a loop.

A leg is tracked while anything has it saved: saving inserts the
`saved_flights` row and the `tracking` row; unsaving deletes the first, and the
second only if no `saved_flights` row is left for the leg. The leg and its
history stay.

The inbound plane, AeroAPI's `inbound_fa_flight_id`, which niva threw away, is
the best early sign of a delay. From 6 hours before departure the poller
fetches the aircraft's day once (`/flights/{registration}`: the inbound flight
and its earlier legs, stored as legs), links the inbound leg, and refreshes it
at each poll until it's in.

## Background work

Polls, pushes and the minute's chores are Graphile Worker jobs
(`backend/src/jobs/`), a job queue kept in this Postgres: no Redis, nothing
else to run, so a self-hosted copy needs only its database. It replaced
in-process timers that scanned `tracking` and `push_outbox` with
`FOR UPDATE SKIP LOCKED`: during a rollout (one replica, `maxSurge: 1`) the
old pod and the new both ran them, and on 2026-11-28 both polled the same
two flights within a second. Graphile hands each job to one worker, and its
job keys fit a poll re-planned at every poll.

- **The jobs** (`backend/src/jobs/jobs.ts`). `poll-leg`, one per saved leg,
  keyed `poll:<data source>:<leg id>` and replaced whenever the poll is planned
  again, due at the planned poll, in a `polls` queue so polls run one at a
  time, as the single poller did; taken off when the leg is finished or
  unsaved. `send-push`, one per outbox row, keyed `push:<id>`. Both are
  written with `graphile_worker.add_job` through the caller's transaction,
  so a poll's plan and its job, or a push and its job, commit together. The
  tables stay the record: a job wakes a worker, and the row's claim says
  whether there's work. Four cron jobs, once a minute across all pods:
  `start-window` (Live Activities due to start), `redraw-activities` (those
  on flights in the air with nothing sent for 10 minutes: "Pushes"),
  `checkin-reminders` (the day-before alerts: "Pushes") and `tidy`. Daily,
  `flightaware-retention` and `check-airport-layouts`, which queues an
  airport's `refresh-airport-layout` ("Airport layouts", below).
- **The worker** (`backend/src/jobs/worker.service.ts`). Every pod migrates
  Graphile's schema (`graphile_worker`, its own, made at startup by the
  database's owner) before serving, because every pod writes jobs. Where
  `POLLER=on`, a worker runs in the process: two jobs at once, looking every
  `POLL_EVERY_SECONDS` for jobs come due and told at once of new ones
  (LISTEN/NOTIFY). It goes by the app's clock (`useNodeTime`), and skips
  prepared statements, so a transaction-mode pooler works. On SIGTERM it
  stops taking jobs and lets the running ones finish before the database
  closes (`beforeApplicationShutdown`), so a rollout hands the queue over.
- **The tidy** makes sure every tracked leg with a next poll and every
  pending push has its job (the switch from timers, and rows a pod on older
  code planned mid-rollout), frees the jobs of a worker that has held one
  over 10 minutes (a pod killed mid-job; Graphile alone would wait 4 hours),
  and runs the sweeps: the search cache, outbox rows done a week, the audit
  trail past its retention.
- **Tests** don't wait on time: `startApp`'s `poll` and `send` run the due
  jobs once (`JobWorker.runDue`, Graphile's `runOnce`) with Node's time set
  to the test's clock, and `backend/test/jobs.e2e-spec.ts` runs two whole
  workers against one database and finds each poll run once. `runDue` goes
  again while a job is due and free: Graphile marks a job complete without
  waiting, so a run's next look can find the `polls` queue still locked by
  the job it just did, and stop. PGlite is one session, and its socket
  server queues each protocol message on its own, so the tests' database
  (`backend/test/support/database.ts`) lets one connection's query through
  whole before another's: Graphile's runs beside the app's otherwise swap
  each other's unnamed statements.
- **Two Graphile edges.** A leg's job is taken off only when no worker holds
  it (`unschedulePoll`): `remove_job` deletes a job locked over 4 hours ago
  by the database's clock, and the tests' clock is days behind it, and a job
  deleted while it runs leaves its queue locked for good. The one running
  finishes and goes. And the worker's own pool is separate from the app's,
  a few connections more.
- **Switching over.** The first deploy runs the old pod (timers) and the new
  (jobs) side by side for a moment. Both claim the same rows the same way
  (the tracking row's lease, the outbox row's conditional update), so they
  still never poll or send the same thing twice; the new pod's startup
  writes a job for every row planned before. **Rolling back** to the timers
  needs nothing: they ignore the `graphile_worker` schema, which can stay
  (`drop schema graphile_worker cascade` to tidy it), and a later deploy of
  jobs again gives every row its job at startup.
- **Not a job: the uptime heartbeat** (`backend/src/uptime/`, docs/server.md
  "Uptime"). It's a timer in every process, `POLLER` or not, a few seconds
  into each minute, and once as the app starts: it says the process is
  running, so it can't wait behind a queue a busy or stuck worker holds. Each
  is one short transaction: the latest row of `uptime_runs` locked `FOR
  UPDATE`, then its `last_beat` moved on a minute, or (a minute or more
  missed) a new run inserted `ON CONFLICT DO NOTHING`, so pods beating
  together note a minute once and start one run. The rules are plain
  functions (`uptime.ts`: a heartbeat's effect, the gaps, the 30 days in any
  zone, retention), and the summary is worked out on each ask from the few
  rows: runs and gaps are intervals, so the days fall wherever the zone asked
  for puts midnight, a quarter-hour zone included. Tests beat by hand on
  their clock (`UptimeService.beat`), and `backend/test/uptime.e2e-spec.ts`
  restarts the app over a gap.

## Airport layouts

An airport's terminals and gates come from OpenStreetMap, not FlightAware
(docs/airport-layouts.md is the whole of it; `backend/src/airport-layouts/`).
They change rarely and are the same for everyone, so they're server-wide
reference data like `airports`: one `airport_layouts` row per airport, no
data source. Each server fetches its own from Overpass in a job
(`refresh-airport-layout`, keyed `layout:<icao>` and replaced, so pods
starting together queue one) by `LayoutQueue`
(`backend/src/airport-layouts/layout-queue.service.ts`), for the built-in list
and every airport a saved flight uses: on saving, at each poll, at a
worker's start and by a daily cron (`check-airport-layouts`, which takes in
the flights saved before), for an airport with no layout, one 30 days old or
one fetched before layouts had a street side, not queued in the last day
(`airport_layout_requests`). The airports flights bring in are capped at `AIRPORT_LAYOUTS_PER_DAY` in any 24 hours, counted from
those requests, so a public Preview Server can't flood Overpass. Each fetch
goes 3 minutes after the last in their own queue (`airport-layouts`), so they
reach the shared Overpass one at a time; a failure keeps what's stored. A
fetched layout is judged by a pure function (`verdict.ts`: 10 gates, 70% in a
terminal, a terminal with gates) and served only while it passes; one that
doesn't is kept, with why, so it waits 30 days like any other, and one that
fails after passing stops being served. A read never fetches. How well real
flights match is counted in the ingest's transaction (`MatchCounter`: each
gate or terminal once per value per leg, its outcome, and for a miss its
shape, never the value), so a matcher change is judged on counts and on a
census of every stored layout (`cli layouts matches`, `census --against`),
not by guessing. Which terminal areas have gates (`hasGates`) and
which of them a flight's terminal names (`terminalPlace`) are worked out when
answering, so a change to those rules needs no refetch.

Before FlightAware gives a flight's terminal, `usualTerminal` says the one its
number usually uses (`backend/src/flights/usual-terminal.ts`, a pure function
over its recent legs: the most common among those between the same airports,
two at least, a tie to the most recent), and `likelyTerminalPlace` finds it
on the layout as `terminalPlace` would. It costs a provider call, so it's
decided once per saved leg, on saving (and for a leg saved before decisions
were made on saving, when a worker starts: every leg still polled with no
row, `undecidedLegs` across data sources, the looks queued a minute apart;
else at its next poll): one look while it leaves more than 6 hours out and
an end has no terminal yet. The decision and why go in `usual_terminals` and the trail
(`usual.decided`) in one transaction, with the look's job (`usual-terminal`,
keyed by the leg, in the polls queue so it never races a poll for the rate
limit, 3 tries): one page of `/flights/{ident}` for the last 10 days, through
the ledger as `track`. The row stays as the record that it was done, so it's
never looked for again; the terminals it found are FlightAware's, cleared at
25 days or when the flight isn't polled any more. They're shown only while
the real terminal isn't known, as their own fields, so an app that doesn't
know them never takes a guess for the real thing. In a preview data source
the fake answers the look from its templates, which fly the same terminals
every day, for nothing.

The normalizer is a pure function from Overpass's JSON to the stored
layout, and the gate matcher a pure function from a layout and a gate's
name to a place, both unit tested on made-up layouts. Keeping the whole
reshaping in code, with no hand corrections, is how a server meets the
ODbL's share-alike: the code is the method of making the layout. The flight's
gate (FlightAware's) is joined when answering
(`backend/src/graphql/layout-views.ts`), never stored, so the table needs no
retention step. A layout is large (a few hundred KB of JSON) and changes
monthly, so each pod keeps the row it read for 5 minutes rather than reading
it per flight; a pod that didn't fetch it sees a new one within that. The layout is
served on `Airport.layout`, the gate's match on `Departure.gatePlace` and
`Arrival.gatePlace`, and the terminal's on `terminalPlace` beside them (the
airline's terminal by name or number, else the matched gate's:
`backend/src/airport-layouts/terminals.ts`), all nested under fields a
Preview Server answers, so a phone gets them there too.

## Pushes

Alerts and Live Activity updates go through APNs, from what the poller
already sees: no extra provider calls, and nothing about the polling or the
caps changes. The contract with the app (names, payloads, when each is sent)
is PUSH-CONTRACT.md, kept with the app as CONTRACT.md is; the code is
`backend/src/push/`.

**The tables** (`backend/src/push/push.table.ts`). `devices`: a phone by the
id the app made, its data source, its APNs environment, its alert and push-to-start
tokens and its two switches. A device is in one data source, the one it last
registered in; moving it drops what it had in the other. `live_activities`:
at most one row per flight per device, ever, which is how a flight is started
once per device; it holds the activity's update token (once the app reports
it), the content state last sent, and when and why it ended. `push_outbox`:
every push to send, with its token, headers and payload.

**Written with the state.** The ingest (`ingest.service.ts`) calls the planner
(`backend/src/push/planner.service.ts`) inside the transaction that writes the
new state and its `flight_changes`: one alert if any change is news
(`backend/src/push/alerts.ts`), and each open Live Activity brought up to date
or ended (`backend/src/push/activity.ts`). Taking a flight off does the same
in the untracking transaction. So a crash can't leave a change without its
push, or a push for a change that rolled back, and a version conflict's retry
rewrites both. Only saved legs push, and only to devices in the leg's data source;
a preview device never hears about live flights.

**The worker** (`backend/src/push/sender.service.ts`, each row sent by
`backend/src/push/send.service.ts`): each outbox row is written with its
`send-push` job, in the same transaction, so it goes at once. The job claims
the row if it's still pending and due, leasing it for 2 minutes (as a poll
claims its leg), sends it, and marks it sent, dropped (the token is
gone: 410, `BadDeviceToken`, `Unregistered`, `ExpiredToken`; the token is
cleared where it's still held), or failed. A 429, a 5xx, no answer or a stale
provider token is retried after 30 seconds, 1, 2, 4 minutes and on, at most
an hour apart, 8 tries in all: this code's backoff, the row's job scheduled
again for the retry, not Graphile's retries, which only catch a send that
threw (the database gone, say; 5 tries). A permanent refusal is never
retried. A restart loses nothing: an unsent row is still pending with its
job, and a claimed one is taken again when its lease is up. The one
way to send twice is a crash between APNs taking a push and the row being
marked sent; APNs has no idempotency key to prevent that. A newer update or
end for an activity supersedes one still waiting, so a retry can't land an
old state after a new one (and each carries a `timestamp`). Done rows are
kept a week.

**Live Activities.** The content state is worked out from the stored state
alone (`contentStateOf`), every time in whole seconds. An update goes after
every ingest of the flight: priority 10 when it differs from the last sent
(`observedAt` aside) in a phase, gate, terminal, belt or diversion or a move
of 5 minutes, else 5. Its `stale-date` is the flight's next poll and 15
minutes (while the flight is on its way, off the gate or in the air and not
down, no later than 15 minutes after the push: below): as stored (`tracking.next_poll_at`) for a start or a token reported
between polls, and, after a poll's ingest, the plan that poll stores next
(`polling.ts`, the poller's own rule, from the state just written), so an update has to go
even when nothing changed (in cruise most polls change nothing), or the
phone would show current data as stale; that quiet one carries only the new
`observedAt` and `stale-date`, and a newer update replaces one still waiting,
so the outbox stays small. A token reported for an activity sends the state
only if it differs from the last sent. The state carries the flight's
connection (`backend/src/push/connection.ts`, the app's own rule): of the
saved flights in its data source leaving from where it lands, saved by the
same user for the same traveller (their own, or the same friend), the earliest
not cancelled and scheduled to leave after its best arrival and within 24
hours, with a verdict from the minutes between (AT_RISK under the usual
minimum for the airport, TIGHT up to 30 over it, SAFE from there:
docs/connections.md; the app's walk time is unknown here), or STOP when it has the
same airline and number, the same flight going on. The next flight is
another leg, so its changes reach this activity from that leg's side: its
ingest, its save and its removal each look at the open activities of the
flights landing where it leaves (`activitiesConnectingTo`) and send any whose
state now differs, as a reported token does, with their own stale-date; a
connection coming or going, or changing flight, gate, terminal, verdict or a
time by 5 minutes, is priority 10. Stored state only: no provider call. It ends at the gate, down an hour with
still no gate time (some flights never get one: the poll at that hour ends it
though it changed nothing, and stops the polling, which ends it too if that
poll found nothing; from then the API and the activity's last state give only
its runway times, `timesToShow` in `backend/src/flights/phase.ts`, so no client
shows it as still expected at the gate), cancelled, or when the flight is taken off; an activity with no token yet is marked ended and the end goes
when the app reports one. Push-to-start (`backend/src/push/starter.service.ts`)
runs every minute of its own (the `start-window` cron job), because a flight can enter the 3-hour window
between polls; it reads only stored state, never a provider. It also runs when
a flight is saved and when a device registers, so a flight saved inside the
window starts at once.

**Redrawn in the air.** The widget works its progress bar out from the clock,
and iOS runs the widget only when it draws the activity: a push, or the
activity going stale. In cruise the polls can be hours apart, so with nothing
sent the bar would stand still where the last poll left it. The
`redraw-activities` cron job (`backend/src/push/redraw.service.ts`, every
minute, like the start window) looks at the open activities, with a token, on
flights off the gate or in the air and not down, and sends any that has had
nothing queued to it (a start, update or redraw:
`backend/src/push/in-the-air.ts`, `redrawDue`) for 10 minutes its state
again (the planner's `sync`, as after a poll): a `redraw` outbox row, an
update payload with the same content state, a new `timestamp` and
`stale-date`, at priority 5. Apple says each ActivityKit push wakes the widget
extension to render the activity, and the update's `ActivityContent` differs
anyway (its stale date moves), so the same state is drawn again; priority 5
doesn't count against the activity's push budget, so redraws never hold back
an urgent update. One whose state differs from the last sent is synced as a
reported token is instead. Stored state only, no provider call: a redraw costs
nothing. While a flight's on its way every update's `stale-date` is at most
15 minutes after it's sent (activity.ts, `staleDateFor`), so a lost or
delayed redraw still gets it drawn once. A poll's update puts the next redraw
off 10 minutes; nothing goes before it leaves the gate or once it's down.

**Check-in reminders.** Five minutes before check-in opens, a day before a
saved flight is booked to leave, its saver's devices get one alert: `UA 60 ·
SFO to MEL`, `Check-in opens in 5 minutes. Departs 10:30 PM, in 24 hours.`
(`backend/src/push/checkin.ts`), or `Check-in is open.` for one saved after
that. AeroAPI doesn't say when an airline opens check-in, so it goes by the
schedule (the gate's, else the runway's), whatever the airline: due from 24
hours 5 minutes before it until 3 hours before, when the Live Activity starts and says
the rest. A delay doesn't move it: the airline's check-in goes by the
schedule too. The `checkin-reminders` cron job
(`backend/src/push/checkin.service.ts`, every minute, like the start window)
reads the saved flights still scheduled from stored state, never a provider,
and writes a `checkin` outbox row for each device of the saver's that takes
alerts and hasn't had one for the flight. That row is the record: it's kept
a week, and the window closes long before. A flight saved inside the window
gets its reminder within the minute. Only the user's own travel: not a
flight tracked for a friend, nor a followed one. The `checkin-reminder`
audit check holds it to once per flight per device, inside the window.

**Where pushes go** (`PUSH`, `backend/src/push/mode.ts`). Apple delivers to
an app only what's signed with a key of the team that signed it, so the App
Store app only takes pushes signed with Dale's key, wherever its backend
runs. `ApnsService` (`backend/src/push/apns.service.ts`) is the one seam:
`send` answers an `ApnsOutcome` (sent; or a status, a reason, whether the
token is gone, whether to retry) whichever of three ways it goes:

- `apns`: straight to Apple with this server's own key (`APNS_KEY`,
  `APNS_KEY_ID`, `APNS_TEAM_ID`). The author's own server's, and anyone's who signs their
  own build.
- `relay`: POSTed to the push relay at `PUSH_RELAY_URL`, Deplane's own when
  it's unset (`backend/src/push/relay-client.ts`), which holds the key, sends it to
  Apple and answers what Apple said in the same shape, so the outbox's retries
  and drops don't change. No answer from the relay is no answer from Apple: a
  retry. Deplane's own relay (`OUR_PUSH_RELAY_URL`) is the one the App Store
  app needs, at `https://relay.deplane.me`: with no key and no `PUSH`, pushes
  go there, so a server with nothing set reaches the App Store app (a Preview
  Server with nothing set stays `off`). Every request is signed with this
  server's own Ed25519 key (`backend/src/push/identity.service.ts`, the
  `push_identity` table), and the tokens it sends are the relay's handles,
  which the app got for this server's key (docs/PUSH-CONTRACT.md): the
  server never sees a raw token, and can't use another server's handles.
- `off`: no client. Nothing is written to the outbox and nothing is sent,
  and the mutations still answer.

Unset, it's `apns` with a key, else `relay` with a relay URL, else `off`, so
a deployment from before `PUSH` behaves as it did. `env.ts` refuses `apns`
without the key and `relay` without the URL. `pushSettings` says which it is,
and in `relay` mode reads the relay's `/health` (reachable, and whether it
serves `APNS_TOPIC`); the web UI's Settings shows it. In both `apns` and
`relay` the seam adds this server's id as `server` beside `aps`
(`withServer`) before the push leaves: the relay never adds to or changes a
payload.

Each device is for one app: `APNS_TOPIC`, or another of the team's in
`APNS_TOPICS` that it registered (`devices.topic`). Every push planned for
it carries that app's topic (`ApnsService.topicFor`); the seam refuses one
for an app no longer listed, so its rows fail with why.

**The push relay** (relay/README.md): its own deployable in `relay/`, on
Node's `http`, `http2` and `crypto` and nothing else, importing nothing from
the backend or the frontend. Public, with no accounts, so its API is four
routes: `GET /health`, `POST /v1/handles` (the app swaps a device token for a
handle bound to one server), `POST /v1/push` (one push to a handle, as given)
and `POST /v1/test` (a fixed alert). Pushes are alerts, Live Activity updates and
silent `background` refreshes (priority 5). It keeps nothing: a handle is the
token, its environment, the app and the server's public key, sealed with
AES-256-GCM under the relay's key, and a server is the Ed25519 key it signs
its requests with, so checking a push needs no table. What it takes is narrow:
handles only from the server they name (raw tokens only with the temporary
`ALLOW_RAW_TOKENS`), only its own topics (`RELAY_TOPICS`), well-formed pushes
of Apple's sizes, at rates in memory per client address, per server and per
device token. It logs one line a send, the token as its first 8 characters,
never the payload.

**APNs** (`packages/apns/src/apns.ts`, the workspace package `@deplane/apns`
both `apns` mode and the relay send with): Node's own `http2` and `crypto`,
no dependency. One HTTP/2 session per host, kept open; a provider token (an
ES256 JWT from the .p8 key) signed afresh every 50 minutes, or when APNs says
it's stale. Tokens are logged as their first 8 characters. Under tests and CI
Apple's hosts are refused, at startup (`env.ts`, the relay's `config.ts`) and
before every send (the client's `refuseApple`, which its callers set), and so
is Deplane's own relay; the tests use a local HTTP/2 stub of APNs
(`packages/apns/src/stub.ts`) and a stand-in for the relay
(`backend/test/support/relay-stub.ts`).

**The offline copy** (EVENTS-CONTRACT.md, beside this). Every payload goes
with this server's id as `server`, beside `aps`: ApnsService adds it as it
sends (`backend/src/server/server-id.service.ts` reads the id), so the
outbox's rows don't carry it. And an ingest that records any change to a
saved flight writes a silent refresh (`backend/src/push/refresh.ts`,
`apns-push-type: background`, priority 5) for each notified device in its
data source with a token, beside its alert, in the same transaction
(`backend/src/push/refresh-planner.service.ts`, called by the alert
planner): none while one is still unsent to the device, and one held, its
row's `next_attempt_at` and its job both set later, until 10 minutes after
the last sent. The 10 minutes are the data source's, as the outbox's times are.

`testNotification` answers how the test went (`TestNotificationResult`:
`sent`, or APNs' reason), as `sendTestNotifications` does for each phone; only
a test that can't be tried (pushes off, no such device, no token) is an error.

## The audit trail

So that afterwards (the morning after a flight, say) someone, a person or a
Claude session with the API key, can tell exactly what the backend knew,
decided and sent about a flight, in order, and why, and whether any of it was
wrong, without the database. Logs and traces rotate; this doesn't, within its
retention. The code is `backend/src/audit/`; reading it is `npm run audit`
(`scripts/audit.ts`).

**One table, append-only** (`backend/src/audit/audit.table.ts`,
`audit_events`): a row per thing that happened, with its data source, time, kind,
leg, flight id, device, the id of the API key whose request it happened in
(null for a poll, a job or a request with no key; the ledger's rows carry it
too), a correlation id shared by everything one poll or one
request did, the OpenTelemetry trace id when tracing is on, the event that
caused it, links by id to the ledger's row (`provider_calls`), the observation
and the outbox row (not copies of them), a one-line summary and a JSON detail.
The kinds (`backend/src/audit/events.ts`):

- `poll.started` (when it was due, by which rule, how late), `poll.finished`
  (ok, not found, refused by the budget or rate limit, failed, its calls and
  their cost), `poll.skipped`, `poll.planned` (the next poll and the rule,
  the schedule table's version and band, with the inputs it was worked out
  from, so a check can work it out again);
- `usual.decided` (whether a saved leg gets its one look for its usual
  terminals, and why or why not), `usual.looked` (what it found, from how
  many legs, its call and cost; or what the try threw);
- `provider.call` (endpoint, purpose, the flight's ident or the airport's
  ICAO code it asked about, HTTP status, result sets, cost,
  duration, and for a tracked flight's `/flights` or `/schedules` call the
  answer's body as it came, before parsing, bounded to 48 kB),
  `provider.refused` (refused by a cap or the rate limit before going out);
- `ingest`: the state before and after (the fields changes are told in, and a
  few more), every field that differs, which were reported as changes and
  which held back, the observation as read, "unchanged" when nothing moved;
- `push.queued` (each outbox row as it will be sent, tokens as 8 characters,
  priority, collapse id, stale or dismissal date, the news or the changed
  fields behind it, what it superseded) and `push.skipped` (a push decided
  against, and why: APNs not configured, not saved, nothing news, no device,
  a switch off, no token yet);
- `apns.attempt` (status, reason, the apns-id it went with, the try, what
  became of the row) and `token.dropped`;
- `device.registered` / `device.removed`, `device.taken_over` (the same
  user's other key took a device over: the phone paired again; docs/api.md,
  "Devices and their keys"), `activity.started`,
  `activity.registered`, `activity.ended`, `flight.saved` / `flight.removed`
  (by its last user) / `flight.unsaved` (by a user while another still has
  it), `push.test`;
- `pairing.created`, `pairing.redeemed` (the key's id), `pairing.refused`
  (why: unknown, expired, used, malformed, rate limited; the phone hears
  only INVALID_CODE) and `pairing.revoked`: never the code or a key;
- `trial.started` (a trial server's: the new user's id and the key's), never
  the key or the address it was started from;
- `user.removed` and `user.renamed` (the People page, or `cli users`), and
  `cli users`' own: `user.owner_changed` (a member made the owner),
  `user.merged` (a member folded into the owner: the keys and counts moved),
  `user.disabled` and `user.enabled` (docs/server.md, "Who owns this server");
- `settings.changed`: Settings changed the FlightAware key (its last 4
  only) or the caps (before and after), `backend/src/providers/settings/`;
  `settings.key_tested`: Test Key's outcome (the call itself is its
  `provider.call`, at $0);
- `client.*`: what the phone reports it saw (`reportClientEvents`,
  AUDIT-CONTRACT.md beside PUSH-CONTRACT.md).

**Written in the transaction it's about.** Each part writes through one
recorder (`backend/src/audit/recorders.ts`: the ledger's calls, polling,
ingests, push decisions, delivery). An ingest's event and its push decisions
are written in the ingest's transaction (`backend/src/flights/after-ingest.service.ts`),
so a rolled-back write leaves no trail and a version conflict's retry writes
it once; the ingest event's id is what each push decision names as its cause.
The scope (`backend/src/audit/scope.ts`) is AsyncLocalStorage: a poll, a
GraphQL request (an interceptor) or a send opens one, so the ledger deep in a
provider adapter knows which poll its call belongs to without being passed it.
A send runs in the correlation of the decision that queued it. Outside a
transaction a write that fails is logged and dropped: the trail never stops a
poll.

**Read back** (`backend/src/audit/audit.service.ts`, `backend/src/graphql/audit.resolver.ts`):
`auditTimeline(flight)` (a flight's id, or its number on a date or any) and
`auditWindow(since, until)` (every flight and device), in the request's data source,
with the device events beside them and each device's registration as the
timeline began; raw bodies only with `includeRaw`. Both run the checks
(`backend/src/audit/checks/`): plain functions over the events, each a rule
from PUSH-CONTRACT.md, CONTRACT.md or the code it checks (`auditChecks` lists
them), finding things certain (the trail shows something wrong) or worth a
look (odd, often the provider's doing). They read only events, so the same
functions run over a trail doctored in a test.

**Summed up** for a status page (`backend/src/audit/activity.service.ts`,
`backend/src/graphql/activity.resolver.ts`): `dailyActivity(days, timeZone)`,
per local day the polls finished (and how many were refused or failed), the
pushes APNs took or turned down, and the phone's reports (its app opens among
them), every day there; and `latestAuditEvents(limit, kinds)`, the newest
events first, Live Activity redraws left out unless `redraws: true` (a long
flight's would fill it, saying nothing new; one that wasn't sent stays in).
Generic, as any platform could use them: the Mac app's window
draws its 30-day strips and its latest lines from them.

**Kept** 90 days in live and 14 in a preview data source, pruned hourly by the
minute's `tidy` job. In live, every kind that may hold FlightAware's data
(polls, provider calls and their answers, ingests, pushes, the phone's
reports) goes sooner, after `FLIGHTAWARE_RETENTION_DAYS` (25), by the daily
retention job (`backend/src/retention/`, docs/flightaware-data.md); the 90
days are for the kinds with none (pairing, invites, settings, devices,
saves, APNs' answers). So `dailyActivity`'s polls reach back 25 days.
Measured on the preview's UA 2012 (`backend/test/audit-trail.e2e-spec.ts`: 27
polls from five hours out to the gate, a phone with alerts, a Live Activity
and its own reports): 234 rows, 260 kB as Postgres stores them, so about 9
rows and 10 kB a poll; the biggest row under 2 kB. A live `/flights` answer
is bigger than the fake's (2–3 kB a flight in it), so call it 0.5 MB and 400
rows for a typical live flight (docs/server.md's ~30 polls), and 90 days of 20
flights a month about 25 000 rows and 30 MB. The preview, polled like live while
it's used, is why its retention is short.

**Beside it**, for Grafana and alerting rather than review: one structured log
line per event (`context: Audit`, its kind, ids, correlation and trace ids,
its summary; never a body or a whole token), spans `flights.poll`,
`flights.ingest`, `flights.plan` and `flights.push.send` carrying the flight
and correlation id, and metrics (`backend/src/audit/telemetry.ts`):
`flights.polls` by outcome, `flights.poll.lateness`, `flights.provider.calls`,
`.cost`, `.duration` and `.refusals`, `flights.ingests`, `flights.changes` by
field, `flights.pushes` by kind and outcome, `flights.apns.duration`,
`flights.outbox.pending` and `.oldest_age`, `flights.audit.events`,
`flights.layout.matches` by airport, field and outcome. All
through OpenTelemetry (`backend/src/tracing.ts`), off without `OTEL_*` as in
tests, and redacted before they leave (docs/telemetry.md).

## The API

GraphQL, code first (`@nestjs/graphql` with Apollo, `backend/src/graphql/`).
The served schema is printed to `backend/schema.graphql` by a test, which also
checks it still has everything in the app's contract
(`backend/test/fixtures/contract.graphql`). Who's asking is checked as its context is built
(`backend/src/access/access.ts`): a wrong key is a 401 before anything runs,
and with `OPEN_ACCESS=on` (off by default) a request with no key at all is
let in, except one that came over Iroh. With it off the web UI signs in for a
key of its own (frontend/DESIGN.md, "Signing in"). Per request, DataLoaders batch the airlines, airports, inbound flights,
changes and histories a list of flights asks for. Queries are limited to 8
deep and 500 fields (introspection's own fields not counted). Only the
searches and `addFlight` ask the provider ("Polling", above): `position` is
only ever a stored one, and the app estimates where a flight is from its
times.

History (`backend/src/flights/history.ts`) is only what this backend has
stored: the same operating number, origin and planned destination over the 60
days before; null until there's any. AeroAPI's history isn't in the Personal
tier, and isn't paid for.

## Data sources

Where a request's flights come from is its data source, which the app
picks: **Live**, real flights from whatever `FLIGHT_PROVIDER` configures
(FlightAware, billed), or **Preview**, made-up flights from the fake
provider, free, so the app can be tried; and **Mock**, the AeroAPI mock,
for Dale's own testing (below). `X-Flights-Mode: preview` on a GraphQL
request answers from Preview (absent or `live`: Live; `mock`: Mock;
anything else is BAD_INPUT, a 400). `serverInfo.dataSources` says which
the server offers. The same API key works for both, and is checked first,
so a bad key is still a 401. The two are separate data sources in one database.

**How they're kept apart: a `data_source` column.** Every table that holds flight
data or the owner's state has a `data_source` text column (`live`, `preview`), with
no default, in its keys: a leg's natural key is `(data source, airline, number,
origin, local date)`, so `UAL60-KSFO-2026-11-27` can be a leg in each, with
its own data; `provider_refs`, `flight_positions`, `search_cache` and
`aircraft` have it in their primary keys;
`provider_calls` records it. The tables hanging off a leg (designators,
observations, state, changes, saved flights, tracking) carry it in a
composite foreign key, `(leg_id, data_source) → flight_legs (id, data_source)`, so
Postgres itself refuses a row pointing into the other data source, and every
query is in one data source anyway, through the gate (below). Reference
data (airports, airlines, aircraft type names) is shared. Migration
`backend/drizzle/0002_worlds.sql` added the column (then `world`, with
`demo` for Preview) as `live` for what was there, then dropped the default;
`backend/drizzle/0013_data_sources.sql` renamed it `data_source`, with the
keys and indexes, and every stored `demo` to `preview`.

The data source is carried as an **explicit parameter**: the request's context has
it (`backend/src/graphql/context.ts`, from `backend/src/data-source.ts`), each
resolver passes it to the service, and a stored record, an observation
placed and the poller's claim each carry the data source they belong to. Not
AsyncLocalStorage: the compiler finds every path that needs it, the poller
and the tests pass it like any argument, and nothing depends on an ambient
context surviving Apollo's and DataLoader's scheduling.

**One gate for every query.** Keeping data sources apart can't depend on
every query remembering its `where`, least of all with one data source per
device on a public Preview Server (below). Every read and write of a table
with a `data_source` column goes through the data-source gate,
`backend/src/sourced/`: `sourced(db, dataSource)`, on the pool or a
transaction's `tx`, is Drizzle's own query builder with the data source
built in. It adds `data_source = $ds` to every select, update and delete
for the table queried, puts it in the join's condition for every sourced
table joined (so a join of two is scoped on both sides, and a left join
finds nothing of another data source's), and sets `data_source` on every
insert, refusing a row of another; the caller passes only its other
conditions. It's a proxy over Drizzle's builder (`backend/src/sourced/chain.ts`):
the gate's condition is set as the query is begun and the caller's `where`
is folded into it, so the types, joins, `onConflict…`, `returning`,
aggregates and subqueries are Drizzle's as ever. What works across data
sources is a short list of named functions, each saying why it may
(`backend/src/sourced/across/`): the minute's tidy (the jobs' reconcile, the
cache, outbox and audit sweeps), the start window and the check-in
reminders, which run over every data source each minute, a device found by its id wherever it's registered
(registering, `setNotify`, a token APNs says is gone, the phones a test
notification goes to), the outbox's worker reading which data source a
job's row is in, and its gauges.
Emptying a data source (the mock's reset) is in the gate too
(`backend/src/sourced/empty.ts`). `backend/test/sourced-boundary.spec.ts`
keeps it the one way: it finds the sourced tables from the schema (every
exported table with a `data_source` column), then, with TypeScript's checker
over `backend/src/`, fails on any import of one from its `*.table.ts`
outside the gate, any use of one other than a column, a type or a query
built on the gate's builder, and any raw SQL (a `sql` template,
`sql.raw`, `sql.identifier`) naming one, or a table name it can't read.
Tests may read the tables directly. Not row-level security: the database
would enforce it with a session setting per transaction, which the pool and
PGlite's one session make fragile, for little more than the gate and its
check give.

The alternative was a Postgres schema per data source (`live.flight_legs`,
`preview.flight_legs`): the isolation would be structural rather than a
predicate per query, which is its real strength. Against it here: Drizzle
binds a table to its schema when it's declared, so every table would be
declared twice and every service handed the right set (or `search_path`
set per transaction, which the pool and PGlite's one session make
fragile); every migration would be written for both; the ledger's caps and
the status page, which read across data sources, would union schemas; and more
data sources later (below) would each be a schema to create and migrate. The
column with composite foreign keys gets most of the structural guarantee
for one migration.

**Preview never reaches AeroAPI.** Providers are per data source
(`backend/src/providers/factories.ts`): live's is `FLIGHT_PROVIDER`'s (with `auto`,
the default, AeroAPI while there's a key and the fake while there's none, at
each call: `backend/src/providers/live-provider.ts`); a preview
data source's is always a fake of its own, built with no AeroAPI client, so there's
nothing for a preview path to reach FlightAware with. Airports and airlines the
seed lacks are filled in from the asking data source's provider: from the preview,
the fake (all the fake's are seeded anyway). Each data source's provider calls
through its own data source's ledger (`Ledger.for`): a preview data source's calls are
recorded under the fake and the preview, at $0, and pass no budget or rate
limit, so `usage` in the preview reports its own calls, free, with
`provider: "fake"`, and live's caps only ever count live's calls. With
`FLIGHT_PROVIDER=fake`, live and preview both run on the fake, still as two
data sources.

**The mock data source.** `X-Flights-Mode: mock` (`MOCK` in `backend/src/data-source.ts`)
is a third data source whose provider is AeroAPI's own adapter, with its own
ledger (priced and capped like live's, counted from its own calls), on a
transport that answers in this process from the AeroAPI mock
(`backend/src/aeroapi-mock/`) instead of FlightAware's host. The mock keeps
its flights and logs in a Postgres schema of its own, `aeroapi_mock`, apart
from the app's tables, so it can be dropped whole; the backend's own rows
for the mock data source are in the app's tables as `data_source = 'mock'`, like the
preview's. It's not a preview data source: `isPreview` is false, so it's priced.

**A data source on its own time.** The mock data source can run on a clock of its own
(a `Warp` in `backend/src/clock.ts`): faster than real time, paused, or
jumped on, so a whole flight plays out in minutes. Live and the preview are
always on the real clock. Whatever is about a data source's flights reads
`Clock.at(dataSource)`: its polls and plans, ingest and state, pushes and Live
Activities, search cache, its ledger's budget windows, and its
audit trail's `at` (the phone's own events are put in the data source's time when
recorded). Its rows (`tracking.next_poll_at`, `push_outbox.next_attempt_at`)
are in its time; their Graphile jobs, which run by the real clock, are due
at `Clock.realAt(dataSource, …)`. The minute's tidy leaves such a data source out of
`reconcile` and re-times its jobs with `rescheduleDataSource` instead, so a
change of speed or a jump moves them. What isn't a data source's stays real:
pairing codes and keys, a device's own registration, APNs' provider token,
what jobs are due, freeing stuck ones, and the audit trail's retention. APNs reads real seconds: a Live Activity's `timestamp` is the
real time, and its `stale-date` and `dismissal-date` are the data source's
instants put on the real clock; the content state's flight times stay the
data source's, and it carries the data source's clock as `clock: { real, world, speed }`
(whole seconds since 1970, and the speed: the data source's time at real t is
world + (t − real) × speed), absent for a data source on the real clock.
`sameState` and `priorityOf` ignore it.

**The polls work both.** Every data source's legs are jobs in one queue; each
job carries its leg's data source, and the leg is polled in it with its data source's
provider.

**The preview's seed** (`backend/src/flights/preview-seed.service.ts`, picks in
`backend/src/providers/fake/preview.ts`). An empty preview is a poor one, so a preview
data source is seeded once per preview day (midnight in San Francisco: the fake's
flights are mostly American), on that day's first preview request, with the
fake's interesting cases as they are then: one in the air (longest still to
fly, else the next to take off), UA 2012 late with its gate change (the next
not yet in), UA 60 later today or tomorrow (the next more than 3 hours off),
AS 330's diversion and AA 100's cancellation (the latest already diverted or
cancelled), and two flights from two days before for `past`. They're saved
through the same path as `addFlight`, marked `saved_flights.seeded_on` with
the day; the day goes in `preview_seeds` (so a seeded flight the owner takes
off stays off that day). The next day's seed saves the new picks and takes
off the earlier days' seeded ones, never one the owner saved (saving a
seeded flight makes it theirs). So the preview always shows the same handful,
current, and the owner's own preview flights stay.

## A public preview server

A public, preview-only server, where each anonymous device has its own
preview data source (`preview:<device-id>`, a sandbox): the data source is a
text key, `isPreview` (`backend/src/data-source.ts`) is the one test of
"preview" (`isSandbox` of a device's own), and providers, the ledger and the
seed are per data source. All of it is done:

- A flag that forces every request into a preview data source and refuses to
  construct the real provider at all (no AeroAPI client, no key): done, as
  `PREVIEW_ONLY=on` (`backend/src/preview/preview.ts`, docs/api.md "A Preview
  Server"), with the one shared `preview` data source for now. Live's provider there is
  `backend/src/providers/switched-off.ts`, which refuses every call, so a live
  flight left in the database is only ever answered from what's stored.
- A device-id header choosing the data source (`preview:<id>`), in place of the API
  key for that server: done, as `X-Deplane-Device` (`backend/src/preview/sandbox.ts`,
  docs/api.md "Sandboxes"). `Access.check` (`backend/src/access/access.ts`) reads
  it into the caller's `previewDevice`, and `Access.dataSourceFor` answers
  `preview:<id>` whatever `X-Flights-Mode` says; never over Iroh. Without
  the header a request is the shared `preview`'s, as before.
- Nothing that manages the server or lists what's on it: done.
  `PreviewServerGuard` (`backend/src/preview/preview.ts`) answers only
  `PREVIEW_SERVER_FIELDS` and refuses every other root field, new ones
  included, with `FORBIDDEN` and `previewOnly`; a sandbox may name only its
  own device. `backend/test/preview-leak.e2e-spec.ts` runs every field of
  the served schema to hold it so.
- Rate limiting without keys: done, per device and per IP a minute, and a
  cap on new sandboxes per IP a day, in memory in the one process
  (`backend/src/preview/limits.ts`, a copy of the relay's token buckets).
- Each sandbox seeded on its own: `PreviewSeedService.ensure` (above) runs
  per data source, so a sandbox's first request of a preview day seeds it,
  and what one device removes stays in the others.
- Pushes within a sandbox only: every planner (alerts, refreshes, Live
  Activity updates and ends, the start window) reads a flight's devices
  through the data-source gate (`backend/src/sourced/`), in the flight's data
  source, so a flight's pushes only reach its sandbox's device. A device in a
  sandbox is that sandbox's alone (`keptInSandbox`,
  `backend/src/push/input.ts`): nothing else may register, move, silence or
  remove it.
- The mock's controls scoped to a sandbox
  (`backend/src/preview/controls.service.ts`): a sandbox has a clock of its
  own (a row in `aeroapi_mock.clock`, loaded on every pod with the mock's,
  `backend/src/aeroapi-mock/clock.service.ts`), which its fake flights,
  polls and pushes all read; a journey is the fake's next flight flying the
  scenario (`backend/src/preview/journey.ts`), the clock jumped to just
  before it; a reset empties the sandbox with `emptyDataSource` and seeds it
  again. With no sandbox they're refused.
- Idle sandboxes cleaned up: `preview_sandboxes` keeps each sandbox's last
  use (written at most once a minute, `backend/src/preview/seen.ts`), and an
  hourly job (`backend/src/preview/cleanup.service.ts`) empties every
  sandbox unused for `PREVIEW_SANDBOX_IDLE_DAYS` through the gate
  (`idleSandboxes` finds them, `emptyDataSource` deletes them), clock and
  jobs included. Only `preview:` data sources.
- Tests that two sandboxes never see each other's anything:
  `backend/test/sandbox-isolation.e2e-spec.ts` (every query a sandbox may
  run, the event stream, the device), `backend/test/sandbox-pushes.e2e-spec.ts`,
  `backend/test/sandbox-controls.e2e-spec.ts`,
  `backend/test/sandbox-seed.e2e-spec.ts` and
  `backend/test/sandbox-cleanup.e2e-spec.ts`.

## Users

A server has an owner, who set it up and manages it, and the members the
owner invites, each with flights of their own (`backend/src/users/`).
Everything about a flight (legs, observations, state, changes, tracking, the
caches, the ledger) is shared, because one leg is polled the same for one
saver or fifty; only who saved what is each user's.

- **The tables.** `users` (id, name, role `owner` or `member`, created,
  disabled): exactly one owner, a partial unique index says so.
  `api_key_users` says whose each API key is: `api_keys` is
  `backend/src/core/api-keys/`'s general table, so the user goes in a side
  table beside it rather than in it, with no foreign key into it, which the
  key tools truncate and revoke as before. A key with no row there is the
  owner's: keys from the CLI, scripts and the Mac app, and every key from
  before users. A member's key is only ever made with its row, in one
  transaction (`backend/src/users/user-keys.ts`, with core/api-keys' own
  `generateKey` and `hashKey`), so it's never, even for a moment, a key with
  no user. `saved_flights` is keyed `(user_id, leg_id)`, and
  `preview_seeds` `(user_id, data_source, day)`: each user's Preview is
  seeded for them.
- **The migration** (`backend/drizzle/0019_users.sql`) makes the one owner
  and gives it everything there was: every key gets an `api_key_users` row
  to the owner, and every saved flight and preview seed the owner's id. A
  paired phone goes on working as the owner, with nothing to pair again.
- **Who's asking.** Access (`backend/src/access/access.ts`) resolves the
  caller's user with its key: `Caller` is `{ apiKeyId, previewDevice,
  userId, role }`. A request with no key (`OPEN_ACCESS`, a Preview Server's
  sandbox) is the owner's. A disabled user's key is refused (a 401), though
  removing a user revokes its keys anyway.
- **The owner manages; a member doesn't.** `viewer.canManageServer` is true
  for the owner only. A global guard (`backend/src/users/member-guard.ts`)
  answers a member's request only for an allowlist of root fields, what a
  phone uses for its own flights and devices, and FORBIDDEN for every other,
  before it reads its arguments, as a Preview Server's guard does; a field
  added later is the owner's until it's listed.
  `backend/test/member-leak.e2e-spec.ts` runs every field of the schema as a
  member. The AeroAPI mock's REST admin answers a member's key with a 403
  (`backend/src/users/owner-key.guard.ts`).
- **One gate, one level down.** A sourced table that also has a `user_id`
  column is _owned_ (`saved_flights`, `preview_seeds`): only
  `owned(db, dataSource, userId)`, the gate's builder with a user, reads or
  writes it, adding `user_id = $userId` beside `data_source = $ds` to every
  query of it (a join's condition too) and setting it on every insert.
  `sourced(db, dataSource)`'s builder throws on one, so a query that forgets
  the user fails rather than reads everyone's. Across users, in one data
  source, are a few named functions (`backend/src/sourced/across/saved.ts`):
  who has a leg saved (`saversOf`), or saved or followed (`watchersOf`),
  whether anyone has (`watchedByAnyone`: tracking stops only when no one
  has), the legs anyone has saved (the owner's setup counts), and a user's
  everything (removing them). `backend/test/sourced-boundary.spec.ts`
  finds the owned tables from the schema too and fails on a query of one
  begun on anything but `owned`'s builder.
- **What's per user.** `myFlights` (its flights and `past`, the app's
  Logbook), `addFlight`, `removeFlight` and `flight.saved` ("saved by me")
  read the caller's user. A record's own `saved` (`FlightRecord`) is
  anyone's: it's what tracks the leg. Tracking is unchanged: one row per
  leg, polled once for everyone, gone with the last user's saved row.
- **Devices and pushes.** A device is its key's user's
  (`backend/src/sourced/device-user.ts`: the device's `api_key_id` through
  `api_key_users`, else the owner), so it needs no column of its own and
  moves with its key. A flight's alerts and silent refreshes go only to the
  devices of the users who saved it (`recipientsOf`,
  `backend/src/push/outbox.ts`; and of its followers, below); every other
  device in the data source gets a `push.skipped` saying it isn't theirs.
  The start window starts a Live Activity only on a saver's (or
  follower's) device, and each activity is synced against the flight as its
  device's user sees it (`backend/src/push/activities-of.ts`): theirs or
  ended at once, with their
  own onward flights as its connection. A user taking a flight off ends
  their devices' activities for it (`flight.unsaved` in the trail, when
  another user still has it, so it stays polled); the last user's ends
  the rest (`flight.removed`).
- **The event stream.** `GET /api/events` tells a user of `flights` only
  for the flights they have saved or just changed
  (`backend/src/events/audience.ts`: the leg's savers, and the user of the
  key that made the change, read after the change's transaction), and a
  member of nothing else: `usage`, `phones`, `iroh` and `audit` are the
  owner's.
- **Invites** (`backend/src/invites/`). An `invites` row is a code, kept as
  its SHA-256: an `invite` (the owner's, for one friend: once, 7 days by
  default), a `share` (a flight, for a group: the owner's limit of new
  phones, until a day after the flight or 7 days), or a `device` (a
  member's own code for another device of theirs: once, 10 minutes). Each
  is redeemed at `POST /api/pair`, beside pairing codes (an invite's code
  is tried first; `backend/src/invites/redeem.service.ts`): the use counted
  in the statement that checks the code is still good, so of two redeems of
  a last use exactly one wins; then the new member, their key and its owner
  row, the redemption (`invite_redemptions`, the owner's record of who
  joined), and a share's follow, all in one transaction. Redeems are limited
  per client address (20 an hour; over Iroh that's every phone at once).
  The owner removes a member (`backend/src/invites/people.service.ts`):
  disabled first, so their keys are refused at once, then their keys
  revoked, devices and saved and followed flights taken off, and their
  invites and shares revoked; the user row stays as the record.
- **Why invites need no public server.** The invite's link carries the
  server's Iroh ticket, so the friend's phone reaches the server over Iroh
  wherever it is, as the owner's does (docs/server.md, "Iroh"), and Iroh
  never lets a request in without a key. The link is shared as
  `https://deplane.me/join#…`, the query after the `#`, which no server
  ever receives: the website only hands it back to the app.

## Trials

A trial server (`TRIAL=on`; docs/server.md, "A trial server"; the API:
docs/api.md, "Trials") hands a key to anyone, and spends the owner's money on
them. `backend/src/trial/` is what keeps that small.

- **A trial is a member with a mark** (`users.trial`), not a third role: what
  holds for a member holds for a trial, and code that doesn't know about
  trials can't take one for the owner. The limits go by the mark, not by
  `TRIAL`, so turning the setting off doesn't make members of them. A trial
  has an allowlist of its own (`TRIAL_FIELDS`,
  `backend/src/users/member-guard.ts`), so a new field is refused until
  someone lists it; `backend/test/trial-leak.e2e-spec.ts` runs every field of
  the served schema to hold it so.
- **Its flights are counted in a table of their own** (`trial_flights`: user,
  data source, flight id). It names the flight by its id, with no reference to
  the leg, so taking a flight off, or a leg being tidied away, never gives one
  back.
- **Every save goes through one place**
  (`backend/src/flights/save.service.ts`), and the limit is held in the save's
  own transaction, with the user's row and then the budget locked: adds at
  once can't pass it, and a refused add leaves nothing counted. It's asked
  before the flight is looked up too, so a refusal costs nothing.
- **A flight is taken on only if it can be followed to the end.** Following
  one is reckoned at $0.25 (`FOLLOW_COST_USD`, `backend/src/trial/rules.ts`:
  `npm run schedule`'s total and a margin). What's spent, what every followed
  flight may still cost (that, less what it has cost) and the new one must fit
  the cap, in the month it flies: both months around the turn of one, since
  the polls start two days before. So a flight in March takes none of
  November's room. A finished, cancelled or removed flight has no next poll,
  and its money is free again.
- **One taken off gave its room back**, so it needs room to be added again,
  though it isn't counted twice. Its polls start over each time, so one that
  has cost its $0.25 can't come back at all: taking it off and adding it in a
  loop would spend without end.
- **Searches come second.** Each trial has a fixed amount a month, not the
  members' equal share, which would shrink with every trial. And whatever the
  trials' searches come to together, the ledger's member check
  (`backend/src/sourced/across/spend.ts`) refuses one that would touch what
  the followed flights still need. The owner's searches, and members', are held
  only by the caps, as on any server: another reason to run a trial server
  apart.
- **New trials** are limited by client address (in memory; an IPv6 address
  counts by its /64) and, for everyone together, by the users made in the last
  24 hours, in the database, so a restart lets no more through. The address is
  the connection's, or `CLIENT_IP_HEADER`'s when that's set; no other header is
  believed.

## Friends' flights

A user can share a flight they saved with friends (`shareFlight`), who
follow it: the friend sees it in Friends (`friendsFlights`), never in their
own flights, and gets its alerts and Live Activities, marked as a friend's.

- **A separate table, not a kind of save.** `followed_flights` (user, leg,
  data source, who shared it, the share it came from) is owned like
  `saved_flights`, through `owned`. Keeping follows out of `saved_flights`
  keeps every query of the user's own flights (`myFlights`, its `past`,
  `flight.saved`, the Logbook) as it was, with nothing to filter out, and a
  user may have a flight both saved and followed (they're on it too).
- **Tracking and pushes.** A follow is a reason to track a leg, as a save
  is: `watchersOf` (saves and follows) decides whether a leg is tracked,
  whose devices its pushes go to, and who its event stream changes are
  told to. A follower's alert and push-to-start carry `followed` and
  `sharedBy` and a title saying whose it is (`backend/src/push/alerts.ts`,
  `followerAlert`; `backend/src/push/activity.ts`, `friendsStart`).
- **Following** is `backend/src/flights/follow.service.ts`: the follow and
  its tracking row written in the redeem's own transaction (nothing on the
  pool, which PGlite's one session would wait on), its next poll planned and
  its Live Activity started once that's committed.
- **Ending.** `unfollowFlight`, the share revoked (its follows go), or the
  follower removed. Tracking stops when the last save or follow of a leg
  goes. A followed flight drops off `friendsFlights` a day after it's done.
- **Three ways in, one follow.** A flight share's link (`shareFlight`); an
  owner's invite that shares flights too (`createInvite`'s `flightIds`:
  `invite_flights` holds them, and the redeem follows each in its
  transaction, as a share's follow is); and a share straight with someone
  already on the server (`shareFlightWith`: no link and nothing to accept,
  the follow made at once, with `invite_id` null, and an alert saying so,
  `sharedAlert`). Every follow is one the sharer made for that person:
  nothing a user saves, for themselves or for a friend, is ever in anyone
  else's `friendsFlights` (`backend/test/friends-direct.e2e-spec.ts`).
- **Who's here.** To pick who to share with, `people` answers anyone on the
  server, members too, with the other users' names, and nothing else of
  them: no flights, keys, devices or settings. It's the one thing a member
  learns of the others.
- **Tracked for a friend.** A user may save a flight that isn't their own
  travel (meeting someone, seeing them off): `saved_flights.for_friend`,
  with an optional `friend_name`, set by `setFlightForFriend` after
  `addFlight`. It's still the user's own save, seen by nobody
  else; the app lists it with friends' flights rather than the user's trip.
  Its pushes are a friend's flight's: no Live Activity starts by itself (the
  start window leaves it out, `startCandidates`), and its alerts are only
  for taking off, landing, a cancellation or diversion, arriving at the
  gate and a delay of 30 minutes or more (`forFriendNewsOf`), not every
  gate and estimate.
- **Across servers, later.** A follow lives on the sharer's server; the app
  shows Friends for the server it's on. Flight ids are natural keys and
  `sharedBy.id` is stable, so the app can merge Friends from several servers
  later without the server changing.
