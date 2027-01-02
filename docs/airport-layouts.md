# Airport layouts

The app can draw an airport's terminals and gates on the flight's map and
mark the flight's gate. The layouts come from
[OpenStreetMap](https://www.openstreetmap.org), fetched by each server
itself from the [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API).
Which airports: those its saved flights use, wherever they are, when their
layouts are good enough, and a built-in list ("Which airports", below).

## Which airports

A server fetches the layout of every airport a saved flight uses, in any
data source (Live, Preview, the mock): where it leaves from, where it's
going, and where it went instead once a diversion is known. That's decided
when a flight is saved, at each of its polls, and at a worker's start and
daily for every saved flight still polled (so flights saved before a server
had this get theirs too; `backend/src/airport-layouts/layout-queue.service.ts`).
An airport is queued only if it has no layout yet, its last fetch, kept or
not, is 30 days old, or it was fetched before layouts had a street side
("The street side", below) or their runways had names; and not again within a day of being queued (its
job is waiting, or ran out of tries). Never on a read.

A busy server (a public Preview Server, where anyone saves made-up flights)
mustn't flood Overpass: at most `AIRPORT_LAYOUTS_PER_DAY` airports (50 by
default) are brought in by flights in any 24 hours, counted from when each
was queued (`airport_layout_requests`); a refetch at 30 days counts as one.
The rest wait for the next day's check or a later save. The built-in list
isn't counted.

Every fetch is a job in one queue, one at a time, each 3 minutes after the
one before ("Refreshing", below), whatever brought it in.

The built-in list (`LAYOUT_AIRPORTS`) is always fetched, used or not: the
FAA's 30 large US hubs, each surveyed before it was
added: Atlanta (`KATL`), Dallas/Fort Worth (`KDFW`), Denver (`KDEN`), Chicago
O'Hare (`KORD`), Los Angeles (`KLAX`), New York JFK (`KJFK`), Las Vegas
(`KLAS`), Orlando (`KMCO`), Miami (`KMIA`), Charlotte (`KCLT`), Seattle
(`KSEA`), Phoenix (`KPHX`), Newark (`KEWR`), San Francisco (`KSFO`), Houston
Intercontinental (`KIAH`), Boston (`KBOS`), Fort Lauderdale (`KFLL`),
Minneapolis (`KMSP`), LaGuardia (`KLGA`), Detroit (`KDTW`), Philadelphia
(`KPHL`), Salt Lake City (`KSLC`), Baltimore (`KBWI`), Washington National
(`KDCA`), San Diego (`KSAN`), Washington Dulles (`KIAD`), Tampa (`KTPA`),
Nashville (`KBNA`), Austin (`KAUS`) and Chicago Midway (`KMDW`); and
Auckland (`NZAA`), its International and Domestic terminals. Honolulu
isn't one yet: OpenStreetMap maps its gates away from its terminals'
outlines, so none would have a terminal (and its layout isn't good enough).

## Good enough

Not every airport is mapped well enough to show a flight's gate. After it's
normalized, an airport's layout is served only when
(`backend/src/airport-layouts/verdict.ts`):

- it has at least 10 gates with a ref,
- at least 70% of them are in (or within 150 m of) a terminal, and
- at least one terminal has gates.

One that isn't is still stored, as checked, with why ("4 gate(s) with a ref,
under 10"), so it isn't fetched again for 30 days, and never served:
`Airport.layout` is null there. A layout that was served and fails a later
fetch stops being served, and the server logs why: the map got worse, and a
flight's gate placed on an old map that OpenStreetMap's mappers have since
changed is worse than none. Rows from before this check are served until
their next fetch judges them.

`cli layouts list` shows every airport the server has checked: whether it's
served, why not, its gates and when it was fetched:

```sh
npm run cli --workspace backend -- layouts list
```

## Where it comes from

For each airport in the list (`LAYOUT_AIRPORTS` in
`backend/src/airport-layouts/airports.ts`), one Overpass request asks for
every feature tagged `aeroway` = `terminal`, `gate`, `parking_position`,
`jet_bridge`, `apron`, `runway` or `taxiway` inside the aerodrome tagged with
the airport's ICAO code (`icao=KJFK`), and the doors within 20 m of its
terminals and the stations and taxi ranks within 300 m, with each one's
geometry and metadata
(`out geom meta`; `backend/src/airport-layouts/overpass.ts`). The request
names the server, `Deplane/<version> (+https://deplane.me)`, and may take 180
seconds.

The answer is reshaped by code, the same on every server
(`backend/src/airport-layouts/normalize.ts`, a pure function with its tests
beside it):

- **Terminals**: ways and multipolygon relations, a relation's member ways
  stitched into outlines and holes; named as tagged. A terminal whose every
  outline lies inside another terminal's is dropped: the same building mapped
  twice (at JFK, Terminal 8 is a multipolygon and its two buildings are also
  mapped as ways of their own). A multipolygon of several separate outlines
  is served as one area per outline, each with the relation's `id`.
  An unnamed terminal that touches a named one (overlaps it, shares an edge
  or a corner, or comes within 10 m of it) takes its name: a terminal's
  piers or wings mapped as outlines of their own, untagged (Melbourne's
  international piers, beside T2 - International), so their gates are the
  terminal's. Round by round, so a pier touching only a pier that took a
  name takes it too, and the nearest name along a chain wins. One touching
  several named ones takes the name of the one it shares the most edge with
  (its outline inside or within 10 m of the other's), then the one whose
  centre is nearest, then the lower id. One touching none stays unnamed.
- **Gates**: nodes with a `ref`, the ref trimmed, a leading "Gate " taken
  off, upper case, no spaces; of two with the same ref, the lower OpenStreetMap
  id is kept. Each gate's terminal is the one it's inside, else the nearest
  within 150 m, else none, by the names above (a pier's gates are its
  terminal's).
- **Stands** (`parking_position` with a `ref`, a node or a way's first point):
  kept only to place a gate no gate has (below), never drawn.
- **Jet bridges, runways, taxiways** as lines, with `width` in metres when
  it's tagged in metres, and their `ref` (a runway's 04L/22R, both its ends; a
  taxiway's letter), null when it has none; **aprons** as areas.
- Every point is `[longitude, latitude]`, to 6 decimals.

`dataAsOf` is the newest OpenStreetMap edit among the features kept.

OpenStreetMap tags more than passenger terminals `aeroway=terminal`: cargo
buildings, FBOs, connectors, baggage halls. A terminal area's `hasGates`
says whether it's one a flight leaves from: true when a gate's `terminal`
is its name. An app draws the others as plain buildings. It's worked out
when answering, from the stored gates.

The layout is stored in `airport_layouts` (`backend/src/airport-layouts/airport-layouts.table.ts`),
one row per airport: OpenStreetMap's data only. A flight's gate, which comes
from FlightAware, is joined to the layout when the API answers, never stored
with it, so the table holds nothing of FlightAware's and needs no retention
step (docs/flightaware-data.md).

## The street side

`doors`, `stations` and `taxis` are where a passenger comes in from the road
or the train, so the app can mark them on the map and say how far a gate is
from the way in. OpenStreetMap doesn't say which side of security a door or a
station is on, so it's worked out from what's round it, by the same rule
everywhere (`backend/src/airport-layouts/street.ts`, tested on made-up
airports), and what's in doubt is left out:

- **Doors**: nodes with `entrance` = `yes` or `main`, inside a terminal or
  within 20 m of its outline, with that terminal's name. Not one tagged as a
  loading dock, with a `network` (a station's own way in) or an `access` that
  keeps passengers out. Not one that opens on the airside: within 15 m of an
  apron, or 40 m of a gate or a jet bridge. That drops a few real doors where
  a gate is close behind the front of a small terminal. A door mapped once
  for each level it's on is served as often, at the same point.
- **Which terminals**: those with gates. Where none of those has a door but
  another building does, that building's instead: Denver's gates are in
  concourses out on the airfield, and its doors in Jeppesen Terminal, which
  has none.
- **Stations**: `railway` = `station`, `halt` or `tram_stop` with a
  `network`, the nearest of each network to each of those terminals, within
  300 m (so a car park's stop further along the line isn't one). One with no
  `network` is left out: it's mostly a train between gates, past security.
- **Taxi ranks**: `amenity` = `taxi` within 300 m of those terminals.

Many airports have none of these mapped, and their lists are empty. A layout
stored before a server asked for them has empty lists too, until its next
fetch, which is due at once.

## Where a flight's gate is

`gatePlace` on a flight's `departure` and `arrival`
(`backend/src/airport-layouts/gates.ts`) looks for the gate's name, normalized
the same way, on the end's airport's layout (where it lands for the arrival:
the diversion airport when diverted), in order:

1. a gate of that ref (`EXACT`);
2. a gate of that ref and one letter more, the lowest (`SPLIT`: JFK's gate 31
   is 31A to 31D);
3. a parking stand of that ref (`STAND`);
4. else null.

A gate mapped as several lettered positions in one ref (`31 A,B,C,D`, `3 A-B`)
counts as each of them: 31 matches it as 31A (`SPLIT`), and 31C as `EXACT`.

## Where a flight's terminal is

`terminalPlace` on `departure` and `arrival`
(`backend/src/airport-layouts/terminals.ts`) names the layout's terminal for
the end's terminal, so the app can show the terminal before a gate is known.
Only names of terminals with gates (`hasGates`) are considered, in order:

1. a terminal of the same name, case and spacing aside (`EXACT`);
2. "Terminal" and the flight's terminal, with any "Terminal", "Term" or "T"
   it starts with taken off (`NUMBERED`: 4 and T4 are Terminal 4; 1 is
   Terminal 1, never New Terminal 1);
3. the names holding "Terminal <it>" as whole words, case aside (`CONTAINS`:
   1 is SFO's Harvey Milk Terminal 1, 5 O'Hare's Terminal 5 - International;
   Terminal 10 isn't 1). Several are one terminal: Philadelphia's A is
   Terminal A - East and Terminal A - West, San Diego's 2 Terminal 2 East and
   Terminal 2 West. Else, for I or D (also Intl, International, Dom,
   Domestic), the names holding the word International or Domestic, as
   FlightAware names Auckland's terminals: I is its International Terminal
   (D still Terminal D first, where there's one);
4. the terminal of the gate `gatePlace` matched (`GATE`);
5. else null.

`name` is the one to show: the layout's name, or "Terminal <it>" when
several make it up (Terminal A). `names` is every layout name that makes it
up, the areas to light; `[name]` but for `CONTAINS`. When the airline's
terminal and its gate's terminal disagree, the airline's wins.

## The usual terminal

Days before FlightAware gives a flight's terminal, the server can say the one
its number usually uses: `usualTerminal` on `departure` and `arrival`, in
FlightAware's style (4, I, B), and `likelyTerminalPlace`, that terminal on the
layout as `terminalPlace` finds one (with no gate). Both are null once the
real terminal is known, or when there's no clear usual one.

It comes from the number's own last 10 days (`backend/src/flights/usual-terminal.ts`):
of its legs between the same two airports, not cancelled (nor diverted, for
the arrival), the most common terminal, at least two legs agreeing (one is
too thin to call usual), a tie going to the most recent. No rule guesses
from the route (international or domestic).

It costs one FlightAware call, so each saved flight gets one look at most,
decided when it's saved (or, for one saved before that, when a worker
starts, the looks a minute apart, else at its next poll): only while it
leaves more than 6 hours from now and an end has no terminal yet.
The look is one page of `/flights/{ident}` ($0.005), as tracking, tried 3
times at most; never again for that flight, whatever came of it. Why it
looked, or didn't, and what it found are in the audit trail (`usual.decided`,
`usual.looked`). What it found is FlightAware's data: cleared 25 days after it
came, or when the flight isn't polled any more (docs/flightaware-data.md).
On a Preview Server, and in Preview, the made-up flights fly the same
terminals every day, so a flight saved more than two days ahead shows its
usual terminal, for nothing.

The same look gives the usual runways: `usualRunway` on `departure` (the one
it takes off from) and `arrival` (the one it lands on), by the same rule, in
FlightAware's style (24L, 4R; OpenStreetMap may write 04R). They cost nothing
more. Unlike the terminals they're still given once the real terminal is
known: FlightAware names a runway only when it's been used. A flight that had
no look has none. The one it did land on is `arrival.runway`. Runways follow
the wind, so a usual one is a guess, and is to be shown as one.

## Refreshing

Each airport's fetch is a Graphile Worker job, `refresh-airport-layout`
(docs/DESIGN.md, "Airport layouts"). When a worker starts, and daily, every
airport in the list or used by a saved flight with no layout, one 30 days old
or one with no street side yet, gets one ("Which airports"), each 3 minutes after the last, in one queue (`airport-layouts`) so they run one at a
time: Overpass is a shared service run by volunteers. A fetch
that fails (Overpass busy, a timeout, an empty or partial answer) keeps the
layout the server has, and the job tries again, further apart each time; the
next day's check queues it afresh. A request never fetches: it reads the
table.

A layout is large: O'Hare's is about 350 KB of JSON as served. `/graphql`'s
answers are compressed for a client that accepts it (`Accept-Encoding`: br,
about 73 KB for O'Hare, or gzip, about 77 KB; `backend/src/server/graphql-http.ts`).

`AIRPORT_LAYOUTS=off` turns it off: nothing is fetched, and every `layout` and
`gatePlace` is null. `OVERPASS_URL` names another Overpass instance
(docs/server.md, "The environment"). Under tests and CI the app's fetch
refuses anything but this machine (`backend/src/airport-layouts/guard.ts`):
the tests' layouts are made up by hand in Overpass's shape
(`backend/test/support/overpass-fixture.ts`).

## The licence: what a server's operator owes

OpenStreetMap's data is under the
[Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/)
(ODbL), © OpenStreetMap contributors. A server that serves layouts:

- **Attributes.** The API sends `attribution` ("© OpenStreetMap
  contributors"), `attributionUrl` (https://www.openstreetmap.org/copyright)
  and `license` (`ODbL-1.0`) with every layout, and the app shows that text,
  linked, wherever a layout is drawn. A client of your own that draws a
  layout must too.
- **Shares alike.** The stored layout is a derivative database: OpenStreetMap's
  data, filtered and reshaped. Its method of making is the public code in
  `backend/src/airport-layouts/`, with no hand corrections, so anyone can
  make the same layout from OpenStreetMap. Don't add corrections of your own
  to the table; if you change the code, the ODbL asks you to offer your
  version of it, or the data it makes, to whoever you serve the layouts to.
- **Uses Overpass fairly.** One request per airport a month is far inside the
  public instance's [usage policy](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html).
  For many airports, run your own instance and set `OVERPASS_URL`.

That's a good-faith reading, not legal advice: each server's operator is
responsible for their own use.

## When an airport looks wrong

Measure before guessing. Four commands, against the server's database
(`npm run cli --workspace backend -- layouts <command>`):

- `layouts matches [--days 30] [--source live] [ICAO...]`: how real flights'
  gates and terminals matched, per airport. Each time an ingest brings an end
  a gate or terminal that's new or changed (once per value per leg, not every
  poll) at an airport with a usable layout, the matcher's outcome is counted
  (gate: EXACT, SPLIT, STAND or none; terminal: EXACT, NUMBERED, CONTAINS,
  GATE or none; a usual terminal at its look the same), and for a none the
  value's shape: each digit 9, each letter A, the rest as it is ("A-12" is
  `A-99`, "T1" `A9`). Only counts and shapes are kept, by airport, data
  source and day (`layout_match_stats`, 180 days): never the value, so
  nothing of FlightAware's (docs/flightaware-data.md). The report gives the
  rates by outcome and the shapes nothing matched; the same counts go out as
  the `flights.layout.matches` metric.
- `layouts census [--json out.json] [--against previous.json] [--fetch] [ICAO...]`:
  the stored layouts as the matchers see them: gates, those outside any
  terminal, duplicate refs, terminals with and without gates, unnamed ones,
  the size served; the gate ref shapes, flagging any no rule is for; the
  terminal names and what each probe (1 to 9, A to F, I, D, T1, and each name
  itself) reaches, flagging names nothing reaches and probes that reach
  several; and the verdict. `--json` writes it, `--against` an earlier one's
  JSON prints only what changed per airport. To check a matcher change across
  every airport: census to a file, change, census `--against` that file, read
  the diff. The JSON is OpenStreetMap's data, reshaped: keep it outside the
  repo. `--fetch` fetches the named airports fresh instead (never under tests).
- `layouts sheet out.html`: one page with a small drawing of every usable
  airport, terminals with gates lit and named, the others dim, gates as dots,
  those outside every terminal in red.
- `layouts list`: every airport checked, and why one isn't served.

An oddity found becomes a made-up fixture in the matcher's spec first
(`terminals.spec.ts`, `gates.spec.ts`, `normalize.spec.ts`), then a generic
fix: no airport's or terminal's name in the code. When unsure, show less:
no gate on the map beats a wrong one. A problem in the data is fixed in
OpenStreetMap (below).

## A wrong gate

Fix it in OpenStreetMap: edit the gate's node (its `ref`, or where it is) or
the terminal's outline at https://www.openstreetmap.org, as any mapper
would. Deplane never corrects a layout by hand. Every server picks the change
up at its next fetch, within 30 days; an operator in a hurry can delete the
airport's row in `airport_layouts` and restart, and the start's check fetches
it again.

## Adding an airport

An airport a saved flight uses is fetched anyway, and served if it's good
enough. To have one fetched whether or not a flight uses it, first see what
OpenStreetMap has for it, with no database and nothing stored:

```sh
npm run cli --workspace backend -- layouts check KXYZ
```

It fetches the airport from Overpass (`OVERPASS_URL`) as a server would and
prints how many elements came, the data's date, its gates and how many of
them are in a terminal, its stands, the size the API would serve (and
gzipped), each terminal name with its gates or "no gates" (drawn as a
building), and the verdict a server would reach: "usable", or "not usable"
and why ("Good enough", above). It's worth adding when it's usable. The airport
needs an aerodrome in OpenStreetMap tagged with that `icao`.

Then add its ICAO code to `LAYOUT_AIRPORTS` in
`backend/src/airport-layouts/airports.ts`: each server fetches its layout at
its next start or daily check.
