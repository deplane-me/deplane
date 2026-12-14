# Configuration

For automation and advanced setups. You don't need any of this to start: a
server runs with no settings at all, on Preview's made-up flights, and the
FlightAware key, the spend caps and pairing are all in the web UI (or the
Mac app's Settings).

Everything else is an environment variable. docs/server.md, "The
environment", has the full table, and `backend/.env.example` lists every
variable with its default and what it does.

## Where settings go

- **Docker** (`platforms/docker/compose.release.yaml`): a file named `.env`
  beside `compose.yaml`, one `NAME=value` a line. It's optional; compose
  starts without it. Restart with `docker compose up -d` after a change.
  The image's tag, `latest` (each release), is in `compose.yaml`'s `image:`
  (docs/releasing.md, "Which tag to run").
- **Kubernetes** (`platforms/kubernetes/`): `deployment.yaml`'s
  `env`, a value or a `secretKeyRef` for anything secret.
- **The Mac app**: its Settings. It sets the variables itself.
- **From a checkout**: `backend/.env` (copy `backend/.env.example`), read by
  `npm run dev` (docs/development.md).

## The FlightAware key

The web UI's Settings › FlightAware saves
the key in the server's database. `AEROAPI_KEY` from the environment is a
fallback: a key saved in the UI takes precedence, and forgetting the saved
key falls back to the environment's. The same goes for the spend caps
(`AEROAPI_MONTHLY_CAP_USD`, `AEROAPI_DAILY_CAP_USD`,
`AEROAPI_HOURLY_CAP_USD`): the UI's, else the environment's, else $5 a
month, $2 a day and $0.50 an hour.

docs/server.md, "What it costs", has what a flight costs to follow.

## The settings you're most likely to want

| Variable                     | What it's for                                                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `AEROAPI_KEY`                | A FlightAware key from a secret store, for automated installs. The UI's key wins                                         |
| `AEROAPI_*_CAP_USD`          | The spend caps, as above                                                                                                 |
| `FLIGHT_PROVIDER`            | `auto` (the default: FlightAware while there's a key, made-up flights while there's none), or always `aeroapi` or `fake` |
| `PUBLIC_URL`                 | The https address the server is reached at, put in pairing links beside its Iroh ticket                                  |
| `SERVER_NAME`                | What the app calls this server                                                                                           |
| `PORT`                       | The port to listen on: 3375 unless set                                                                                   |
| `DATABASE_URL`               | Postgres. Or `DATABASE=pglite` for no Postgres server (docs/server.md, "Run it without Postgres")                        |
| `IROH`                       | `on` so the phone reaches the server over Iroh, with no open port or domain (the published setups set it)                |
| `OPEN_ACCESS`                | `on` lets anyone who can reach the server in with no sign-in: only on a network you trust                                |
| `PUSH`                       | Where notifications go: Deplane's relay by default, `apns` with your own APNs key, or `off` (docs/server.md, "Pushes")   |
| `APNS_TOPICS`                | More of your team's apps to push to with `apns`, as bundle ids (docs/server.md, "More than one app")                     |
| `FLIGHTAWARE_RETENTION_DAYS` | Days FlightAware's raw data is kept from when it came: 25 unless set, at most 30 (docs/flightaware-data.md)              |
| `UPDATE_CHECK`               | `off` stops the server asking GitHub every hour whether a newer release is out (below)                                   |
| `AIRPORT_LAYOUTS`            | `off` stops the server fetching airports' terminals and gates from OpenStreetMap (below)                                 |

## Airport layouts

The server fetches airports' terminals and gates from OpenStreetMap, through
the public Overpass API: the large US hubs' when it first starts, and any
airport a saved flight uses, then every 30 days, so the app can show the
flight's gate on the map where the airport is mapped well enough. The request
names the airport only; nothing about you, your flights or the server goes
with it. `AIRPORT_LAYOUTS=off` turns it off, `AIRPORT_LAYOUTS_PER_DAY` (50)
caps the airports flights bring in a day, and `OVERPASS_URL` names another
Overpass instance: docs/airport-layouts.md.

## Update check

The server asks GitHub for this repository's latest release every hour,
so Settings › Server (and `serverInfo { updates }` in the API) can say when
a newer one is out. It only says: the server never updates itself. The
request is a plain HTTPS request for the list of releases; nothing about
you, your flights or the server goes with it. `UPDATE_CHECK=off` turns it
off (docs/server.md, "Upgrading").

## Telemetry

Off by default. `OTEL_EXPORTER_OTLP_ENDPOINT` (and OpenTelemetry's other
standard `OTEL_*` variables) sends the server's traces, logs and metrics to
an OpenTelemetry backend of your choosing, with keys, codes and tokens
redacted first: docs/telemetry.md.
