# The API

How the iPhone app, the web UI and the Mac app talk to a Deplane server.
Running one is docs/server.md.

`POST /graphql` with `Authorization: Bearer sk_…` (a key with the `flights`
scope). The schema is `backend/schema.graphql`, printed from the code; the
contract with the app is `backend/test/fixtures/contract.graphql`, and a test
fails if the schema stops serving any of it. Introspection is on. `GET
/health` needs no key, nor does `POST /api/pair` (a pairing code's redeem:
docs/server.md, "Pair your phone"; the web UI signs in with it too, sending
`client: "browser"`, which names the key `browser: …`), nor `/api/trial` on a
trial server ("Trials", below). With `OPEN_ACCESS=on`
(off by default) a request with no key is let in as well, but not over Iroh.
The template's REST routes for keys stay
under `/api/api-keys` (`/api/docs`).

Which API a server speaks: `GET /api/info` (no key, over any route),
`POST /api/pair`'s `server`, and `apiVersion` on `/health` (GraphQL's
`serverInfo { release }` is the release people see). An app may say
which it is in `X-Deplane-App`, and one too old for the server is refused
with `APP_TOO_OLD`. docs/api-versioning.md is the whole of it: what the
numbers mean, when they change and what the app does about them.

Whether a newer release of the server is out: `serverInfo { updates { status
latest { version url } releasesBehind problem } }`. The
server asks GitHub itself every hour (`UPDATE_CHECK=off`: never) and
keeps the last answer that worked; `status` is `UP_TO_DATE` (the latest
release, or a build of main from the commit its tag points at), `AVAILABLE`
(`latest` is newer; `releasesBehind` counts the releases since this one, never merges), `AHEAD` (a build of main, newer than the latest
release), `CHECKING` (just started), `OFF` or `UNKNOWN` (GitHub offline or
rate-limited before any answer, with `problem` saying why). An app treats a
status it doesn't know as `UNKNOWN`. It informs only: the server never
updates itself (docs/server.md, "Upgrading").

How reliably the server has been up, the last 30 days, from its own
heartbeat (docs/server.md, "Uptime"): `serverInfo { uptime(timeZone:
"America/New_York") { since recordingSince percent upMinutes downMinutes
downtimeCount days { date upMinutes downMinutes } downtimes { from to minutes
} } }`. The days are the 30 local days to today in `timeZone`
(an IANA zone, UTC by default; anything else is `BAD_INPUT`), oldest first, so
an app asks in the phone's own zone and its columns and dates agree with the
times it shows; today is so far. `percent` is up minutes over up and down
ones, unrounded (round it down to show it, so a short outage never reads as
100%); `null` with nothing recorded. `since` is when the server came up this
time, `recordingSince` the first minute it has a record of: days before it are
0 and 0, nothing recorded, not up. `downtimes` are the latest 20, newest
first, each whole (an outage that began before the 30 days keeps its
`from`), and `downtimeCount` counts them all. `uptime` is `null` on a server with no database;
a server without the field doesn't record its uptime. Owners, members and a
Preview Server's callers can all read it, like the rest of `serverInfo`.

The process answering is `serverInfo` too: `build` (the image tag, as
`/api/info` says it), `startedAt`, `openAccess` (`OPEN_ACCESS=on`), and,
for whoever may manage the server (`viewer.canManageServer`; null for anyone
else), `runningAs` ("Kubernetes · pod deplane-7c9d4b-x2k8q") and `database`
("PostgreSQL 17.6 · deplane-db-rw", never its user or password).

Pushes: the app registers its device and Live Activities with
`registerDevice` and `registerLiveActivity`, giving a server that pushes
through a relay the relay's handles rather than its device tokens.
`pushRegistration` says which a server wants, and its `topics` every app it
pushes to (a second app registers its own bundle id as `registerDevice`'s
`topic`); docs/PUSH-CONTRACT.md is the whole of it, and relay/README.md the
relay's own API.

`GET /api/events` (the same key, `flights` scope; `X-Flights-Mode` as on
GraphQL) is Server-Sent Events saying when something changed, so a client
reads again instead of polling: `event: changed` with
`data: {"topics":["flights","usage","audit"]}`, once per burst (changes are
gathered for 250 ms), and a `: heartbeat` comment every 15 s. Topics:
`flights` (saved flights, polls, ingests), `usage` (provider calls),
`phones` (pairing, devices), `iroh` (the phone's connections) and `audit`
(any event in the trail). The event carries no data: read it with GraphQL.
It's in process (`backend/src/events/`): the audit trail publishes each
event it writes, so it works on Postgres and PGlite alike, for the one
replica. The Deplane Server Mac app keeps its window current with it, and
the iPhone app its saved copy of `myFlights` (docs/EVENTS-CONTRACT.md: the
topics it acts on, over HTTPS and Iroh, and the silent refresh push).

## Searching

Two queries find flights to add; neither saves anything, and the same search
again within 6 hours is answered from the cache (docs/server.md).

- `flightsByNumber(airline, number, on)`: a number's legs on its local
  departure date.
- `flightsByRoute(origin, destination, on)`: the flights from one airport to
  another on the origin's local date. FlightAware lists a
  day's departures 15 to a page, and a route is asked for 2 pages (30
  flights), enough for nearly every pair of airports. Always send
  `destination`: it's optional only for iOS 1.0, whose search to anywhere
  gets the day's first 45 flights (3 pages). At a busy airport (Atlanta has
  about 1,000 departures a day) that cuts the day short with nothing to say
  so. The web UI and the Mac app have no route search.

## Airport layouts and the gate on them

An airport's terminals, gates, jet bridges, aprons, runways and taxiways
from OpenStreetMap, where the server has them (the 30 large US hubs and Auckland; null elsewhere,
and with `AIRPORT_LAYOUTS=off`), and where a flight's gate is on them
(docs/airport-layouts.md says where they come from and how gates are
matched). Added fields: no API version change.

```graphql
# Airport.layout: AirportLayout
#   attribution attributionUrl license — show "© OpenStreetMap contributors",
#     linked to attributionUrl, wherever the layout is drawn
#   dataAsOf (the newest OpenStreetMap edit in it) fetchedAt
#   terminals aprons: [LayoutArea!]!   { id name rings hasGates }
#   gates: [LayoutGate!]!              { id ref terminal coordinates }
#   jetBridges runways taxiways: [LayoutLine!]!  { id points widthMeters }
#   doors: [LayoutDoor!]!              { id terminal coordinates }  from the street
#   stations: [LayoutStation!]!        { id name network coordinates }
#   taxis: [LayoutTaxiRank!]!          { id name coordinates }
# Departure.gatePlace, Arrival.gatePlace: GatePlace
#   { ref terminal coordinates match }  match: EXACT | SPLIT | STAND
# Departure.terminalPlace, Arrival.terminalPlace: TerminalPlace
#   { name names match }  match: EXACT | NUMBERED | CONTAINS | GATE
# Departure.usualTerminal, Arrival.usualTerminal: String
# Departure.likelyTerminalPlace, Arrival.likelyTerminalPlace: TerminalPlace
{
  flight(id: "DAL671-KJFK-2026-11-27") {
    origin {
      layout {
        attribution
        attributionUrl
        terminals {
          id
          name
          rings
        }
        gates {
          ref
          terminal
          coordinates {
            latitude
            longitude
          }
        }
      }
    }
    departure {
      gate
      terminalPlace {
        name
        match
      }
      gatePlace {
        ref
        terminal
        match
        coordinates {
          latitude
          longitude
        }
      }
    }
  }
}
```

Points are `[longitude, latitude]`. A `LayoutArea`'s first ring is its
outline, any others holes; a multipolygon of several outlines comes as one
area per outline, each with the same `id` (the OpenStreetMap element:
`way/284907685`, `relation/9`, `node/123`). `gatePlace` is null when the end
has no gate or its airport no layout, or the gate isn't on it; the arrival's
is on the airport it lands at (the diversion airport when diverted).
`terminalPlace` is the layout's terminal (its `LayoutArea.name`) that the
end's terminal names ("4" → Terminal 4), else the matched gate's; null when
neither finds one, so the app can show a terminal before the gate is known.
`names` is every layout name that makes it up, the areas to light
(Philadelphia's "A": `name` Terminal A, `names` Terminal A - East and Terminal
A - West). `hasGates` on a terminal area says whether a gate is in it: one
without is cargo, an FBO or a connector, drawn as a plain building, never
named or framed. Answers are compressed (br or gzip) for a client that sends
`Accept-Encoding`.

`usualTerminal` is the terminal the flight's number usually uses there, from
its last 10 days, in FlightAware's style (4, I, B), while the real one isn't
known; null once it is, or when there's no clear usual one. Show it as
"usually", never as the terminal. `likelyTerminalPlace` is that terminal on
the layout, as `terminalPlace` finds one with no gate. A server works it out
once per saved flight, when it's saved days ahead (docs/airport-layouts.md,
"The usual terminal"); reading it never calls FlightAware.

An app asking a server older than these fields gets a validation error: ask
again without them.

## Data sources: Live and Preview

The app picks a data source for its flights: Live (real flights, billed) or
Preview (made-up flights, free, so the app can be tried), and Preview comes
from here. Header `X-Flights-Mode: preview` on any GraphQL request answers
from the backend's built-in preview data (its fake provider) instead of the
real provider. Absent or `live` is Live. The two are separate data
sources: flights saved in one never show in the other, Preview never calls
or bills the real provider, and `usage` in Preview reports Preview's own
(free) calls. Any other value is `BAD_INPUT`. The same API key works for
both.
`serverInfo.dataSources` lists what the server offers (`LIVE` only with a
FlightAware key, `PREVIEW` always, `MOCK` while the AeroAPI mock is on).

```sh
curl -s localhost:3375/graphql -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $KEY" -H 'X-Flights-Mode: preview' \
  -d '{"query":"{ myFlights { flights { id phase } past { id } } usage { flightData { name } spentUsd calls } }"}'
```

Preview is never empty: on its first request each day (midnight in San
Francisco) it saves the fake's interesting flights as they are then (one in
the air, UA 2012 late with a gate change, UA 60 later, AS 330 diverted,
AA 100 cancelled, two from two days ago for `past`), and takes off the
previous days' seeded ones. Flights you save in Preview stay; a seeded one
you take off stays off that day. Its flights are polled like live ones, by
the fake, whatever `FLIGHT_PROVIDER` is. The web UI shows Preview with
`?mode=preview` in its URL. docs/DESIGN.md, "Data sources", says how the data sources are kept apart.

## The AeroAPI mock

`X-Flights-Mode: mock` is a third data source: AeroAPI's real adapter, priced and
capped, but answered by a mock of AeroAPI in the backend
(`backend/src/aeroapi-mock/`, its README.md) whose flights move with the
clock through every phase, with delays, gate changes, cancellations and
diversions, and FlightAware's own lags. Its data is in the Postgres schema
`aeroapi_mock`; its admin API, at `/api/aeroapi-mock`, makes flights and
announcements and shows what it served. Nothing in it reaches FlightAware.

Errors carry `extensions.code`: `NOT_FOUND`, `BAD_INPUT`, `BUDGET_EXHAUSTED`,
`RATE_LIMITED`, `PROVIDER_UNAVAILABLE`, `UNAUTHENTICATED` (a 401),
`FORBIDDEN` (below, "Who's asking"; on a Preview Server with
`extensions.previewOnly: true`, below), `APP_TOO_OLD` (a 400:
docs/api-versioning.md), and, for a trial only, `FLIGHT_LIMIT` and
`TRIAL_FULL` (below, "Trials"). `PREVIEW_ONLY` is no longer sent. Each `message` is a sentence the app can show.

## Who's asking

`viewer` says who a request comes from and what they may do, so a client
hides what it would only be refused:

```graphql
type Viewer {
  keyId: ID # the request's API key id; null with no key (open access)
  userId: ID! # the user asking
  name: String!
  role: UserRole! # OWNER or MEMBER
  canManageServer: Boolean!
  trial: ViewerTrial # a trial's flights ("Trials", below); null for everyone else
}
type Query {
  viewer: Viewer!
}
```

- `keyId` is the id of the API key the request came with: the same id as
  `pairedDevices { keyId }` lists. It is null for a request with no key, let
  in by `OPEN_ACCESS` (the web UI's). Never the key itself.
- `userId` is the user asking ("Users", below): the key's user, or the
  owner for a request with no key. It's the same for every device of the
  user's, for as long as they're on the server. `name` is what the owner
  called them ("Owner" for the owner), `role` `OWNER` or `MEMBER`.
- `canManageServer` is whether the caller may manage the server: its
  settings (the FlightAware key), spend caps, usage, the audit trail, API
  keys and paired devices, the people on it, and pairing other people's
  phones. It's true for the owner only (every key from before users is the
  owner's, as is an open-access request), and false for everyone on a
  Preview Server ("A Preview Server", below).
- When it's false, the app hides or disables those controls (Settings'
  FlightAware key, spend caps, paired devices, "Pair another phone") rather
  than letting them fail.

`FORBIDDEN` is the caller being known but not allowed (a 403's meaning,
where `UNAUTHENTICATED` is a 401's). It answers a write to a device
another user's key registered ("This device is registered by another key.": below,
"Devices and their keys"), and a member asking for what only the owner may
do, with the `message` "Only this server’s admin can do this.". It comes back in `errors` beside the
request's other fields, with HTTP 200 like the other codes, not as an HTTP 403. The app shows its `message` as it is, and doesn't treat it as a wrong
key: the key works, it just can't do that.

A key without the `flights` scope is still `UNAUTHENTICATED` with a 401
("This API key lacks the scope flights."), as the app's contract has it: such
a key can do nothing at all on the API, so to the app it is a wrong key.

## Users

A server has one owner, who set it up, and the members the owner invites,
each with flights of their own (docs/DESIGN.md, "Users"). Every API key is
one user's. Keys from before users, from the CLI, scripts and the Mac app,
and requests with no key (`OPEN_ACCESS`), are the owner's.

- **Each user's own:** `myFlights` (its `flights` and its `past`, the
  Logbook), `addFlight`, `removeFlight`, and `flight.saved`, which is
  whether the caller has it saved. Each user's Preview is seeded for them.
  Two users saving the same flight share it underneath: it's polled once for
  both, and tracked until the last of them takes it off. Neither sees the
  other's list.
- **Each user's own pushes and events:** a device is the user of the key
  that registered it, and gets only that user's flights' pushes and Live
  Activities (docs/PUSH-CONTRACT.md, "Whose pushes a device gets").
  `GET /api/events` tells a user `flights` only for their own flights (and
  their own changes), and a member nothing else: `usage`, `phones`, `iroh`
  and `audit` are the owner's.
- **What a member may use:** `myFlights`, `flight`, `flightsByNumber`,
  `flightsByRoute`, `addFlight`, `removeFlight`,
  `serverInfo`, `viewer`, `pushRegistration`, `pushStatus`,
  `registerDevice`, `setDeviceNotify`, `removeDevice`,
  `registerLiveActivity`, `endLiveActivity`, `testNotification`,
  `reportClientEvents`; `createPairing` and `pairing` (another device of
  their own, below); and friends' flights: `friendsFlights`, `shareFlight`,
  `followSharedFlight`, `unfollowFlight`, `revokeInvite` (their own shares),
  `people`, `shareFlightWith`, `unshareFlightWith` and `setFlightForFriend`.
  Every other field (settings, spend and caps, usage, the audit trail, keys,
  paired devices, the people and invites, Iroh, the mock's controls, setup
  status) answers a member `FORBIDDEN`, "Only this server’s
  admin can do this.", before it reads its arguments
  (`backend/src/users/member-guard.ts`;
  `backend/test/member-leak.e2e-spec.ts` runs every field), and so does any
  field added later until it's listed. `/api/aeroapi-mock` answers a
  member's key with a 403.

## Invites

The owner invites a friend; the friend's phone redeems the invite for a
member account and a key of its own (`backend/src/invites/`).

```graphql
createInvite(name: String, expiresInDays: Int, flightIds: [ID!]): CreatedInvite! # owner only
type CreatedInvite { id: ID! code: String! link: String! shareUrl: String! expiresAt: DateTime! }
```

- `link` is the app's pairing link with an `invite` marker:
  `deplane://pair?code=K7QM-3XPD-9T4B&invite=1&ticket=<iroh ticket>&url=<https url>`
  (`ticket` and `url` when the server has them, each percent-encoded).
- `shareUrl` is the same, for sending: `https://deplane.me/join#` and the
  link's query (`code=…&invite=1&ticket=…&url=…`) after the `#`. A browser
  never sends what's after `#`, so no server sees the code, deplane.me's
  included; the page (deplane-me/website's `join.html`) turns it back into
  the `deplane://` link for its "Open in Deplane" button. The server needn't
  be on the internet: the app reaches it over Iroh with the ticket
  (docs/server.md, "Iroh").
- An invite's `shareUrl` also says, after the `#`, what the app (and the
  join page) may show before the code is redeemed: `server` (the server's
  name), `by` (the owner's first name, once the owner has one:
  `renameUser`; not the default "Owner") and `fns` (the numbers of the
  flights it shares too, comma-separated: `UA 60,BA 286`). Shown only,
  never trusted: the redeem's answer is what's so.
- **Sharing flights too** (added): `flightIds` are flights of the owner's
  (saved, in the request's data source, not done; at most 10) that whoever
  redeems the invite follows as soon as they join, as a flight share's new
  member follows its flight ("Sharing a flight", below). `BAD_INPUT`, naming
  the flight, for one the owner hasn't saved or that's done. The redeem's
  `follows` lists them.
- A code works once, for `expiresInDays` (7 by default, 1 to 30), and is
  kept only as its SHA-256. `invites` (owner) lists every invite and share,
  open or not, with who redeemed each; `revokeInvite(id)` ends one now.
- **Redeeming** is `POST /api/pair` with the code, as pairing is
  (`{ code, deviceName }`, no key): the answer is pairing's, plus
  `user: { id, name, role: "MEMBER" }` (the member the phone now is; null
  for a pairing code, the owner's phone), `follow` (a flight share's,
  below; null otherwise) and `follows` (added: every flight the new member
  now follows from the code, a share's one or those an invite shares too;
  empty for none). The member's name is the invite's (else the
  phone's). Redeems are limited to 20 an hour per client address (over Iroh,
  every phone is one address), besides pairing's own limit; past it,
  `RATE_LIMITED` (a 429).
- **Another device of a member's own:** `createPairing` by a member makes a
  code like any pairing code (10 minutes, once), whose redeem is another key
  for the same member, not a new one; its link has no `invite` marker.
  `pairing(id)` answers a member for their own codes only.
- **The people:** `users` (owner): everyone, the owner first, with how many
  devices each has (`deviceCount`), and how many Live flights each has saved
  (`flightCount`: a count, never which). `renameUser(id, name)` (owner) renames anyone, the
  owner too: what People, a friend's flight, and an invite's `by` call
  them (trimmed, at most 60 characters; `BAD_INPUT` for an empty name). `removeUser(id)` (owner) removes a member for good: they
  can't sign in again (their keys are revoked and refused at once), their
  devices are taken off with their Live Activities, their saved and followed
  flights are deleted (each polled on only if someone else has it), and
  their invites and shares are revoked, which takes the shares' follows off.
  The user stays, marked removed, as the record of who they were. The owner
  can't be removed (`BAD_INPUT`).

## Sharing a flight: friends' flights

Any user can share a flight they have saved; whoever redeems the share
follows it. A followed flight is kept apart from the follower's own: it's
never in `myFlights` (nor its `past`), only in `friendsFlights`.

```graphql
shareFlight(flightId: ID!): CreatedInvite!
followSharedFlight(code: String!): FriendFlight! # a user who has a key here
unfollowFlight(flightId: ID!): Boolean!
friendsFlights: [FriendFlight!]!
type FriendFlight { flight: Flight! sharedBy: PersonRef! followedAt: DateTime! }
type PersonRef { id: ID! name: String! }
# Flight.followers: [PersonRef!] — for the owner, and the user who shared it; null for anyone else
# Viewer.canShareFlights: Boolean!
```

- `shareFlight` answers as `createInvite` does, its `link` with the flight
  too: `deplane://pair?code=…&invite=1&flight=UAL60-KSFO-2026-11-27&ticket=…&url=…`.
  Its `shareUrl` adds what deplane.me/join shows of the flight, from the
  fragment only (nothing is fetched): `fn` (`UA 60`), `from` and `to`
  (airport codes), `fromCity` and `toCity`, `date` (`YYYY-MM-DD`) and `by`
  (the sharer's first name). Flight ids are natural keys, the same on every
  server (`UAL60-KSFO-2026-11-27`).
- A share works for up to the owner's limit of **new** phones (10 by
  default; `friendSettings`, `setFriendSettings(input: { shareMaxUses })`),
  until a day after the flight is done or 7 days, whichever is first. The
  sharer or the owner can revoke it (`revokeInvite`), which takes its
  follows off. A member may share only while the owner lets friends share
  (`friendsCanShare`, on by default; else `FORBIDDEN`); every account a
  share makes is a member of the owner's server. `viewer.canShareFlights`
  says whether the caller may. `BAD_INPUT` for a flight the caller hasn't
  saved.
- **A new phone** redeems the share at `POST /api/pair`: a new member and a
  key, and the follow, in one transaction; the answer's `follow` is
  `{ flightId, sharedBy: { id, name } }`, so the app can open the flight
  straight away (in Friends), and `server.name` names the server.
- **A phone with a key here already** (the owner's, or a member's: the app
  recognises the server by its `serverInfo.id`, or the link's Iroh ticket)
  calls `followSharedFlight(code)` with its own key instead: no new account,
  and no new phone's place used. `BAD_INPUT` for a code that isn't a good
  share, or the caller's own.
- `friendsFlights`: the caller's followed flights still to finish, or
  finished in the last day, soonest first; older ones drop off (and stay
  followed, quietly, until unfollowed or the share is revoked). A user who
  has a flight both saved and followed (they're on it too) sees it in both.
- A followed flight is a shared leg like any other: polled once for its
  savers and followers alike. Its alerts and Live Activities go to its
  followers too, marked as a friend's (docs/PUSH-CONTRACT.md, "Friends'
  flights"), and `GET /api/events` tells a follower of it as `flights`.
- `sharedBy.id` is the sharer's user id on this server, stable for their
  life there.

## Sharing a flight straight with someone

A user can share a flight they saved with people already on the server,
with no link: they follow it at once, with nothing to accept.

```graphql
people: [PersonRef!]! # anyone: the others on the server, names only
shareFlightWith(flightId: ID!, userIds: [ID!]!): [PersonRef!]!
unshareFlightWith(flightId: ID!, userIds: [ID!]!): [PersonRef!]!
```

- `people` lists the server's other users who can be shared with, the
  owner first, the caller and removed users left out: each one's `id` and
  `name`, nothing else. A member may ask too, so **a member sees the names
  of the others on the server** (the owner and the other members), and
  nothing more of them: not their flights, keys, devices or settings.
- `shareFlightWith` makes each person follow the flight (in their
  `friendsFlights`, `sharedBy` the caller), and sends their devices one
  alert saying so (docs/PUSH-CONTRACT.md, "Friends' flights"). Sharing
  again with someone who follows it already does nothing. The rules are
  `shareFlight`'s: a flight the caller has saved (`BAD_INPUT` otherwise; a
  member can't share someone else's flight), a member only while the owner
  lets friends share (`FORBIDDEN`). `BAD_INPUT` for anyone who isn't on the
  server (or was removed), or the caller. Both answer the flight's
  followers from the caller now, as `Flight.followers` does.
- `unshareFlightWith` takes the flight out of those people's Friends, for
  the caller's own straight shares only; a follow someone else shared stays.
  The follower can also `unfollowFlight` it themselves.
- **Only what's shared is seen.** A user's Friends holds only flights
  someone shared with them: a share link, an invite's flights, or
  `shareFlightWith`. Nothing a user saves, for themselves or for a friend,
  is ever in anyone else's (`backend/test/friends-direct.e2e-spec.ts`).

## Tracked for a friend

A user can save a flight that isn't their own travel, one they're meeting
or seeing someone off on, and say whose it is:

```graphql
setFlightForFriend(id: ID!, forFriend: Boolean!, friendName: String): Flight!
# Flight.forFriend: Boolean!  — the caller saved it for a friend
# Flight.friendName: String   — whose, as they named them ("Mum"); null otherwise
```

- It's still the caller's own save: in their `myFlights` (with `forFriend`
  true, for the app to list apart), seen by nobody else, polled as any
  saved flight. `addFlight` saves a flight as the user's own;
  `setFlightForFriend` moves it either way
  (`BAD_INPUT` for a flight the caller hasn't saved); `friendName` is kept
  only with `forFriend`, trimmed to 60 characters.
- Its pushes are a friend's flight's (docs/PUSH-CONTRACT.md, "A flight
  tracked for a friend"): no Live Activity starts by itself, and alerts
  only for taking off, landing, a cancellation or diversion and a delay of
  30 minutes or more. Moved back to the user's own, its Live Activity
  starts if it's due.
- Any user may, members too, and on a Preview Server.

## A member's budget

Every user's searches and saves use the owner's FlightAware key, under the
server's caps. A member's own calls (those made with their keys: searches,
`addFlight`, a flight page's lookups; `provider_calls.api_key_id`) are also
capped each month at their share: what the owner sets
(`setFriendSettings(input: { memberMonthlyCapUsd })`, dollars, or `null`
for the default), else an equal share of the search share among the
server's users (the monthly cap × `AEROAPI_SEARCH_SHARE` ÷ users). Past it,
the member's calls answer `BUDGET_EXHAUSTED` with "You’ve used your share of
this server’s flight data budget for this month…", and the app shows what's
stored; the owner's and other members' go on. `myUsage { spentUsd capUsd }`
(anyone's) says what the caller has spent this month, and their cap (null
for the owner, who has only the server's caps).

Polls aren't anyone's: one poll of a leg serves every user who has it, so a
member's saved and followed flights are polled on the server's budget, as
the owner's are (the saved flights' share of the monthly cap).

## Trials

On a trial server (`TRIAL=on`: docs/server.md, "A trial server") anyone may
start a trial: a member with a few real flights, for good. Two routes, with
no key. Both are a 404 on any other server, an older one and over Iroh.

`GET /api/trial` says whether one may start now. `open` is false with
`TRIAL_OPEN` off, or with no budget left this month to follow another flight;
`flights` is how many a trial has. It may be cached for a minute.

```json
{ "open": true, "flights": 2 }
```

`POST /api/trial`, with `{ "deviceName": "…" }` or no body, starts one. It
answers as `POST /api/pair` does an invite (`apiKey`, `keyId`, `server`,
`user`, with `ticket` and `url` null), without `follow` and `follows`, and
is never cached. Refused, it's `{ "error": … }`:

| Status | `error`        | Why                                                                                             |
| ------ | -------------- | ----------------------------------------------------------------------------------------------- |
| 409    | `TRIAL_FULL`   | No new trials now: `TRIAL_OPEN` is off, or the month's budget is spoken for                     |
| 429    | `RATE_LIMITED` | Too many today from this address (`TRIAL_NEW_PER_IP_PER_DAY`) or everyone (`TRIAL_NEW_PER_DAY`) |

With the key, the trial is a `MEMBER`, and:

- `viewer { trial { flightsAllowed flightsUsed } }` is how many flights it may
  add and has; null for everyone else. Every different flight it ever added
  counts, once, one taken off too.
- `addFlight` past them is `FLIGHT_LIMIT` ("You’ve used your 2 flights.").
  With no budget to follow the flight to its gate it's `TRIAL_FULL` ("Real
  flights are full this month. Try again on the 1st."), which uses none up.
- A flight it took off can be added again without counting again, but it
  needs room as a new one does, and one that has already cost what a flight is
  reckoned at can't be: both `TRIAL_FULL`.
- Searches are capped a month (`TRIAL_SEARCH_CAP_USD`; `myUsage` says how
  much is spent), and at the money the followed flights don't need:
  `BUDGET_EXHAUSTED`. Once its flights are used, a search that would cost
  something is `FLIGHT_LIMIT`; one that's stored still answers.
- It may use only the fields in `TRIAL_FIELDS`
  (`backend/src/users/member-guard.ts`): its flights, its phone, and what the
  server is. Sharing, friends, invites, pairing another phone, the search by
  route and everything of the owner's are `FORBIDDEN`.
- Preview flights are made up and free: they aren't counted or limited.

## Devices and their keys

A device (`registerDevice`) belongs to the API key that registered it: the
server keeps the key's id with it (`devices.api_key_id`, never the key), so
one person's key can't change, silence, test or take off another person's
phone (`backend/src/push/input.ts`).

- **Refused with `FORBIDDEN`** ("This device is registered by another
  key."), when the device is a working key's of another user ("Users", above:
  a key with no user is the owner's): `registerDevice`,
  `setDeviceNotify`, `removeDevice`, `registerLiveActivity` and
  `endLiveActivity`. `testNotification` is refused with the same
  `FORBIDDEN`, and sends nothing.
  The device is left as it was.
- **Not shown**: `pushStatus(deviceId)` answers `device: null` for another
  key's device, as for one not registered here. It's never refused.
- **Claimed**: a device with no owner (registered before devices had one, or
  by a request with no key) becomes the key's that next writes it (any of
  the writes above but `removeDevice`, which takes it off). So does a device
  whose key was revoked or has expired.
- **Taken over by the same user's other key**: a phone that pairs again
  gets a new key and keeps its device id, so the user's new key may do all
  of the above with a device their other key registered, and the device
  becomes the new key's. When the old key is that phone's earlier pairing
  (both keys named as pairing names a phone's, `phone` or `phone: …`; the
  old one made first; and it has no other device), the takeover revokes it,
  so a phone paired again leaves one key working, not one per pairing. Any
  other key of the user (the Mac app's, a script's, a browser's, a phone
  key with another device) keeps working. The trail has a
  `device.taken_over` (which key had it, which has it, the key retired) and,
  for a retired key, a `pairing.revoked` as for `revokePairedDevice`.
- **Open access**: a request with no key (`OPEN_ACCESS`, the web UI) is the
  server's admin today: it may act on any device, and claims none.
- `sendTestNotifications` (every phone) and `pushSettings` are the server's,
  not a device's: unchanged.

### The app's device id

`deviceId` is the app's choice: letters, digits and dashes, at most 64
(`backend/src/push/input.ts`); the server only stores it. Today's app sends
one id to every server. So that two servers never share an id, and one
server can't name a device by the id another knows, the app sends each
server its own id, made like this:

1. `installId`: a UUID the app makes once, when it's first opened, and keeps
   (not the vendor id), as a lowercase string with dashes:
   `7b0c3f5e-1d2a-4e8b-9c6d-2f4a8b1e3c5d`.
2. `serverId`: the server's `serverInfo { id }`, exactly as served (a
   lowercase UUID today; don't change its case).
3. `deviceId` = the first 32 characters of the lowercase hex SHA-256 of the
   UTF-8 bytes of `installId + ":" + serverId`.

For `installId` `7b0c3f5e-1d2a-4e8b-9c6d-2f4a8b1e3c5d` and `serverId`
`0f1e2d3c-4b5a-4968-8776-655443322110`, the device id is
`14379373bafb116ad14b757a3cd2bdc9`
(`printf '%s' '7b0c…3c5d:0f1e…2110' | sha256sum | cut -c1-32`, the whole
ids). The app uses the same id for every call about that device on that
server: `registerDevice`, `pushStatus`, `setDeviceNotify`, `removeDevice`,
the Live Activity calls and `testNotification`. A device registered
under the old shared id stays registered until the app takes it off
(`removeDevice` with the old id, before it registers the new one).

## A Preview Server

`PREVIEW_ONLY=on` (`1` and `true` work too) makes a Preview Server: preview
flights only (Preview's made-up ones), for anyone to try, at no cost.

- FlightAware is never made or called: `FLIGHT_PROVIDER` and `AEROAPI_KEY`
  are ignored (the log says so once if a key is set), and so is a key saved
  in Settings. There's no mock data source.
- A request with `X-Deplane-Device` is answered in that device's own
  sandbox (below), with no key. Every other request is answered in the one
  shared Preview, whatever `X-Flights-Mode` asks for (`live`, `mock` or
  none): an app that doesn't know about Preview Servers still works, and so
  does the web UI's demo. A value that isn't a data source is still
  `BAD_INPUT`. `GET /api/events` is Preview's stream too (the sandbox's,
  with the header). `serverInfo.dataSources` is `[PREVIEW]` and
  `serverInfo.previewOnly` is true.
- Nobody manages a Preview Server through the API: `viewer.canManageServer`
  is false, and every field but a phone's (below) answers `FORBIDDEN` with
  `extensions.previewOnly: true` and the `message` "This is a Preview Server:
  real flights and settings are switched off.", before it reads its
  arguments. That's the server's settings and spend (`usage`, `spendCaps`,
  `flightAwareSettings`, `setFlightAwareKey`, `testFlightAwareKey`,
  `setSpendCaps`), the audit trail (`auditTimeline`, `auditWindow`,
  `auditChecks`, `dailyActivity`, `latestAuditEvents`), devices and pairing
  (`pairedDevices`, `revokePairedDevice`, `createPairing`, `pairing`,
  `pushSettings`, `sendTestNotifications`), `iroh` and, with no sandbox, the mock's clock (`mockClock`,
  `mockScenarios`, `setMockClock`, `startMockJourney`, `resetMockWorld`:
  from a sandbox they act on it, "Mock controls in a sandbox" below); and any
  field added later until it's listed (`backend/src/preview/preview.ts`,
  `PREVIEW_SERVER_FIELDS` and `SANDBOX_FIELDS`;
  `backend/test/preview-leak.e2e-spec.ts` runs every field). `/api/api-keys` and `/api/aeroapi-mock` answer a 403 problem with
  `code: "FORBIDDEN"` and `previewOnly: true`. (Before sandboxes, these
  answered `PREVIEW_ONLY`; an app that read that code should read
  `extensions.previewOnly` now.)
- A phone's fields still answer: `myFlights`, `flight`, `flightsByNumber`,
  `flightsByRoute`, `addFlight`, `removeFlight`,
  `serverInfo`, `viewer`, `setupStatus` (counts only), `pushRegistration`,
  `pushStatus`, `registerDevice`, `setDeviceNotify`, `removeDevice`,
  `registerLiveActivity`, `endLiveActivity`, `testNotification` and
  `reportClientEvents`. A phone with a pairing code from the server's own
  CLI can still redeem it (`POST /api/pair`), into the shared Preview.

### Sandboxes: `X-Deplane-Device`

`X-Deplane-Device: <device id>` on a request to a Preview Server answers it
in a preview data source of that device's own, `preview:<device id>`: its
own saved flights (seeded like Preview), which no other request sees, and
its device.

- The value is the app's device id for this server ("The app's device id",
  above): exactly 32 lowercase hex characters. Anything else is
  `BAD_INPUT` (a 400) saying so.
- It needs no API key, whatever `OPEN_ACCESS` says. A key sent with it is
  still checked as ever (a wrong one is a 401), and the request is still the
  sandbox's.
- `X-Flights-Mode` is ignored: a request with the header only ever reaches
  its own sandbox, never Live, the mock, the shared Preview or another
  device's. A field that names a device (`deviceId`, `input.deviceId`) must
  name its own; another is `FORBIDDEN` with `previewOnly`.
- It works on `POST /graphql` and `GET /api/events`. Over Iroh it grants
  nothing: a key is needed there, as ever, and the request is the shared
  Preview's. On a server that isn't a Preview Server the header is ignored,
  whatever it holds, so the app can always send it.
- Limits, per server process, in memory: a device may make 120 requests a
  minute (`PREVIEW_PER_DEVICE_PER_MINUTE`), a client address 300 among all
  its devices (`PREVIEW_PER_IP_PER_MINUTE`), and an address may start 20 new
  sandboxes (device ids not seen before) a day
  (`PREVIEW_NEW_SANDBOXES_PER_IP_PER_DAY`). Past one, `RATE_LIMITED` (a 429)
  with a sentence saying which. The address is the connection's, or the
  first one in `CLIENT_IP_HEADER` (`cf-connecting-ip` behind
  Cloudflare) when that's set: set it only behind a proxy that sets it.
- Seeded: a sandbox's first request (GraphQL) saves Preview's flights in it,
  as they are then, and again on the first request of each preview day
  (midnight in San Francisco), taking the earlier days' seeded ones off;
  each sandbox has a seed of its own, so a seeded flight one device removes
  stays in every other sandbox (and off in its own for the day).
- Its device is its own: a device registered from a sandbox can't be
  registered, moved, silenced (`setDeviceNotify`) or removed by any other
  request, the shared Preview's (with a key or none) or another sandbox's:
  `FORBIDDEN`.
- Its pushes are its own: the start window, alerts, Live Activity updates
  and refreshes for its flights go to its device only, and no other
  sandbox's flight is ever pushed to it. Its event stream tells it of its
  own changes only.
- Cleaned up: a sandbox nobody has used for `PREVIEW_SANDBOX_IDLE_DAYS` (7)
  days is deleted whole by an hourly job: its flights and everything under
  them, caches, provider calls, seeds, its device with its Live Activities
  and pushes, its audit trail and its clock. Use is noted at most once a
  minute a sandbox, kept in the database across restarts
  (`preview_sandboxes`). Only sandboxes (`preview:<device id>`) are ever
  deleted, never the shared Preview. A device that comes back after that
  starts afresh, seeded again, and registers its device again.

### Mock controls in a sandbox

On a Preview Server the mock's controls answer only with `X-Deplane-Device`
(else `FORBIDDEN` with `previewOnly`), and act on the caller's own sandbox
(`backend/src/preview/controls.service.ts`), never another's, the shared
Preview or the mock data source:

- `mockClock`: the sandbox's own clock (its time, speed, `ownTime`). Every
  sandbox starts on the real one.
- `setMockClock(speed, jumpMinutes)`: sets the sandbox's clock
  going at `speed` (0 paused to 60, an hour a minute; more is `BAD_INPUT`)
  and/or jumps it ahead, only forward. Everything in the sandbox runs on it:
  its flights move with it, and its polls and pushes come due by it.
- `startMockJourney(scenario, speed)`:
  the next of Preview's flights (its timetable is the same every day)
  flying `scenario` (`on-time`, `delayed`, `cancelled` or `diverted`;
  `mockScenarios` lists them there; others are `BAD_INPUT`), SFO to LAX if
  one flies it (hourly), else on any route; the sandbox's clock jumps to 2 h
  50 before its scheduled departure and goes at `speed` (60),
  and the flight is saved in the sandbox, so its Live Activity starts and it
  flies through its phases in minutes.
- `resetMockWorld`: the sandbox emptied (flights, saved flights, polls,
  pushes, spend, trail) but its device, its clock back on real time, and
  seeded again as a new one is.

### The app on a Preview Server

When `serverInfo.previewOnly` is true:

1. Send `X-Deplane-Device` with the app's device id for this server on every
   request: `POST /graphql` and `GET /api/events`. No key is needed: the app
   can add the server without pairing.
2. Register the device (`registerDevice`) with the same id. Pushes come
   through the relay with handles, as from any server (docs/PUSH-CONTRACT.md),
   for the sandbox's flights only.
3. Hide what manages the server when `viewer.canManageServer` is false
   (Settings' FlightAware key and caps, paired devices, "Pair another phone",
   spend, the audit trail): those answer `FORBIDDEN` there.
4. Mock mode, if the app shows it, works on the sandbox (above): its clock,
   journeys and reset.

`setupStatus { phonesPaired liveFlights }` says how far a server is set up,
for the web UI's setup panel, beside `serverInfo.previewOnly` and
`flightAwareSettings.keySet` (whether a FlightAware key is configured; a
Preview Server refuses `flightAwareSettings`, and never has one): the phones
paired by a pairing code (keys from the CLI, scripts or the Mac app don't
count) and the flights saved in Live.
