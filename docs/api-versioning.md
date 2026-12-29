# API versioning

How an app and a Deplane server tell whether they can work together, so the
app can say "update the app" or "update the server" in plain words instead of
breaking. Every server reports its API version; the iPhone app reads it, and
says its own, from 1.1. The numbers live in one place,
`backend/src/server/api-version.ts`. The rest of the API is docs/api.md.

## What a server says

| Field              | What it is                                                                                                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apiVersion`       | The API the server speaks: a whole number, bumped only by a change that would break an app (below).                                                                                         |
| `oldestApiVersion` | The oldest app API the server still answers. Never above `apiVersion`.                                                                                                                      |
| `release`          | The release people see (docs/releasing.md): `0.1.0` from a release, `0.1.1-dev` from a build of main, `backend/package.json`'s version from a build by hand. `unknown` if it can't be read. |
| `build`            | The build: the image tag CI baked in (`IMAGE`): `0.1.0` from a release, such as `92-abc1234` from main, or `unknown` (a server built by hand). For showing, never for comparing.            |

An app can ask in three places, before or after pairing:

- **`GET /api/info`**, with no key, whatever `OPEN_ACCESS` says, over any
  route: the LAN, Tailscale or Iroh (which forwards any request to the HTTP
  server as it is, `backend/src/iroh/proxy.ts`). It's what an app asks before
  it has a key, such as when it's handed a server's address or ticket.
  Rate-limited like every route but `/health`, and cacheable for a minute.
  Public on purpose, so only what's safe to be: no id, routes, ticket or keys.

  ```json
  {
    "apiVersion": 1,
    "oldestApiVersion": 1,
    "release": "0.1.0",
    "build": "0.1.0",
    "name": "Homelab"
  }
  ```

  `name` is `SERVER_NAME`, else a name for the platform ("Deplane", "Mac").

- **`POST /api/pair`**'s `server` (the same as `serverInfo`): `apiVersion`,
  `oldestApiVersion` and `release` beside `build`. The first thing a phone
  hears from a server it pairs with.
- **`GET /health`**: `{ "status": "ok", "apiVersion": 1 }`, for monitors and
  scripts.

A server from before this, which says no `apiVersion` anywhere (`/api/info`
is its 404, `POST /api/pair`'s `server` has no such field), is a pre-versioning server:
**API 0**.

## When the numbers change

`apiVersion` goes up by one only when a change would break an app that works
with the server today:

- a field, type, query, mutation or argument removed or renamed;
- a field's type or meaning changed, or a nullable field the app relies on
  made to be null where it wasn't;
- an argument made required, or a header the app sends now refused;
- an error code the app relies on no longer sent, or sent for something else.

Additive changes don't bump it: a new field, type, query or mutation, a new
optional argument, a new enum value (the app treats one it doesn't know as
unknown), a new error code, a new REST route. They keep the app's contract
(`backend/test/fixtures/contract.graphql`, which `test/schema.spec.ts` holds
the schema to), and an older app copes by asking again without the newer
fields.

`oldestApiVersion` says when an old app stops working. When `apiVersion` is
bumped and the server still answers the old shape beside the new one (the old
field kept, deprecated), `oldestApiVersion` stays where it was: old apps go on
working. It goes up only when the old shape is finally taken out, and then
apps built for anything below it get `APP_TOO_OLD`.

Bump either in the same change as what it's for, and add a line to the
history below. `backend/src/server/api-version.spec.ts` pins both, so a bump
is deliberate.

## What the app does

The app has the range of APIs it supports compiled in: `appOldest...appApi`
(1...1 today). After reading a server's `apiVersion` (0 if absent) and
`oldestApiVersion` (the same as `apiVersion` if absent):

| When                                                | The server is             | The app                                                                                 |
| --------------------------------------------------- | ------------------------- | --------------------------------------------------------------------------------------- |
| `oldestApiVersion > appApi`                         | too new for the app       | says "Update Deplane to use this server." (the App Store), and asks nothing else of it. |
| `apiVersion < appOldest`                            | too old for the app       | says "This server is too old: update it.", with how for its `platform` (below).         |
| `apiVersion > appApi`, `oldestApiVersion <= appApi` | newer, still answering it | works. It may say, quietly, that an app update is out.                                  |
| otherwise                                           | supported                 | works.                                                                                  |

In short, the two work together when the server's range
(`oldestApiVersion...apiVersion`) and the app's (`appOldest...appApi`)
overlap; the app speaks the highest API both know.

How to update a server, by `serverInfo.platform` (for `/api/info`, which
doesn't say the platform, the app can show all three):

- **Docker** (`docker`): pull the new image and start it again, such as
  `docker compose pull && docker compose up -d`.
- **Kubernetes** (`kubernetes`): set the Deployment's image to the new tag
  (or let Flux, Argo CD or Renovate do it) and let it roll out.
- **The Mac app** (`macos`): Deplane Server › Check for Updates… in its menu
  (Sparkle; it also installs updates by itself, hourly).
- Anything else (`other`): update the checkout or package it runs from and
  restart it.

## The app's version: `X-Deplane-App`

An app may say which it is on every request, beside `Authorization`,
`X-Flights-Mode` and `X-Deplane-Device`:

```
X-Deplane-App: 1.0.0 (202612060018); api=1
```

The app's version and build, then `; api=<n>`, the API it was built for (its
`appApi`). More `; key=value` parts may follow and are ignored. The server
reads it leniently (`parseAppHeader` in `backend/src/server/api-version.ts`):
any order after the version, any spacing and case in `api`, the first 200
characters. A request without it, or with one it can't read, is answered as
ever: no request is refused for lacking it. The iPhone app sends it from
1.1. The
server logs each app version it sees, once per process.

## `APP_TOO_OLD`

When an app's `api` is below the server's `oldestApiVersion`, every GraphQL
request is refused, before its key is looked at, with HTTP 400 and:

```json
{
  "errors": [
    {
      "message": "This server needs a newer version of Deplane. Update the app from the App Store.",
      "extensions": { "code": "APP_TOO_OLD", "apiVersion": 2, "oldestApiVersion": 2 }
    }
  ]
}
```

The app shows `message` as it is, and doesn't take it as a wrong key or a
network error. `GET /api/info`, `/health` and `POST /api/pair` are never
refused for it: the app can always find out why.

## History

| API | Server release | What changed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0   | before 0.1.0   | No `apiVersion` anywhere: the API as the app's contract had it before versioning.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 1   | 0.1.0          | The first versioned API: the same as 0, plus the fields above, `GET /api/info` and `X-Deplane-App`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 1   | after 0.2.0    | Before the app's first release, what no app asks for any more was taken out with no bump (as no released app breaks): `airportConditions`, `MyFlights.notices` and `.conditions`, `Flight.source`, `Airline`'s always-null fields, GraphQL's `serverInfo { apiVersion oldestApiVersion }` (`/api/info` and `POST /api/pair` say them) and the other unused fields and arguments (the pull request lists them).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 1   | after 0.2.0    | Still before the app's first release, with the iPhone app changed in step, the shape the app uses made right with no bump (no released app breaks, and none self-hosts yet): `Airport.latitude`/`.longitude` gone (`coordinates`), `flightsByRoute`'s `destination` required, `Usage.caps` for `capUsd`/`dayCapUsd`/`hourCapUsd`, `Usage.provider` gone (`flightData`), `serverInfo.build` for `version` (and `POST /api/pair`'s `server.build`), `Query.server` folded into `serverInfo`, `Viewer.keyId`, `Person.deviceCount`/`flightCount`, `History.divertedCount`, enums for `ProviderCall.status` and `UsageRefusal.reason`, `ClientEventInput.observedAt` a `DateTime`, `sendTestNotification` answering a `TestNotificationResult`, `PushStatus.configured` gone (`pushRegistration.tokens`), `UsageFlight.noFlight` for `legId`, `AuditEvent.legId` gone, `downtimes` with no `limit`, and the web's and the audit script's repeats (the pull request lists them all). |
| 1   | after 0.2.0    | iOS 1.0.0 was released asking for 0.2.0's API, so all it asks for that the two rows above took out is answered again, deprecated (below), with no bump. What came in its place stays; the `TestNotificationResult` is now `testNotification`'s.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

## Deprecated, still answered

Fields (and ways of asking) kept so apps that still use them aren't refused,
and taken out (with an `apiVersion` bump) once those apps are gone.
Deprecating one doesn't bump anything; making an argument required does.

For iOS 1.0, which sends no `X-Deplane-App`. `backend/test/schema.spec.ts`
checks every document it sends (`backend/test/fixtures/ios-1.0.graphql`)
against the schema:

| Kept                                                          | Use instead               |
| ------------------------------------------------------------- | ------------------------- |
| `flightsByRoute` with no `destination` (the first 45 flights) | send it                   |
| `airportConditions`, `MyFlights.notices` (always empty)       | nothing                   |
| `Airline.callsign`, `.alliance`, `.phone`, `.website` (null)  | nothing                   |
| `Airport.latitude`, `.longitude` (0 when not known)           | `coordinates`             |
| `Usage.capUsd`, `.dayCapUsd`, `.hourCapUsd`                   | `caps`                    |
| `Usage.provider`                                              | `flightData`              |
| `UsageFlight.legId`                                           | `noFlight`                |
| `History.diverted`                                            | `divertedCount`           |
| `Viewer.id`                                                   | `keyId`                   |
| `AuditEvent.legId`                                            | `flightId`                |
| `sendTestNotification`, a Boolean with any error beside it    | `testNotification`        |
| `PushStatus.configured`                                       | `pushRegistration.tokens` |
| `serverInfo.version`, and in `POST /api/pair`'s `server`      | `build`                   |
| `ClientEventInput.observedAt` as a number of seconds          | a `DateTime` string       |
