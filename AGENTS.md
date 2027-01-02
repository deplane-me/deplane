# Working in this repo

The backend for Deplane, an iPhone flight tracker: a NestJS backend
(`backend/`) answering GraphQL over flight data from AeroAPI (or a fake), with
Postgres, and the React web UI (`frontend/`) it serves; the push relay
(`relay/`), its own deployable, and the APNs client both send with
(`packages/apns/`). npm workspaces. README.md says what it is and how to
get started, for people who find it on GitHub; docs/development.md how to
run it from a checkout; docs/server.md how to run and configure a server;
docs/api.md the API; docs/DESIGN.md how it works and why; docs/status.md
what isn't verified yet and the known gaps.

## Before you say it's done

- `npm run check:affected` passes: the repo-wide checks (oxfmt, knip,
  secretlint, the deploy and CI contract, the docs citing only paths and
  scripts that exist: `test/doc-paths.spec.ts`) and, for each package you
  changed, type-aware oxlint, `tsc`, Vitest and the build (Turborepo).
  `npm run check` runs every package.
- `npm run boundaries` (part of the check): a package imports only its own
  files and its declared dependencies. The frontend never imports the
  backend's code, and neither imports the relay's (nor it theirs).
- Coverage stays above each package's thresholds (`backend/vitest.config.ts`,
  `frontend/vite.config.ts`): the check fails below them.
- New behaviour has a test. Backend: unit tests beside the code as
  `*.spec.ts` (the rules are plain functions: `polling.ts`, `changes.ts`,
  `state.ts`, `history.ts`, `budget.ts`), and e2e tests in `backend/test/`
  through `test/support/app.ts`'s `startApp`, which runs the app as
  production does with a clock the test moves. Frontend: Testing Library,
  through the whole app as `src/app.spec.tsx` does, with `fetch` stubbed.
- `smoke/app.smoke.ts` is the only browser test: the shell, its live
  updates, each page reached and checked by axe, dark and light, and the
  phone's tab bar. A page's behaviour is tested in `frontend/src/`, not there.
- With Docker: `npm run lint:infra` (workflows, `platforms/docker/`'s
  Dockerfile and compose.yaml, the manifests; scripts/lint-infra.sh pins each
  tool's version).

## Running it locally

- `npm run db:up` starts Postgres (17) in Docker on localhost:5432, for
  `DATABASE_URL` from `backend/.env.example` (uncommented in `backend/.env`,
  or set in the shell: without it the backend runs with no database);
  `npm run dev` runs the backend on
  :3375 and the page on http://localhost:5173 (which proxies `/graphql`, `/api`
  and `/health`). `npm run db:reset` throws the data away.
- `npm run compose -- --profile app up --build --wait` runs the app from the
  production image as well, read-only, on the fake provider. `npm run compose`
  is `docker compose -f platforms/docker/compose.yaml`; run it from the root.
- Live is on the fake provider until there's a key (`FLIGHT_PROVIDER=auto`,
  the default, `backend/src/providers/live-provider.ts`): flights made up from
  the clock (`backend/src/providers/fake/templates.ts`); a key saved in
  Settings or `AEROAPI_KEY` turns FlightAware on, at once. A real
  key only ever goes in `.env` or the cluster's Secret, never in git.

## Git

- The lefthook hooks (pre-commit, commit-msg, pre-push) are the checks.
  Never skip them (`--no-verify`, `LEFTHOOK=0`). `.claude/settings.json`
  blocks that. When a hook fails, fix what it found.
- Commit messages and PR titles start with `ADDED:`, `CHANGED:`, `FIXED:`,
  `REMOVED:` or `UPDATED:`, then say what changed for whoever uses the app.
- CI (`.github/workflows/ci.yml`, `pr-title.yml`) runs on GitHub's runners.
  On main, `build.yml` runs ci.yml, then pushes and signs the image
  (`<run>-<sha>` and `edge`). Merging to main is shipping to whoever follows
  main; self-hosters get releases, tags `vX.Y.Z` that `npm run release` cuts
  (docs/releasing.md). Never push a release tag unless asked.

## The API

- GraphQL at `POST /graphql` (not under `/api`), code first with
  `@nestjs/graphql` and Apollo: the types in `backend/src/graphql/models/`,
  the fields worked out from a flight record on the resolvers. Every request
  needs an API key with the `flights` scope, or none at all with
  `OPEN_ACCESS=on` (off by default; `backend/src/access/access.ts`; never
  over Iroh). A key that's sent is always checked. On a Preview Server
  (`PREVIEW_ONLY=on`), `X-Deplane-Device` puts a request in that device's
  sandbox with no key (`backend/src/preview/sandbox.ts`), and only a phone's
  fields answer (`PREVIEW_SERVER_FIELDS` in `backend/src/preview/preview.ts`;
  a new field a phone needs goes there and in
  `backend/test/preview-leak.e2e-spec.ts`; one that acts on the caller's own
  sandbox, as the mock's controls do there, in `SANDBOX_FIELDS`). The web UI signs in for a
  key of its own (`frontend/src/api/auth.ts`); `npm run dev` and
  compose.yaml set `OPEN_ACCESS=on`.
- The frontend's queries are typed documents (`graphql()` from `@/gql`,
  frontend/DESIGN.md "Data"): after changing one, or the schema,
  `npm run codegen --workspace frontend` and commit `frontend/src/gql/`.
- `backend/schema.graphql` is the schema as served. After changing the API:
  `npx vitest run test/schema.spec.ts -u` in `backend/`, and commit it. The
  same test fails if the schema stops serving anything in the app's contract,
  `backend/test/fixtures/contract.graphql` (CONTRACT.md's schema): add
  fields, don't rename or remove them.
- Errors are `FlightsError`s (`backend/src/errors.ts`) with CONTRACT.md's
  codes and a sentence the app can show; `backend/src/graphql/errors.ts`
  formats them. Anything else is logged and answered without details.
- Lists of flights resolve their airlines, airports, inbound flights, changes
  and histories through the request's DataLoaders
  (`backend/src/graphql/loaders.ts`): use them, not a query per flight.
- The REST routes are `/health` and `/api/api-keys` (`backend/src/core/`),
  `POST /api/pair` (a pairing code's redeem, the one route with no key:
  PAIRING-CONTRACT.md; the web UI's sign-in too, as `client: browser`), and `GET /api/events` (Server-Sent Events: what
  changed, published by the audit trail; `backend/src/events/`);
  `backend/openapi.json` describes them
  (`test/openapi.spec.ts -u` after a change). `GET /api/info` needs no key
  either: the API version (below).
- The API version (docs/api-versioning.md) is `API_VERSION` and
  `OLDEST_API_VERSION` in `backend/src/server/api-version.ts`. A change that
  would break an app that works today bumps `API_VERSION`, with a line in the
  doc's history; adding fields or optional arguments doesn't.

## Flight data and money

- Only the adapters (`backend/src/providers/aeroapi/`, `fake/`) know a
  provider's shapes; everything else works with `Observation`
  (`backend/src/providers/observation.ts`). AeroAPI's answers are parsed by
  `backend/src/providers/aeroapi/schemas.ts` before anything reads them.
- Every provider call goes through the ledger
  (`backend/src/providers/usage/ledger.ts`), which enforces the monthly cap,
  the search share, the hourly and daily caps and the per-minute limit, and
  records the call. Tests never reach FlightAware's host
  (`backend/src/providers/aeroapi/guard.ts`): use the fake or the stub. A new
  endpoint needs its price in `backend/src/providers/usage/prices.ts` (from
  FlightAware's pricing page) and a `Purpose`: `track` spends the saved
  flights' share, anything else stops at the search share.
- FlightAware's raw data is kept no longer than `FLIGHTAWARE_RETENTION_DAYS`
  (25; their licenses allow 30), but for the gates, terminals, belt, tail
  number, type and seats of a flight somebody has saved, which are their
  flight log and go only in a purge: docs/flightaware-data.md. A new table or
  column holding a value from AeroAPI needs a time it was received and a
  step in `backend/src/retention/` (`clear.ts` runs them; a test in
  `backend/test/flightaware-retention.e2e-spec.ts`), and a row in that doc's
  table.
- Nothing of FlightAware's goes in the repo: no key, no recorded responses,
  not their OpenAPI spec. Test records are made up, in AeroAPI's shape
  (`backend/test/support/aeroapi-fixtures.ts`).
- Polling costs money: a change to the schedule table
  (`backend/src/flights/poll-schedule.ts`) or to `polling.ts`, which reads
  it, changes the numbers in `poll-life.spec.ts` and `polling.spec.ts`, and
  docs/server.md's tables go with them (`npm run schedule` prints a flight's
  polls and cost). Change the table's `version` with it. A read never calls
  the provider: only polls, searches and `addFlight` do.

## The audit trail

- Whatever polls, writes or pushes a flight leaves an event in `audit_events`
  (docs/DESIGN.md, "The audit trail"), through its part's recorder
  (`backend/src/audit/recorders.ts`), in the same transaction as the write
  when there is one. A new decision (to push or not, to poll then) records
  why; a new decision not to send records a `push.skipped` with its reason.
- Tokens go in as their first 8 characters (`prefixOf`), never whole; the API
  key never. A provider's raw answer is kept only in the deployed database and
  only for a tracked flight's flight data, bounded.
- A new rule about what's sent or when gets a check in
  `backend/src/audit/checks/` (a plain function over events, its rule in
  words) with a spec there, and a doctoring of the real trail in
  `backend/test/audit-checks.e2e-spec.ts` that makes it fire.

## The database

- Postgres through Drizzle (`backend/src/core/database/`). Tables are
  `*.table.ts` files beside their feature. After changing a table:
  `npm run db:generate` in `backend/`, read the SQL it writes into
  `backend/drizzle/`, and commit it. Never edit a migration that's been
  committed to main; write a new one. `test/migrations.spec.ts` fails if a
  table has no migration.
- Saved flights are each user's (docs/DESIGN.md, "Users"): a table with a
  `data_source` and a `user_id` column is owned, read and written only
  through the gate's `owned(db, dataSource, userId)`
  (`backend/src/sourced/`), the user passed down from the request's caller
  like its data source. `test/sourced-boundary.spec.ts` checks it.
- Background work is Graphile Worker jobs (`backend/src/jobs/`, docs/DESIGN.md
  "Background work"): write a job with the row it's for, through the same
  `tx`, and keep the table the record. Tests run due jobs with `startApp`'s
  `poll` and `send`, never by waiting.
- Inside a transaction, query through the transaction (`tx`), not the pool:
  the e2e tests' Postgres (PGlite) serves one session at a time, so a pool
  query inside a transaction waits forever there, and reads outside it in
  production.
- Live, Preview and the mock are data sources in one database
  (`backend/src/data-source.ts`, docs/DESIGN.md "Data sources"): every flight table has a `data_source` column in
  its keys, with no default. A new query or write names its data source, passed
  down as a parameter from the request (or a record's `dataSource`); a preview data source
  only ever gets the fake provider (`Providers.for`). A new table of flight
  data gets the column too, and, if it hangs off a leg, the
  `(leg_id, data_source)` foreign key.
- Every read and write of a table with a `data_source` column goes through
  the data-source gate (`backend/src/sourced/`): `sourced(db, dataSource)`
  (or `sourced(tx, …)` in a transaction) is Drizzle's builder with the data
  source built in. It adds `data_source = $ds` to each select, update and
  delete, scopes each sourced table joined in its join, and sets
  `data_source` on inserts, so pass your other conditions only. Import the
  tables and `sourced` from `backend/src/sourced/gate.ts`, never a sourced
  table from its `*.table.ts`. What spans data sources is a named function in
  `backend/src/sourced/across/`, with a line saying why: add one there only
  when the work is the server's, not a data source's.
  `test/sourced-boundary.spec.ts` fails if code outside the gate queries a
  sourced table any other way, or names one in raw SQL; it finds the tables
  from the schema, so a new one is covered. Tests may read tables directly.
- The app migrates when it starts, then seeds airports and airlines
  (`backend/src/reference/seed.ts`). `npm run reference:build` rebuilds the
  seed files (scripts/build-reference.ts says from what).
- A plane's details are read from `backend/src/reference/data/aircraft.json`
  into memory, with no table. `npm run aircraft:build` rebuilds it from the
  FAA's registry, every few months (scripts/build-aircraft.ts says how). The
  registry names planes' owners: never commit it, or anything of theirs.
  How many of a type were delivered and to whom (`aircraft-fleets.json`), and
  Boeing's customer codes (`aircraft-customers.json`), are beside it, by hand.
- e2e tests get a real Postgres per file (PGlite, `test/support/database.ts`).
- `DATABASE=pglite` runs the app with no Postgres server (docs/server.md, "Run
  it without Postgres"; `backend/src/pglite/`): PGlite on a local socket that
  becomes `DATABASE_URL` before the app module is imported (`main.ts`,
  `cli.ts`), so nothing else knows. The Kubernetes setup stays on Postgres.

## API keys

- Keys are `backend/src/core/api-keys/` (`defineApiKeys`, the guard, the
  service, `/api/api-keys`, the CLI), scopes in
  `backend/src/api-keys/api-key.ts`: `flights` for the GraphQL API,
  `api-keys:manage` for the key routes. Only ever stored hashed, shown once.
- A key from the CLI: `npm run cli --workspace backend -- api-keys create --name phone --scope flights`.
- A phone gets its own key by pairing (`backend/src/pairing/`, docs/server.md
  "Pair your phone"): a one-time code, stored only as its SHA-256, redeemed
  once. Never log a code or a key; the first start's code goes to plain
  stdout, and `cli pair`'s only to its own terminal.

## Where things are

|                                |                                                                                                      |
| ------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `backend/src/flights/`         | The flight data: tables, the ingest pipeline, search, saving, polling, a leg's poll job, history.    |
| `backend/src/jobs/`            | The background work as Graphile Worker jobs: polls, pushes, the start window, check-ins, the tidy.   |
| `backend/src/providers/`       | The provider interface, the AeroAPI and fake adapters, the ledger and prices.                        |
| `backend/src/reference/`       | Airports and airlines: tables, the seed and its data, lookups. Aircraft types and US planes.         |
| `backend/src/airport-layouts/` | Airports' terminals and gates from OpenStreetMap: the Overpass fetch, the normalizer, gate matching. |
| `backend/src/push/`            | Pushes: devices, Live Activities, the outbox and its worker, where they go (`PUSH`).                 |
| `packages/apns/`               | `@deplane/apns`: the APNs client and its test stub, the backend's and the relay's.                   |
| `relay/`                       | The push relay: the App Store app's pushes, signed with Dale's key (relay/README.md).                |
| `backend/src/iroh/`            | The app over Iroh: the identity, the endpoint, the stream-to-HTTP proxy.                             |
| `backend/src/pairing/`         | Pairing codes: making and redeeming them, paired devices, the first start's code, `cli pair`.        |
| `backend/src/pglite/`          | `DATABASE=pglite`: PGlite served on a socket, the data dir's lock, backups and restore.              |
| `backend/src/audit/`           | The audit trail: its table, recorders, reader, checks, spans and metrics.                            |
| `scripts/audit.ts`             | Reads the audit trail from a running backend as text (`npm run audit`).                              |
| `backend/src/graphql/`         | The API: types, resolvers, loaders, scalars, auth, errors, limits.                                   |
| `backend/schema.graphql`       | The schema as served (printed by `test/schema.spec.ts`).                                             |
| `backend/drizzle/`             | The migrations, applied at startup.                                                                  |
| `backend/src/env.ts`           | Every environment variable, as a zod schema; `.env.example` is generated from it.                    |
| `frontend/src/`                | The web UI: routes, shell, live updates, and the Board's parts (frontend/DESIGN.md).                 |
| `design/tokens/`               | The design tokens, the web's and the Mac app's: `npm run tokens` writes their CSS and Swift.         |
| `scripts/build-reference.ts`   | Builds the airports and airlines seed files.                                                         |
| `scripts/build-aircraft.ts`    | Builds the planes' file from the FAA's registry.                                                     |
| `backend/src/core/`            | The general plumbing: env, setUp, logging, problem details, the frontend, the database, API keys.    |
| `scripts/commit-message.ts`    | The commit-message check (lefthook's commit-msg, pr-title.yml); `block-hook-bypass.ts` beside it.    |
| `platforms/kubernetes/`        | Plain manifests for running it on any cluster, no operator or CRD (platforms/kubernetes/README.md).  |
| `platforms/macos/`             | Deplane Server, the Mac menu-bar app that runs the backend (Swift; its own README and checks).       |
| `platforms/docker/`            | The image's Dockerfile (context: the repo root), and compose.yaml: local Postgres, and the app.      |

## Platforms

- `backend/` is the one backend, for every platform, and has no code for any
  one of them. What a platform needs from it is a generic setting or CLI
  command any platform could use (`DATABASE=pglite`, `cli pair --json`,
  GraphQL's `iroh { connections }`), called out in the PR.
- Each platform's own files are in its folder under `platforms/`
  (platforms/README.md): `platforms/kubernetes/` (plain manifests for any
  cluster), `platforms/docker/` (the image and compose.yaml),
  `platforms/macos/`.
- `platforms/macos/` is the Mac app (platforms/macos/README.md). It's Swift,
  outside the npm workspaces, and none of the Node checks read it. Its check
  needs Xcode (`just check` in `platforms/macos/`, on a Mac; from a Linux
  machine, `DEPLANE_MAC_HOST=<ssh host> platforms/macos/scripts/mini.sh check`
  runs it on that Mac over ssh). GitHub's CI stays Linux-only.

## The image

Distroless: no shell. CI fails if the image grows past its size budget
(`ci.yml`, `BUDGET_MB`).
