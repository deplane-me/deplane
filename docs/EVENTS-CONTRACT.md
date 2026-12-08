# The change feed and the offline copy: the backend's half

What the iPhone app can count on to keep its saved copy of `myFlights`
current: the change feed while it's open, a silent refresh push while it
isn't, and enough in each answer and push to tell which server it came from.
PUSH-CONTRACT.md (kept with the app) has the alerts and Live Activities;
this is the rest, beside it. The code is `backend/src/events/`,
`backend/src/push/refresh.ts` and `backend/src/flights/my-flights.service.ts`.

## The change feed: `GET /api/events`

Server-Sent Events saying that something changed, never what it is now: the
app reads it again with GraphQL.

- **Auth**: `Authorization: Bearer sk_…`, a key with the `flights` scope
  (the phone's own, from pairing), as on `POST /graphql`. A key that's sent
  is always checked: 401 without a good one, 403 without the scope. Over
  Iroh a key is always needed, OPEN_ACCESS or not.
- **Data source**: `X-Flights-Mode: live | preview | mock` (absent is live),
  as on GraphQL, or `?mode=` for
  a client that can't send headers. A stream hears only its data source's
  changes; a value that isn't one is a 400. A change that
  belongs to no data source goes to every stream: `iroh`, and the server's own
  settings and pairing (Settings' key and caps as `usage`, a pairing code
  made, redeemed or revoked as `phones`), so a client showing Preview still
  hears that the key was set or a phone paired. On a Preview Server
  (`PREVIEW_ONLY=on`) every stream is Preview's, whatever it asks for, and
  one with `X-Deplane-Device` is that device's sandbox's, with no key
  (docs/api.md, "Sandboxes").
- **The stream**: `200`, `Content-Type: text/event-stream; charset=utf-8`,
  `Cache-Control: no-cache, no-transform`, `X-Accel-Buffering: no`. First
  `retry: 2000` and a `: connected` comment, then for each burst of changes
  (gathered for 250 ms from the first, so a poll's dozen events are one):

  ```
  event: changed
  data: {"topics":["audit","flights"]}
  ```

  and a `: heartbeat` comment every 15 seconds, so URLSession and proxies
  see bytes well inside their idle timeouts. The server ends every stream
  when it stops; the client reconnects (after `retry`).

- **Missed changes aren't replayed**: there are no event ids. A client
  re-reads everything it shows when it (re)connects, then on each `changed`.

### Topics

| Topic     | Sent when                                                                                      | The app re-reads                      |
| --------- | ---------------------------------------------------------------------------------------------- | ------------------------------------- |
| `flights` | a flight is saved or taken off (`addFlight`, `removeFlight`), polled, or ingested (any change) | `myFlights` (and an open flight page) |
| `usage`   | a provider call, a cap or budget refusal, Settings' key or caps changing                       | Home's server status (`usage`)        |
| `phones`  | a device registers, moves, is removed or silenced; a pairing code is made, redeemed, revoked   | the server's phones, if shown         |
| `iroh`    | the server's Iroh connections change                                                           | `iroh { connections }`, if shown      |
| `audit`   | anything at all is written to the audit trail (every event above, and pushes sent or skipped)  | nothing: it's the web UI's Activity   |

On a server with several users (docs/api.md, "Users"), `flights` is sent
only for the caller's own flights (saved by them, or just changed by them),
and a member's stream carries `flights` only: the other topics are the
owner's.

Each event names every topic its burst touched, `audit` nearly always among
them. The app acts on the topics it shows and ignores the rest: in
particular, refetching on `audit` alone would refetch after every push the
server decides, and after the app's own `reportClientEvents`.

### Over Iroh

The feed works over Iroh as over HTTPS: the proxy
(`backend/src/iroh/proxy.ts`) copies the response to the stream as each
chunk is written, not when it ends (`backend/test/iroh.e2e-spec.ts` reads
`: connected` and a `changed` from a stream still open). The request is
written and the send side finished, as for any request; the answer has no
length (`Connection: close`), and the stream finishes when the server ends
it. The proxy drops a local socket after
120 s with nothing on it, which the heartbeats keep from happening.

## In `myFlights`

- `generatedAt: DateTime!`: when the server built the answer, by its real
  clock (not a time-lapsed data source's), taken before it reads, so the copy is
  never older than it says.
- `serverId: ID!`: `serverInfo.id`, the same in every data source. A copy whose
  `serverId` isn't the selected server's isn't shown.
- `conditions: [AirportConditions!]!`: how the airports of `flights` are
  running (as `airportConditions` answers for them, `observedAt` included),
  so a copy has them without a second query. Empty while the server has
  airports' conditions switched off, as it ships (docs/server.md).

## In every push

Every APNs payload the backend sends (alerts, `sendTestNotification`, Live
Activity start, update and end, refreshes) has `"server": "<serverInfo.id>"`
at the top level, beside `aps`. A Live Activity's `content-state` keeps its
shape: `server` is never in it. It's added as the push is sent
(`backend/src/push/apns.service.ts`), so the outbox and the audit trail
show payloads without it.

## The silent refresh

When an ingest records a change to a saved flight (news or not: whenever an
alert is considered, sent or not), each device in that data source with `notify`
on and a notification token gets:

```
{"aps":{"content-available":1},"server":"<serverInfo.id>","kind":"refresh","flight":"<flight id>"}
```

with `apns-push-type: background`, `apns-priority: 5`, the app's bundle id
as topic, and no collapse id. `notifications` off doesn't stop it (it shows
nothing), `notify` off does, and nothing is sent without an APNs key.

Coalesced per device: while one is unsent, another change adds none (the
app fetches all of `myFlights`, so `flight` is only the first change's); and
one goes at most every 10 minutes: a change sooner after the last sent is
held until 10 minutes after it. Every decision is in the audit trail
(`push.queued` with `dueAt`, or `push.skipped` with why), and the
`refresh-rate` check (`backend/src/audit/checks/refresh.ts`) holds it to
both rules.
