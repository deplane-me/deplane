# Notices

Deplane is copyright 2026 Dale Salter, under the Functional Source License,
Version 1.1, ALv2 Future License (LICENSE.md). It includes data, fonts and
packages from others, under their own licenses:

## Data

- **Airports** (`backend/src/reference/data/airports.json`): built from
  [OurAirports](https://ourairports.com/data/), which is in the public
  domain, by `scripts/build-reference.ts`. Each airport's time zone is looked
  up from its coordinates with
  [@photostructure/tz-lookup](https://github.com/photostructure/tz-lookup)
  (CC0-1.0).
- **Airport layouts** (terminals, gates and the rest of an airport's
  airside, on the flight's map): from [OpenStreetMap](https://www.openstreetmap.org),
  © OpenStreetMap contributors, under the
  [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/)
  (ODbL). None of it is in this repo: each server fetches it at run time
  from the Overpass API, and the test layouts are made up. The code in
  `backend/src/airport-layouts/` is the method of the changes made to it
  (which features are kept, outlines joined, gate refs normalized, duplicates
  dropped), with no corrections by hand. The API sends the attribution with
  every layout, and the apps show it wherever one is drawn:
  docs/airport-layouts.md.
- **Airlines** (`backend/src/reference/data/airlines.json`): each airline's
  IATA and ICAO codes, name and country, written for Deplane, from no outside
  source.
- **Aircraft details** (`backend/src/reference/data/aircraft.json`): built
  from the US Federal Aviation Administration's
  [aircraft registry](https://www.faa.gov/licenses_certificates/aircraft_certification/aircraft_registry/releasable_aircraft_download),
  a public file, by `scripts/build-aircraft.ts`: US-registered airliners
  only, the planes their tail numbers were on before, and nothing of who owns
  them. How many of each type were delivered, and the airlines with the most
  (`backend/src/reference/data/aircraft-fleets.json`), and whose Boeing's
  customer codes are (`backend/src/reference/data/aircraft-customers.json`)
  are from Wikipedia, each page linked beside its figures. The airlines'
  names and colours are theirs, and are there to tell them apart.
- **Connection times** (`backend/src/reference/data/connection-minimums.json`):
  put together by hand for Deplane. Airlines' own figures are from their
  public pages, each linked beside them: docs/connections.md.
- **Coastlines** on the web UI's route map: [Natural
  Earth](https://www.naturalearthdata.com)'s 1:110m land (public domain),
  through [world-atlas](https://github.com/topojson/world-atlas) (ISC).
- **Flight data** comes at run time from FlightAware's AeroAPI, on the key
  of whoever runs the server, under FlightAware's terms. None of
  FlightAware's data is in this repo: the test records are made up in
  AeroAPI's shape. A server clears FlightAware's raw data 25 days after
  receiving it, as AeroAPI's licenses require within 30, and keeps its
  users' own flight logs, with each saved flight's times, gates, aircraft and
  seats: docs/flightaware-data.md says why, and that it's Deplane's reading
  of those licenses, not FlightAware's. That's a good-faith
  measure, not legal advice; each server's operator is the licensee,
  responsible for their own use. Airports or airlines
  a server fills in from AeroAPI, beyond the bundled ones, are refreshed or
  reduced to their codes on the same schedule. FlightAware and AeroAPI are FlightAware's trademarks;
  Deplane isn't affiliated with or endorsed by FlightAware.

## Fonts

The web UI bundles [Inter](https://github.com/rsms/inter) and
[JetBrains Mono](https://github.com/JetBrains/JetBrainsMono), through
Fontsource, both under the SIL Open Font License 1.1.

## Packages

The npm dependencies are each under their own license, which comes with
the package (`node_modules/<package>/LICENSE` in a checkout, and in the
image). The runtime ones are under permissive licenses (MIT, Apache-2.0,
ISC, BSD); `npx license-checker --production --summary` lists them. The Mac
app also bundles Node.js (MIT) and [Sparkle](https://sparkle-project.org)
(MIT).

The backend's general plumbing (`backend/src/core/`: setup, logging,
problem details, the database, API keys) and the repo's lint, format, hook
and commit-message config came from the author's own app template, and are
Deplane's own code, under its license, like the rest.

## Trademarks

"Deplane", its icon and deplane.me aren't covered by the license:
TRADEMARKS.md.
