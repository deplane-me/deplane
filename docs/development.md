# Development

Running Deplane's backend from a checkout, for working on it. Running a
server for yourself is docs/server.md; the API is docs/api.md; working in
this repo (the checks, the tests, git) is AGENTS.md.

The backend is NestJS and Postgres; its general plumbing (the environment,
setup, logging, problem details, serving the web UI, the database and API
keys) is `backend/src/core/`, and the app is built on it. One deployment,
one owner: saved flights belong to the deployment, and an API key is the only
access control. The flight data comes from FlightAware's AeroAPI (v4, a
Personal key: $5 of calls free a month, 10 result sets a minute, no alerts),
or from a fake provider that makes up flights so everything runs with no key
at all.

## Run it

With Docker, on the fake provider:

```sh
npm ci
npm run compose -- --profile app up --build --wait      # Postgres and the app on :3375
npm run compose -- exec app /nodejs/bin/node dist/cli.js api-keys create --name phone --scope flights
```

(`npm run compose --` is `docker compose -f platforms/docker/compose.yaml`:
the Docker files are in `platforms/docker/`, platforms/README.md.)

The last line prints a key (`sk_…`), once. (For the phone, pair it instead:
docs/server.md, "Pair your phone".) Then:

```sh
curl -s localhost:3375/graphql -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $KEY" \
  -d '{"query":"{ flightsByNumber(airline: \"UA\", number: \"60\", on: \"2026-11-27\") { id phase departure { scheduledOut } } }"}'
```

http://localhost:3375 is the web UI (frontend/DESIGN.md): a sidebar with the
server's status, the tracked flights and the pages (Overview, Flights,
Spend, Activity, Phones, Settings), kept up to date by `GET /api/events`.
`?mode=preview` shows Preview. Here it needs no sign-in: compose.yaml sets
`OPEN_ACCESS=on` (its default is off), so a request with no key is let in, from
this machine only. To try the sign-in, start it with
`OPEN_ACCESS=off npm run compose -- --profile app up --build --wait`: the page
asks for a pairing code, and the first start prints one in
`npm run compose -- logs app` (docs/server.md, "Sign in to the web UI").
`WEB_UI=off` leaves the web UI out (the Mac app has its own window).

Without Docker for the app: `npm run db:up`, then `npm run dev` (the backend
on :3375, the page on http://localhost:5173, which passes `/graphql`, `/api`
and `/health` to the backend), with `OPEN_ACCESS=on` unless you set it
(`OPEN_ACCESS=off npm run dev`). The backend needs `DATABASE_URL` for that
Postgres: uncomment it in `backend/.env` (a copy of `backend/.env.example`),
or `DATABASE_URL=postgres://app:app@localhost:5432/app npm run dev`. Without
it the backend starts with no database, and the page shows errors. The key from `npm run cli --workspace backend --
api-keys create --name phone --scope flights`.

The fake provider's flights (`backend/src/providers/fake/templates.ts`) run
every day at fixed local times, worked out from the clock: UA 60 SFO–MEL
22:55 with its plane flying in on UA 1176, UA 2012 EWR–SFO late with a gate
change, DL 671 (sold as AF 2390, KL 6037), WN 1234 (two legs, one plane),
AA 100 (cancelled 5 hours before), AS 330 (diverted to Oakland), TP 202, and
UA 2106–2121, SFO–LAX every hour, so some flight is always in each phase.
Any other number (1 to 99999) of an airline the reference seed knows is made
up from it (`backend/src/providers/fake/synthesized.ts`), the same every time:
DL 99999 flies the same route at the same time every day between two of the
catalog's airports, and each day it's on time (about 75 %), delayed (20 %),
cancelled (4 %) or diverted (1 %). An unknown airline still finds nothing.

## Checks and tests

`npm run check:affected` runs the checks for what you changed, and
`npm run check` runs them all; the lefthook hooks run them before a commit
and a push. AGENTS.md, "Before you say it's done", says what they cover and
how the tests are written. Their config is all in the repo: `lefthook.yml`
(the hooks), `.oxlintrc.json` (lint), `.oxfmtrc.json` (format), the
`tsconfig.json` files, and `scripts/commit-message.ts` (the commit-message
check).

`npm ci` installs everything from the public npm registry alone: there are
no private packages, tokens or mirrors to set up. (CI points
`NPM_CONFIG_REGISTRY` at a caching mirror of it; nothing in the repo needs
one.)

The Mac app (`platforms/macos/`) is Swift and builds with Xcode:
platforms/macos/README.md says how.

## More

- docs/server.md: running and configuring a server (PGlite, the Mac app,
  Iroh, pairing, pushes, the audit trail, the environment, what it costs).
- docs/api.md: the API, its data sources, the AeroAPI mock and Preview
  Servers.
- docs/DESIGN.md: the data model and the pipeline (observations, state,
  changes), and why.
- docs/status.md: what isn't verified yet, and the known gaps.
- AGENTS.md: working in this repo.
