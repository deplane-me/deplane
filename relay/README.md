# Deplane push relay

A tiny public service that takes a push from any Deplane backend and sends it
to Apple's push service (APNs), signed with the app team's key. It keeps
nothing: no accounts, no database, nothing on disk, no payload in its logs.

## Why it exists

Apple only delivers a push to an app if it's signed with a key from the team
that signed the app. The App Store Deplane app is signed by Dale's team, so
only Dale's key can reach it. But a Deplane backend can run anywhere: on
someone else's server, or in the Deplane Server Mac app. Those backends don't
have (and mustn't have) Dale's key.

So the key lives here instead. A backend with no key of its own (and no
`PUSH` set) POSTs each push to this relay, at `https://relay.deplane.me`, the relay signs it and sends it to Apple, and Apple's answer
comes back to the backend unchanged, so its outbox retries and drops tokens
exactly as it would talking to Apple itself (docs/DESIGN.md, "Pushes").

And a backend never sees the phone's device tokens. The app swaps each token
for a **handle** at the relay, bound to one server, and gives the server the
handle. Only that server can push to it ("Handles", below), so a server can't
push to a phone that never registered with it, nor hand its handles to
someone else.

Deplane's own relay is `https://relay.deplane.me`, this image
(`ghcr.io/deplane-me/deplane-relay`, built by `.github/workflows/build.yml`)
behind a Cloudflare Tunnel. Relays that share a handle key take each other's
handles.

## Running your own

You need your own relay (or no relay at all) when you build and sign the
iPhone app yourself: Apple delivers to your build only with your team's key.
Either give your backend the key directly (`PUSH=apns` with `APNS_KEY`,
`APNS_KEY_ID`, `APNS_TEAM_ID`), or run this relay with your key and point
your backends at it (`PUSH_RELAY_URL=https://your-relay`), and your app at
it for handles. Deplane's relay only serves the App Store app's bundle id
(`me.deplane.app`), so a build of your own gets nothing through it.

```sh
docker build -f relay/Dockerfile -t deplane-relay .   # from the repo root
docker run -p 8080:8080 \
  -e APNS_KEY="$(cat AuthKey_ABC123DEFG.p8)" -e APNS_KEY_ID=ABC123DEFG -e APNS_TEAM_ID=TEAM123456 \
  -e RELAY_HANDLE_KEY="$(openssl rand -base64 32)" \
  -e RELAY_TOPICS=com.example.yourflights \
  deplane-relay
```

Keep `RELAY_HANDLE_KEY` (in a secret store, never in git): a new one makes
every handle issued with the old one fail (`BadHandle`), and every phone
registers again. To change it without that, give the new one as
`RELAY_HANDLE_KEY` and the old as `RELAY_HANDLE_KEY_PREVIOUS` for as long as
a handle lasts (`RELAY_HANDLE_TTL_DAYS`).

Or without Docker: `npm ci`, `npm run build --workspace packages/apns --workspace relay`,
then `npm run start --workspace relay` with the same variables.

Put it behind HTTPS (a reverse proxy or a tunnel): it speaks plain HTTP
itself. Behind a proxy, tell it where the client's address is, so the
per-address limit counts clients, not the proxy:

- behind Cloudflare (a proxied record or a Tunnel), `RELAY_CLIENT_IP_HEADER=cf-connecting-ip`:
  Cloudflare sets that header to the client's address itself, whatever the
  client sent. Only where nothing but Cloudflare can reach the relay: anyone
  who reaches it directly can write the header.
- behind one proxy that appends the address it saw to `X-Forwarded-For`,
  `RELAY_TRUST_PROXY=on`: the last hop. Not behind two (Cloudflare, then a
  reverse proxy): the last hop is then the first proxy's address.

## The API

There are no accounts. A phone needs nothing to ask for a handle; a server
signs its requests with its own key, which the relay doesn't need to have
seen before. Everything the app and the backends use is here;
docs/PUSH-CONTRACT.md says when each side calls what.

| Method | Path          | Who      | What                                                                                |
| ------ | ------------- | -------- | ----------------------------------------------------------------------------------- |
| GET    | `/health`     | anyone   | `200 {"ok":true,"topics":["me.deplane.app"],"version":"<build>","rawTokens":false}` |
| POST   | `/v1/handles` | the app  | A handle for one device token, for one server                                       |
| POST   | `/v1/push`    | a server | One push to a handle, sent to Apple as given. Answers with Apple's answer           |
| POST   | `/v1/test`    | a server | `{handle}`: a fixed alert to that phone, "Deplane push relay test"                  |

Anything else is a 404, and there are no CORS headers. Every POST is JSON
(`content-type: application/json`), at most 6 KB. `rawTokens` in `/health`
says whether this relay still takes raw tokens (below).

### POST /v1/handles

```json
{
  "token": "<the device token, hex>",
  "environment": "production",
  "topic": "me.deplane.app",
  "server": "<the server's key: pushRegistration.serverKey>"
}
```

- `token`: an APNs device token, a push-to-start token or a Live Activity's
  update token, as hex (64 to 200 characters, an even number).
- `environment`: `production` or `development` (the sandbox), the one the
  token is for.
- `topic`: the app's bundle id (optional; the relay's first topic without
  it). For every kind of token, including Live Activity ones: the bundle id,
  never the `.push-type.liveactivity` topic.
- `server`: the server's public key, 43 base64url characters, exactly as its
  GraphQL `pushRegistration.serverKey` gives it.

```json
{ "ok": true, "status": 200, "handle": "dh1.…", "expiresAt": "2027-02-02T12:00:00.000Z" }
```

`handle` is opaque: an ASCII string starting `dh1.`, at most about 600
characters. Store and send it exactly as given; never parse it. A new ask
gives a new handle every time, even for the same token and server, and each
works until its `expiresAt` (`RELAY_HANDLE_TTL_DAYS`, 60 days by default).
The relay keeps no record of it.

Refusals: `400 BadRequest` (with `detail`), `403 TopicNotServed` (a bundle
id this relay doesn't serve), `429 RateLimited` (more than
`RELAY_HANDLES_PER_TOKEN_PER_MINUTE` for one token, or the address's limit).

### POST /v1/push

```json
{
  "handle": "dh1.…",
  "pushType": "alert",
  "topic": "me.deplane.app",
  "priority": 10,
  "collapseId": "UAL60-KSFO-2026-11-27",
  "payload": { "aps": { "alert": { "title": "UA 60", "body": "Gate C3" } } },
  "apnsId": "1b4e28ba-2fa1-4d2b-883f-0016d3cca427"
}
```

Signed by the server the handle is for (below). `pushType` is `alert`,
`liveactivity` or `background` (a silent refresh, `content-available`),
`priority` 5 or 10 (5 only for `background`, as Apple requires), `topic` the
handle's bundle id (alerts, background) or it plus `.push-type.liveactivity`
(Live Activities). `collapseId` (at most 64 bytes) and `apnsId` (a UUID, sent
as the `apns-id`; one is made up without it) are optional. `environment` may
be left out (the handle has it); if sent, it must be the handle's. Nothing
else is taken.

The payload goes to Apple exactly as given: the relay never adds to or
changes it. (The Deplane backend puts its `server` id beside `aps` itself,
before the push reaches the relay.)

### POST /v1/test

`{"handle":"dh1.…"}`, signed as a push is: a fixed alert, "Deplane push relay
test" / "Pushes through this relay reach this iPhone.", to the handle's app.
The caller chooses no text.

### Answers

Every answer is JSON, in the backend's `ApnsOutcome` shape, with the same
HTTP status as `status` (502 when it's null):

- `200 {"ok":true,"status":200,"apnsId":"…"}`: Apple took it.
- `{"ok":false,"status":…,"reason":"…","gone":…,"retry":…,"detail":"…"}`
  otherwise. `gone: true` means the handle (or token) will never work from
  this server: drop it, as for a token Apple says is gone, and wait for the
  app to register a new one. `retry: true` means try again later. `detail`,
  when there is one, says what was wrong in words.

| Status | `reason`            | `gone` | `retry` | When                                                                                                                        |
| ------ | ------------------- | ------ | ------- | --------------------------------------------------------------------------------------------------------------------------- |
| 400    | `BadRequest`        | false  | false   | Not JSON, a field missing, wrong or unknown, a handle and a token both                                                      |
| 400    | `BadHandle`         | true   | false   | Not a handle this relay's keys sealed, or it was changed                                                                    |
| 401    | `SignatureRequired` | false  | false   | A push or test to a handle without the server's signature                                                                   |
| 401    | `BadSignature`      | false  | false   | A signature header missing, the time more than 5 minutes off, wrong, or reused                                              |
| 403    | `WrongServer`       | true   | false   | The handle was issued for another server's key                                                                              |
| 403    | `RawTokensRefused`  | true   | false   | A raw `token` while `ALLOW_RAW_TOKENS` is off                                                                               |
| 403    | `TopicNotServed`    | false  | false   | A topic not in `RELAY_TOPICS`, or not the handle's app                                                                      |
| 410    | `HandleExpired`     | true   | false   | Past the handle's `expiresAt`                                                                                               |
| 413    | `PayloadTooLarge`   | false  | false   | A body over 6 KB, or a payload over Apple's limit (4 KB alert/background, 5 KB Live Activity)                               |
| 429    | `RateLimited`       | false  | true    | Over a limit below                                                                                                          |
| 502    | (Apple's, or none)  |        | true    | No answer from Apple: `status: null`                                                                                        |
| other  | Apple's own         | …      | …       | Apple's refusal as Apple gave it: `gone` for 410, `BadDeviceToken`, `Unregistered`, `ExpiredToken`; `retry` for 429 and 5xx |

## Server identity

A server is an Ed25519 key pair. The Deplane backend makes one on first use
and keeps it in its database (`push_identity`); its public key, 32 bytes as
base64url without padding (43 characters), is `pushRegistration.serverKey`
in its GraphQL API. The relay never stores it: a handle names the key it was
issued for, and every request from a server is signed with it:

| Header              | Value                                                  |
| ------------------- | ------------------------------------------------------ |
| `Deplane-Server`    | The public key, base64url (43 characters)              |
| `Deplane-Timestamp` | The time now, whole seconds since 1970 (UTC)           |
| `Deplane-Signature` | Ed25519 over the text below, base64url (86 characters) |

The text signed is five lines joined by `\n` (no trailing newline): the
string `deplane-relay-v1`, the method in capitals (`POST`), the path
(`/v1/push`), the timestamp as sent, and the SHA-256 of the exact body bytes,
base64url without padding:

```text
deplane-relay-v1
POST
/v1/push
1800000000
chmfnWTLA0-n0lykyF8VeUyCBbNYaUFYP8NKDkYrAPA
```

The relay refuses a request whose timestamp is more than 5 minutes from its
own clock, whose signature doesn't verify, or whose signature it has already
seen in the last 10 minutes (in memory). `packages/apns/src/relay-auth.ts`
is both sides' code. A push or test to a handle must be signed by the
handle's server; one to a raw token may be signed or not (servers from
before this sign nothing). Signed requests count against their server's own
limit.

## Handles

A handle is the token, its environment, the app's bundle id, the server's
public key, when it expires and 8 random bytes naming it, sealed with
AES-256-GCM under `RELAY_HANDLE_KEY` (`src/handles.ts`). Nobody without the
key can read one or make one, and any change makes it fail to open. So the
relay checks a push with nothing stored: open the handle, check the signer is
its server, that it hasn't expired, and that the push's topic is its app's.

Revoking: handles can't be revoked one by one, because that needs a list the
relay would have to keep, and it keeps nothing. Instead they expire (60 days
by default), and the app asks for fresh ones each time it registers with a
server. A server the app stops registering with (removed, or left) keeps the
handles it had until they expire, and gets none after. Every handle carries a
random id, so a revocation list can be added later without changing the
format. To end every handle at once, change `RELAY_HANDLE_KEY` without
keeping the old one.

## Raw tokens: `ALLOW_RAW_TOKENS`, temporary

Apps from before handles register raw tokens with their servers, and those
servers send them to the relay as `token` and `environment` instead of
`handle`. `ALLOW_RAW_TOKENS=on` takes them (signed or not), as the relay did
before handles. It's **off by default**, and then every raw token is
`403 RawTokensRefused` with `gone: true`, so servers drop them.

It's for test builds of the app from before handles, and goes once none are
left. `relay.deplane.me` has it off.

## Limits

In memory, per relay process, as token buckets (a minute's worth at once,
then refilling steadily):

- per client address: `RELAY_PER_IP_PER_MINUTE` (120) POSTs a minute;
- per server (signed requests, by key): `RELAY_PER_SERVER_PER_MINUTE` (600)
  pushes and tests a minute, whatever the address;
- per device token: `RELAY_PER_TOKEN_PER_MINUTE` (30) pushes,
  `RELAY_TEST_PER_TOKEN_PER_MINUTE` (3) tests and
  `RELAY_HANDLES_PER_TOKEN_PER_MINUTE` (20) handles a minute.

Enough for a household's server; not a defence against someone determined.
Each send is logged as one JSON line: the token's first 8 characters, the
handle's id, the server key's first 8 characters, the topic, push type,
environment, Apple's status and reason, and how long it took; each handle
issued, its token's first 8, server, id, topic and environment. Never the
payload, never the whole token.

What's still weak:

- `CF-Connecting-IP` is only trustworthy from Cloudflare. Anything that
  reaches the relay directly can write it, and so pick its own bucket.
- The rate limits and the signatures seen are in memory, per process: each
  replica has its own, and a restart forgets them. Hence one replica.
- Anyone who knows a raw device token can get a handle for it, for a server
  of their own. Tokens now only ever go from the phone to the relay (and to a
  server with the app's own APNs key, `PUSH=apns`), so that's much harder
  than before, but App Attest on `/v1/handles` would close it.
- A handle can't be revoked before it expires (above).

## The environment

| Variable                             | Default          |                                                                               |
| ------------------------------------ | ---------------- | ----------------------------------------------------------------------------- |
| `APNS_KEY`                           |                  | The APNs auth key's text (the .p8). Required. Never in git                    |
| `APNS_KEY_ID`, `APNS_TEAM_ID`        |                  | The key's id and its team. Required                                           |
| `RELAY_HANDLE_KEY`                   |                  | 32 bytes, base64 or hex: what handles are sealed with. Required. Never in git |
| `RELAY_HANDLE_KEY_PREVIOUS`          |                  | The key before, while handles sealed with it last                             |
| `RELAY_HANDLE_TTL_DAYS`              | `60`             | How long a new handle lasts                                                   |
| `ALLOW_RAW_TOKENS`                   | `off`            | `on`: take raw device tokens too. Temporary (above)                           |
| `RELAY_TOPICS`                       | `me.deplane.app` | The bundle ids it serves, comma-separated. The first is the handles' default  |
| `PORT`                               | `8080`           |                                                                               |
| `RELAY_TRUST_PROXY`                  | `off`            | `on`: the client's address is the last `X-Forwarded-For` hop                  |
| `RELAY_CLIENT_IP_HEADER`             |                  | The client's address is this header's, e.g. `cf-connecting-ip`                |
| `RELAY_PER_IP_PER_MINUTE`            | `120`            | POSTs a minute from one address                                               |
| `RELAY_PER_SERVER_PER_MINUTE`        | `600`            | Pushes and tests a minute from one server                                     |
| `RELAY_PER_TOKEN_PER_MINUTE`         | `30`             | Pushes a minute to one device token                                           |
| `RELAY_TEST_PER_TOKEN_PER_MINUTE`    | `3`              | Tests a minute to one device token                                            |
| `RELAY_HANDLES_PER_TOKEN_PER_MINUTE` | `20`             | Handles a minute for one device token                                         |
| `APNS_HOST`                          | Apple's          | Instead of Apple's hosts; the tests point it at a local stub                  |
| `IMAGE`                              | `dev`            | The build, for `/health`                                                      |

A wrong or missing one stops it at startup, naming the variable (never a
key's text). Under tests and CI, Apple's hosts are refused: `APNS_HOST` must
point at a stub.

## The code

`src/server.ts` is the API, `src/requests.ts` what it takes,
`src/handles.ts` sealing and opening handles, `src/server-auth.ts` checking a
server's signature, `src/targets.ts` turning a handle or token into where a
push goes, `src/answers.ts` what it answers, `src/http.ts` the HTTP plumbing,
`src/rate-limit.ts` the buckets, `src/config.ts` the environment,
`src/main.ts` the process. It uses Node's own `http`, `http2` and `crypto`,
and the APNs client and request signing the backend uses (`@deplane/apns`,
packages/apns/). It imports nothing from `backend/` or `frontend/`
(`npm run boundaries`). Its tests (`npm test --workspace relay`) run it on
this machine against a local stub of APNs (packages/apns/src/stub.ts), never
Apple.
