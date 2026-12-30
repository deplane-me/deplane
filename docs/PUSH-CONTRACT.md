# Push tokens: the contract with the iPhone app

How the iPhone app gives a Deplane server what it needs to push to it,
without giving the server its device tokens. The server side is built
(`backend/src/push/`, `relay/`); the app follows this file. The relay's own
API, byte for byte, is relay/README.md ("The API", "Handles"); the rest of
the push API (`registerDevice`, `registerLiveActivity`, `setDeviceNotify`,
the payloads) is unchanged and in `backend/schema.graphql`.

## Why

Before, the app registered its raw APNs token, push-to-start token and each
Live Activity's update token with every server it paired with. Anyone with a
raw token can push to the phone through any relay that takes raw tokens. Now
a server that pushes through a relay gets **handles** instead: opaque strings
the relay issued for one token and one server. Only that server can push to a
handle (it signs its requests with its own key, and the handle names that
key), and only until the handle expires. The relay keeps nothing.

## What a server wants: `pushRegistration`

```graphql
enum PushTokenFormat {
  HANDLE
  RAW
  NONE
}

type PushRegistration {
  tokens: PushTokenFormat!
  """
  The bundle id pushes go to (APNS_TOPIC): the app checks it’s its own.
  """
  topic: String!
  """
  Every bundle id this server pushes to, `topic` first (APNS_TOPIC, then APNS_TOPICS).
  """
  topics: [String!]!
  """
  HANDLE: the push relay to ask for handles, without a trailing slash; else null.
  """
  relayUrl: String
  """
  HANDLE: this server’s key at the relay (Ed25519, base64url, 43 characters); else null.
  """
  serverKey: String
}

type Query {
  pushRegistration: PushRegistration!
}
```

Same API key as the rest; answered on every server, a Preview Server too. It
asks nothing of the relay, so it's cheap: ask it before each registration
(or cache it per server for the app's session).

| `tokens` | The server pushes                             | The app registers                                                                |
| -------- | --------------------------------------------- | -------------------------------------------------------------------------------- |
| `HANDLE` | through the relay at `relayUrl`               | a handle for each token, from `relayUrl`, for `serverKey` (below)                |
| `RAW`    | straight to Apple with the app's own APNs key | the hex tokens, as before (a server with the app's key needs no protecting from) |
| `NONE`   | nothing (pushes are off)                      | `null` for every token; the switches as usual                                    |

A server from before this answers `pushRegistration` with a GraphQL
validation error (`GRAPHQL_VALIDATION_FAILED`, "Cannot query field"): treat
it as `RAW`, as before. Any other error: try again later, and register
nothing new meanwhile.

If `topic` isn't the app's own bundle id (`me.deplane.app` for the App Store
app), look for it in `topics`. There, the server pushes to this app too:
register with `topic` in `registerDevice`'s input (below), and ask the relay
for handles with it. Not there either (or a server from before `topics`),
the server pushes to another build: register no tokens with it (`null`),
and say so on the server's page if there's room.

## More than one app

A server can push to more than one app of the same Apple team: `APNS_TOPIC`
(`me.deplane.app` by default) and the bundle ids in `APNS_TOPICS`
(docs/configuration.md), such as Deplane Dev's `me.deplane.app.dev`.
`topics` lists them all, `topic` first.

```graphql
input RegisterDeviceInput {
  # … as before, and:
  """
  The bundle id of the app these tokens are for, one of PushRegistration.topics;
  anything else is BAD_INPUT. Null or left out keeps what it was (`topic` for a new device).
  """
  topic: String
}
```

The App Store app sends no `topic`. Any other app sends its own bundle id,
and only once it has seen it in `topics`. Every push to the device then goes
to its app: alerts, silent refreshes and test notifications to `<topic>`,
Live Activities to `<topic>.push-type.liveactivity`. A device registered for
an app the server stops listing in `APNS_TOPICS` is kept but sent nothing
(each push fails, saying why) until it's listed again or the app registers
with a topic the server has.

Through a relay, `topics` is the server's list too, but the relay decides
what it serves (its `/health`'s `topics`). Deplane's own relay,
relay.deplane.me, serves only the App Store app: it refuses handles for any
other, so a second app (Deplane Dev) gets no pushes from a server that pushes
through it. Push to it from a server with the team's own key (`PUSH=apns`),
or a relay of your own that serves it.

## Getting a handle

For each token the app has (the device token, the push-to-start token, and
the update token of each Live Activity it reports), for each server whose
`tokens` is `HANDLE`:

```http
POST <relayUrl>/v1/handles
Content-Type: application/json

{"token":"<hex>","environment":"production","topic":"<pushRegistration.topic>","server":"<pushRegistration.serverKey>"}
```

- `token`: lower- or upper-case hex, exactly as the app gets it (APNs'
  `Data` as hex).
- `environment`: `production` for TestFlight and App Store builds,
  `development` for a debug build (the same rule as `registerDevice`'s
  `environment`).
- `topic`: `pushRegistration.topic`, the bundle id, for every kind of token
  (never the `.push-type.liveactivity` topic); an app other than `topic`'s,
  its own bundle id from `topics` ("More than one app").
- `server`: `pushRegistration.serverKey`, as it is.

`200 {"ok":true,"status":200,"handle":"dh1.…","expiresAt":"<ISO 8601>"}`.
The handle is opaque: store it and send it exactly as it came, never parse
it. It works for that server only, until `expiresAt` (60 days on Deplane's
relay). Every ask gives a new handle; any of them works until it expires.

Refusals are JSON `{"ok":false,"status":…,"reason":"…","retry":…}`: on
`retry: true` (429, 5xx) or no answer, try again later (keep the server's
previous handle meanwhile, if it has one); on `400`/`403`, don't retry that
token with that relay until the app updates or the server's
`pushRegistration` changes. Only ever send a token to an `https` relay URL
(or `http` to `localhost`/a private address for a developer's own relay).

## Registering

Exactly as before, with handles in place of tokens:

- `registerDevice(input: { …, apnsToken: <handle or null>, startToken: <handle or null> })`
- `registerLiveActivity(deviceId:, flightId:, token: <handle>)`

The server takes a handle (`dh1.` and base64url, 84 to 604 characters) or,
from `RAW`, hex, in the same fields; anything else is `BAD_INPUT`. It never
sees the token inside a handle.

`deviceId`: a per-server device id, so two servers never share an id and one
can't address a device by an id another knows (docs/api.md, "Devices", has
the derivation the app uses).

When to get fresh handles and register again, per server:

- whenever the app registers with it today (launch, coming to the
  foreground, a token changing, switching servers, the Settings switches);
- for a Live Activity, when its update token arrives or changes (`pushTokenUpdates`);
- and at least whenever a handle the server holds is more than 7 days old,
  so a handle never gets near its expiry while the app is in use. The app
  can keep each server's handles with their `expiresAt` to know.

A server drops a handle the relay says is no good (expired, another
server's, or not the relay's: `gone`), as it drops a token Apple says is
gone (`pushStatus(deviceId).device.hasApnsToken` turns false). The next
registration puts a fresh one there. Only the selected server notifies
(SERVERS: `setDeviceNotify`), as before.

## Whose pushes a device gets

On a server with several users (docs/api.md, "Users"), a device is the user
of the key that registered it (a device registered with no key is the
owner's). It gets only that user's flights' pushes: alerts, silent
refreshes, push-to-start and Live Activity updates for the flights that
user has saved, and never another user's, even for the same flight saved by
both (each gets their own). A Live Activity the app starts on a flight its
user hasn't saved is ended at once. Taking a flight off ends that user's
Live Activities for it, whoever else still has it. Nothing changes in the
payloads of a user's own flights.

## Check-in reminders

Check-in is taken to open a day before a saved flight is booked to leave (its
scheduled departure). Five minutes before that, each of its saver's devices
that takes alerts gets one, once:

```json
{
  "aps": {
    "alert": {
      "title": "UA 60 · SFO to MEL",
      "body": "Check-in opens in 5 minutes. Departs 10:30 PM, in 24 hours."
    },
    "sound": "default",
    "thread-id": "UAL60-KSFO-2026-12-01",
    "interruption-level": "active"
  },
  "flightId": "UAL60-KSFO-2026-12-01"
}
```

It's an alert like any other (`apns-push-type: alert`, priority 10, the device
token), so the app needs nothing new to show it or open the flight. A flight
saved later gets it when it's saved, saying `Check-in is open.`; one saved within 3
hours of leaving gets none (its Live Activity starts instead). A flight
tracked for a friend or followed gets none.

## Leave by

When a user has set when to leave for a saved flight (`setLeaveBy`:
docs/api.md, "Leave by"), each of their devices that takes alerts gets one at
`leaveAt`:

```json
{
  "aps": {
    "alert": {
      "title": "Leave now for JFK",
      "body": "DL 123 departs 8:30 AM · 45 min drive, checked 2 hr ago"
    },
    "sound": "default",
    "thread-id": "DAL123-KJFK-2026-12-01",
    "interruption-level": "time-sensitive"
  },
  "flightId": "DAL123-KJFK-2026-12-01"
}
```

- It's an alert like any other (`apns-push-type: alert`, priority 10, the
  device token), with a collapse id of its own, `leave-<flightId>`.
- The departure is the best the server has, in the airport's time. The travel
  time is what the phone sent, with how long ago it was checked; transit is
  `45 min by transit`.
- **Once per flight per device, ever.** Changing or clearing the plan after
  it went, or removing the flight and saving it again, doesn't send another.
- **Never stale:** none is queued more than 15 minutes after `leaveAt`, or
  after the time to leave by the scheduled departure alone when that's later
  (an estimate that jumps much earlier still gets its alert, within the
  minute), nor once the flight has left, or been cancelled or diverted. One
  that can't be delivered is tried again for 15 minutes, then given up.
- **So nobody gets two, or none:** the app sets an alert of its own unless
  `leaveBy.alertsDevice(deviceId:)` is true for its device.

## Friends' flights

A user who follows a friend's flight (docs/api.md, "Sharing a flight") gets
its alerts and Live Activities as for their own, marked as a friend's:

- **Alerts:** the title starts with whose it is, `Sam’s flight · UA 60 ·
  SFO to MEL`, and the payload carries `"followed": true` and
  `"sharedBy": { "id": "<user id>", "name": "Sam" }` beside `aps` and
  `flightId`, for the app to word it its own way.
- **Push-to-start:** the same title, `followed` and `sharedBy` at the top
  level, and the activity's `attributes` carry `sharedBy` (the name) and
  `sharedById`, so a Live Activity can show whose flight it is (the app's
  `FlightAttributes` reads them if it knows them; unknown keys are ignored).
  Updates and ends are unchanged.
- A Live Activity the app starts itself for a followed flight is kept up as
  for its own (`registerLiveActivity`); unfollowing ends it.
- **Shared with you:** a flight shared straight with a user on the server
  (`shareFlightWith`) sends their devices one alert as it's shared, as
  their notification settings allow: `Dale shared UA 60 with you`, body
  `SFO to MEL. It’s in your Friends tab.`, with `flightId`,
  `"followed": true` and `sharedBy`. Its other pushes are a followed
  flight's, above.

## A flight tracked for a friend

A flight a user saved for a friend (`Flight.forFriend`: docs/api.md,
"Tracked for a friend") is still theirs alone, but it isn't their own
travel, so it pushes less:

- **No Live Activity of its own:** the start window never pushes it to
  start. **No check-in reminder, and no leave alert.** A Live Activity the app starts itself (`registerLiveActivity`) is kept up as
  any is.
- **Alerts** only for taking off, landing, arriving at the gate, a
  cancellation or diversion (`phase`, `divertedTo`) and a delay: an
  estimate 30 minutes or more past its schedule, when it first gets there
  or moves 30 minutes more. Not gates, terminals, belts or small moves. The
  payload is a user's own flight's (no `followed`).
- Its silent refreshes are as for any saved flight.

## Stopping a server pushing

Handles can't be revoked one at a time: the relay keeps no list (relay/README.md,
"Handles"). To stop a server:

1. `setDeviceNotify(false)` or `removeDevice` there, if it can be reached
   (as today: "Only the selected server notifies");
2. never ask for handles for it again.

Its handles then stop working within 60 days at the most. A server whose
database is lost gets a new `serverKey`; its old handles are refused as
another server's, and the app's next registration fixes it.

## The relays

- Deplane's own relay is `https://relay.deplane.me`. It takes handles only.
- A server's relay is whatever `relayUrl` says; the app doesn't need to know
  any relay itself.

## Test it

`testNotification(deviceId:)` and `sendTestNotifications` work as before:
through the relay with the handle. A relay's `GET /health` answers
`{"ok":true,"topics":[…],"version":"…","rawTokens":false}`.
