# Running a server

Running and configuring the Deplane server: with no Postgres server, on a
Mac, in Kubernetes, over Iroh, pairing phones, pushes, the audit trail, the
environment and what it costs. The quick start is README.md; running it from
a checkout is docs/development.md; the API is docs/api.md.

## Run it without Postgres

With `DATABASE=pglite` the backend needs no Postgres server: it runs
Postgres itself, in its own process (PGlite: Postgres 18 compiled to
WebAssembly, the same on any machine), with the data in a directory,
`PGLITE_DIR`. For one machine and one owner: a Mac, a Raspberry Pi, a single
container. A cluster runs a Postgres of its own instead (a StatefulSet, in
`platforms/kubernetes/`).

In Docker, one container and a volume for `/data`:

```sh
npm run compose -- --profile lite up --build --wait lite     # the app on :3376
npm run compose -- exec lite /nodejs/bin/node dist/cli.js pair       # a code for the phone
```

With plain Node (24) on a Mac or a Pi, from a checkout:

```sh
npm ci && npm run build
cd backend && DATABASE=pglite PGLITE_DIR=~/deplane/pglite node dist/main.js
```

(or put `DATABASE=pglite` in `backend/.env`; without `PGLITE_DIR` the data is
in `backend/data/pglite`).

How it works (`backend/src/pglite/`):

- At startup PGlite opens `PGLITE_DIR` and serves it on a Postgres socket on
  127.0.0.1, at a port the system picks, which becomes `DATABASE_URL`: the
  migrations, Drizzle and Graphile Worker run as they do on a server.
- One process has the directory at a time: a lock file (`deplane.lock`, its
  pid) refuses a second server. A lock whose process is gone (killed, the
  power lost) is cleared at the next start.
- While the server runs, `server.json` in `PGLITE_DIR` says its port, and the
  CLI (`dist/cli.js api-keys …`, `pair`, `pairing status`, `devices`) goes through its
  socket. With no server running, the CLI opens the directory itself.
- SIGTERM or Ctrl-C stops the worker, then HTTP and Iroh, then the socket,
  and closes PGlite last. A process killed outright (`kill -9`, a Mac app
  force-quit) loses no committed write: Postgres replays its WAL at the next
  start. PGlite doesn't fsync, though, so a power cut can lose the last few
  seconds the system hadn't written to disk yet: the backups are for that.
- Once a day (and at startup, if the newest is a day old) the whole data
  directory goes to `PGLITE_BACKUP_DIR` as a gzipped tarball,
  `deplane-<time>.tar.gz`, the newest 7 kept, each logged in a line.

To restore one, stop the server, then:

```sh
node dist/cli.js pglite restore ../data/backups/deplane-2026-11-29T08-00-00Z.tar.gz
```

It opens the backup in a new directory first, so a bad tarball changes
nothing, and moves the data it replaces aside to
`pgdata.before-restore-<time>`, to delete once you're happy. (In Docker:
`npm run compose -- run --rm lite dist/cli.js pglite restore /data/backups/…`
with the `lite` container stopped.)

PGlite is one Postgres session for every connection, so queries take turns:
fine for one phone, not for many users. It takes about 0.5 GB of memory.

## Run it on a Mac (menu-bar app)

Deplane Server (`platforms/macos/`) is a menu-bar app for a Mac that's left
on (a Mac mini, a desktop): the backend, Node and its dependencies inside the
app, run as above with `DATABASE=pglite` (data in
`~/Library/Application Support/Deplane`), `IROH=on`, and a localhost port. The
phone reaches it over Iroh, with no port forwarding, domain or VPN.

- Launching it shows the pairing QR code until a phone has paired ("Scan with
  your iPhone's Camera, or Deplane › Settings › Data › Scan pairing code");
  after that it starts quietly in the menu bar, and "Pair a phone…" shows a
  code again.
- The menu shows the server's state, the flights tracked, this month's spend,
  the paired phones and how they're connected (Iroh, direct or relay).
- Settings: the FlightAware key (kept in the Keychain), the caps, Start at
  login. While a tracked flight is due a poll it keeps the Mac from idle
  sleep; a closed laptop lid still sleeps it.

Its builds are signed, notarised and update themselves (README.md has the
download). Building it needs Xcode (macOS 15+, Apple Silicon):
platforms/macos/README.md says how, what's in the app and what isn't done yet
(Intel Macs).

## Where it runs

A release publishes an image: `build.yml` runs the checks, pushes
`ghcr.io/deplane-me/deplane:X.Y.Z`, `X.Y`, `X` and `latest`, and signs it.
So does every merge to main, as `<run>-<sha>` and `edge`, never `latest`: a
cluster can deploy each `<run>-<sha>` tag as it appears (they sort by run
number). docs/releasing.md has which tag to run and how a release is cut;
`platforms/kubernetes/` has plain manifests for yours (its README has the
commands).

A key for the phone, from the running pod:

```sh
kubectl -n deplane exec deploy/deplane -- /nodejs/bin/node dist/cli.js api-keys create --name phone --scope flights
```

## Upgrading

Each release's notes say what changed; read a minor version's (0.x) before
you take it. The server migrates its database as it starts, so an upgrade is
the new image and a restart. A downgrade isn't supported: back up the
database (or `PGLITE_DIR`) first if you might want to go back.

- **Docker** (`compose.release.yaml`, `compose.tailscale.yaml`), from the
  directory with `compose.yaml`: `docker compose pull && docker compose up -d`.
  The files run `latest`; put `0.1` or an exact `0.1.0` in `image:` to hold
  back (docs/releasing.md, "Which tag to run").
- **Kubernetes** (`platforms/kubernetes/`): on `latest`,
  `kubectl -n deplane rollout restart deploy/deplane` pulls the new image;
  on a pinned tag, change it in `deployment.yaml` and apply it.
- **The Mac app**: Deplane Server › Check for Updates…, or let it update
  itself.

`GET /api/info` answers the `release` running (docs/api-versioning.md).

### Knowing when there's one

The web UI's Settings › Server has two rows for it:

- **Version**: the release running, linked to its GitHub Release (a
  release, `0.2.0`), or a build of main's `0.2.1-dev` and its
  `<run>-<sha>`, linked to the commit. A build by hand links nowhere.
- **Updates**: "Up to date"; "2 releases behind — 0.3.0 available", with
  a link to that release's notes and the steps above for the server's
  platform; "Ahead of latest release" (a build of main, newer than the
  latest release); or "Couldn't check" and why.

Only releases count: the GitHub Releases tagged `vX.Y.Z`
(docs/releasing.md), never merges to main, and never the Mac app's own
`mac-…` releases. A server on a release is behind only once a newer release
is cut, however much has been merged since; "2 releases behind" counts
those releases.

A build of main made from the very commit a release's tag points at is
that release: "Up to date". Main's builds report the next version with
`-dev` (docs/releasing.md), and the release commit is built before it's
tagged, so its build says `0.2.0-dev` beside `<run>-<sha>`; the server
compares that `<sha>` with the commit the latest release's tag points at.
Only that exact commit counts: a build of main from any other commit
reporting `0.2.0-dev` once 0.2.0 is out is counted a release behind (it's
from before the release, unless it was built in the minutes between the
release's merge and its tag), since telling which side of the tag a commit
is on would take more of GitHub's requests.

The server never updates itself: it only says. To know, it asks GitHub's
API for this repository's list of releases a minute after it starts and
every hour after (whether the last check worked or not), and keeps the
answer in memory, so a release shows within the hour of coming out. It
asks with the last answer's ETag, so an unchanged list comes back empty
(a 304), though without a sign-in GitHub still counts it. A build of main
that may be the latest release's commit (as above) also asks, once per
release, which commit its tag points at: one or two more requests. That
is all that goes: plain HTTPS requests with a fixed `User-Agent`, nothing
about you, your flights or the server, which GitHub sees as it sees any
visitor (its address). Offline, or past GitHub's 60 requests an hour for
an address, it keeps its last answer or says it couldn't check. `UPDATE_CHECK=off` turns it off; it's off under tests and
CI. The API answers the same as `serverInfo { updates }`, with
`releasesBehind` (docs/api.md).

Then, to update (as above):

- **Docker**: `docker compose pull && docker compose up -d`, from the
  directory with `compose.yaml`.
- **Kubernetes**: on `latest`, `kubectl -n deplane rollout restart
  deploy/deplane`; on a pinned tag, change it to the new version in
  `deployment.yaml` and apply it.
- **The Mac app**: it updates itself (Sparkle), or Deplane Server › Check
  for Updates…. Its About shows the version and the commit it was built
  from.

## Iroh

The phone can also reach the backend over [Iroh](https://www.iroh.computer)
(QUIC with hole punching, n0's public relays as the fallback), with no open
port, no domain and no VPN app: it dials the backend's endpoint id, n0's DNS
discovery finds it, and the connection goes direct when the networks allow
(relayed otherwise). IROH-CONTRACT.md, kept with the app as CONTRACT.md is,
is the contract; the code is `backend/src/iroh/`.

- `IROH=on` binds the endpoint when the app starts (off by default, and in
  tests and CI). ALPN `flights/http/1`: each bidirectional stream is one raw
  HTTP/1.1 request, which the backend writes to its own HTTP server on
  127.0.0.1 and whose answer it copies back (`backend/src/iroh/proxy.ts`). It
  never parses HTTP, so auth, the rate limit, logging and GraphQL are the
  HTTPS path's. A request may be up to 1 MiB.
- The identity is the backend's Iroh secret key, one row in `iroh_identity`,
  made on first start: the endpoint id and the ticket never change, and
  there's nothing to configure.
- The **ticket** is the endpoint id alone (`endpoint…`, about 62 characters).
  Pairing links and `serverInfo { routes }` (its `IROH` route) carry it.
  GraphQL's `iroh { enabled endpointId connections { direct relay } }` (any
  `flights` key) says whether it's on and counts the connections open now by
  their path, for a status display.
- The **pairing link**, `deplane://pair?code=…&ticket=…&url=…`, carries a
  one-time code and the ticket, and no key: the phone trades the code for a
  key of its own ("Pair your phone", below).

Metrics: `flights.iroh.connections` (accepted, by the path first chosen),
`flights.iroh.streams` (by outcome: `served`, `empty`, `unreadable`,
`failed`) and the gauge `flights.iroh.connections.open` (by the path each is
on now, `direct` or `relay`). Each connection logs its remote id, its path and
each move between relay and direct.

Known gaps:

- n0's public relays and DNS are "development and hobby" infrastructure:
  Deplane still needs its own iroh-relay (and discovery).
- Every request over Iroh comes from 127.0.0.1 as far as the HTTP server
  knows, so all of them share one rate-limit bucket, and an
  `X-Forwarded-For` the phone sent would be trusted (loopback is a trusted
  proxy).
- Every pod with `IROH=on` binds the same identity. The Deployment runs one
  replica; a rollout's surge has two for a moment, and the phone reconnects
  if its connection was to the old one. Polls and pushes are safe with two
  pods (Graphile Worker hands each job to one), Iroh isn't: it stays one
  replica.

## Pair your phone

The app gets its own API key by pairing, with a **pairing link**,
`deplane://pair?code=…&ticket=…&url=…`, good for 10 minutes and once:
**scan its QR code** with the iPhone (the Camera, or Deplane's Settings ›
Data › Scan pairing code) where the server shows it on a computer, or **tap
Open in Deplane** on the phone itself. Either way the app opens the link and
trades the one-time code inside it (12 characters, `K7QM-3XPD-9T4B`) at
`POST /api/pair`, with no key, for a `flights` key named
`phone: <its name>`. The code is only ever inside the link: nothing asks you
to type it. The link holds no key. PAIRING-CONTRACT.md is the contract; the
code is `backend/src/pairing/`.

The app answers `flights://` links too, for links made before the rename,
but the server makes only `deplane://` ones: a phone that still has the old
Flights app would open a `flights://` link in that instead.

**On the phone itself.** Open the web UI in the iPhone's Safari or Chrome,
make a link (Phones, "Make a Pairing Link", or the Overview's "Pair your
iPhone") and tap **Open in Deplane**: the app opens and pairs. On a phone
the button comes first, above the QR code; on a computer the QR code comes
first, with Open in Deplane and Copy Link (to send the link to the phone,
in Messages say) under it. `cli pair --serve`'s page has the button too. On
the Sign in page (`OPEN_ACCESS` off), a phone can hand the link it's pasted
to the app instead of signing the browser in, with the same button.

**First start.** On a fresh install (no `flights` key yet, and no phone ever
paired) the backend prints a pairing link, good for an hour, in its logs,
with its QR code drawn in block characters, so you can scan it from the
terminal:

```sh
npm run compose -- --profile app logs app        # Docker
kubectl -n deplane logs deploy/deplane           # Kubernetes
journalctl -u <its unit>                         # a Pi: wherever its stdout goes
```

With the release compose file it's `docker compose logs deplane`. Each start
replaces the last start's link. Once one has been redeemed (by a phone or
a browser), nothing is printed at startup again. `PAIRING_BOOTSTRAP=off`
turns it off (it is off under tests and CI). It doesn't depend on
`OPEN_ACCESS`: it's printed either way.

**After that**, from the web page (http://localhost:3375, Phones, "Pair a
phone", once signed in) or the app (Settings › Data › Pair another device),
or from the command line, which prints the QR code and the link only to the
terminal running it:

```sh
npm run cli --workspace backend -- pair --name "Dale's iPad"
npm run compose -- exec app /nodejs/bin/node dist/cli.js pair
docker compose exec deplane /nodejs/bin/node dist/cli.js pair   # the release compose file
kubectl -n deplane exec -it deploy/deplane -- /nodejs/bin/node dist/cli.js pair
```

### Sign in to the web UI

With `OPEN_ACCESS` off, the default, the web UI needs a key too. It asks for
a pairing link pasted (the same links: the first start's, or one made as
above; a bare code works too) and trades its code at `POST /api/pair` with `client: "browser"` for a `flights` key of
its own, named `browser: Web browser (<its name>)`; or you paste a `flights`
key instead. The key is kept in the browser (localStorage) and sent as
`Authorization: Bearer …` on every request. A browser's key isn't counted as
a phone (setupStatus, the Phones page's count): it's listed with the other
keys, where another device can revoke it. Settings › Access › Sign Out
forgets it; a key that stops working (revoked) brings the Sign in page back.

On a new server, if the browser uses the first start's link, the phone pairs
afterwards with a link from the signed-in web UI (Phones, "Pair a phone").
With `OPEN_ACCESS=on` the web UI needs no sign-in: anyone who can reach the
server can do anything the API offers, so only on a network you trust
(behind an Ingress that only your LAN reaches, say).

**A headless Pi**: `--serve` shows the QR code and Open in Deplane on a
temporary web page as well, until the link is used or expires (or Ctrl-C). It listens on
127.0.0.1:8099 and prints how to reach it:

```sh
node dist/cli.js pair --serve                       # on the Pi
ssh -L 8099:127.0.0.1:8099 pi                       # on your computer, then open http://localhost:8099/
kubectl -n deplane exec -it deploy/deplane -- /nodejs/bin/node dist/cli.js pair --serve
kubectl -n deplane port-forward deploy/deplane 8099:8099   # in a second terminal
```

`--host 0.0.0.0` serves it on the network instead, at a random 128-bit path
printed only in that terminal (anything else is a 404); `--port` changes the
port.

**For scripts and apps** (the Mac app uses these): `--json` prints one JSON
line on stdout and nothing else there (anything else goes to stderr). `pair
--json [--name …]` gives `{"id","code","link","ticket","url","expiresAt"}`
(draw `link` as the QR code yourself; not with `--serve`); `pairing status
<id> --json` gives `{"id","expiresAt","redeemedAt","deviceName"}`, the last
two `null` until a phone redeems it; `devices --json` gives the paired
devices, `[{"keyId","name","createdAt","lastUsedAt"}]`. A failure is
`{"error":"NOT_FOUND"|"BAD_INPUT"|"DATABASE_LOCKED"|…,"message":"…"}` with a
non-zero exit (2 for a wrong command line). Instants are ISO 8601 UTC, to the
second. Without `--json`, `pairing status <id>` and `devices` print a line
each for a person.

The page lists the **paired devices** (every working `flights` key), with
Revoke on all but the key it's using; GraphQL's `pairedDevices` and
`revokePairedDevice` are the same. After 10 failed redeems in a minute,
every redeem is refused for a while (`429 RATE_LIMITED`); a wrong, an expired
and a used code get the same `400 INVALID_CODE`. Codes are kept only as their
SHA-256; each one made, redeemed or refused is in the audit trail
(`pairing.*`), without the code or the key.

## Who owns this server

A server has one owner, who sees People, Invite a friend, Settings and the
rest, and members, who see their own flights (docs/api.md, "Users"). Your
phone can end up a member of your own server: redeem one of your own invite
links on it (one meant for a friend, say, or one you opened to try it), and
the server makes a new member for that phone, with a key of its own. The app
then hides what's the owner's, and the flights you save on the phone are the
member's, not yours.

`cli users` fixes it from the command line, against the server's database,
with no key (`backend/src/users/cli.ts`):

```sh
cli users list                            # who's who: role, name, saved flights, live keys
cli users make-owner <user> --merge       # fold the member into the owner (the usual fix)
cli users make-owner <user>               # or swap: the member becomes the owner, the owner a member
cli users rename <user> <name>            # "Owner" to your name, say
cli users disable <user>                  # refuse a stale member's keys (nothing deleted)
cli users enable <user>                   # and let them work again
```

`<user>` is an id, its first 8 characters as `list` shows them, or a name (a
name that's more than one user is refused: use the id). **A change is a dry
run until you add `--yes`**: it prints the users before and after and what it
would move, and writes nothing. Each change is one transaction, with an
audit event (`user.owner_changed`, `user.merged`, `user.renamed`,
`user.disabled`, `user.enabled`); the running server sees it at once, with
no restart.

- `make-owner <user> --merge` moves the member's live keys to the owner (so
  the phone, and its devices and pushes, are the owner's), merges their saved
  flights, followed flights (who shared each kept) and Preview seeds into the
  owner's, skipping what the owner has already, makes others' follows of
  their shares and their open invites the owner's, then disables them. Their
  invite history stays as it was.
- `make-owner <user>` swaps the roles in one transaction, keeping one owner.
  Saved flights stay whose they were. Keys with no user (the CLI's, the Mac
  app's, the web UI's and phones paired as the owner) are the owner's,
  whoever that is, so they go with the role.
- A disabled user can't be made the owner; `enable` them first. The owner
  can't be disabled. Removing a member from the People page is different:
  it revokes their keys and deletes their flights.

Where the server runs:

```sh
npm run cli --workspace backend -- users list
npm run compose -- exec app /nodejs/bin/node dist/cli.js users list
docker compose exec deplane /nodejs/bin/node dist/cli.js users list   # the release compose file
kubectl -n deplane exec deploy/deplane -- /nodejs/bin/node dist/cli.js users make-owner Dale --merge
kubectl -n deplane exec deploy/deplane -- /nodejs/bin/node dist/cli.js users make-owner Dale --merge --yes
```

## Pushes

Notifications and Live Activity updates, through Apple's push service
(APNs), from what the poller already sees: no extra FlightAware calls. The
app registers its phone (`registerDevice`, with its tokens and its two
Settings switches) in a data source; a phone gets the pushes of that data source's saved
flights only, so the preview pushes its own made-up flights, for free. The GraphQL
is in `backend/schema.graphql` (`pushStatus`, `registerDevice`, `removeDevice`,
`registerLiveActivity`, `endLiveActivity`, `testNotification`), behind the
same API key.

What's sent, and when:

| What                 | When                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An alert             | One per flight per poll that found news: cancelled, diverted, no longer cancelled; left the gate, took off, landed, at the gate; a new gate, terminal or belt; a gate departure or arrival time moved 5 minutes. Not the aircraft, a scheduled runway time, or a gate the provider stopped giving (the last one is kept). To every phone with notifications on.                                                                                                                                                                                                                                                                                                                     |
| Live Activity start  | Push-to-start, once per flight per phone, when its best departure is 3 hours off (and not 30 minutes past), or it's on its way and the phone has none yet: checked every minute from what's stored, and at once when a flight is saved inside the window or a phone registers.                                                                                                                                                                                                                                                                                                                                                                                                      |
| Live Activity update | After every poll of the flight, so it never goes stale while the data is current: at once (priority 10) for a new phase, gate, terminal, belt or diversion or a 5-minute move, else quietly (priority 5), an unchanged one carrying only the new `observedAt` and `stale-date`. Its connection, the next flight saved for the same traveller out of where it lands within a day, with its gate, time and a SAFE, TIGHT or AT RISK verdict (STOP for the same flight number going on): when that changes (the next flight saved, taken off, polled with a new gate or time, or this one's arrival moving the verdict), an update goes, at once for a gate, verdict or 5-minute move. |
| Live Activity redraw | While the flight is on its way (off the gate or in the air, not down), every 10 minutes nothing else has gone to it: the same state again, quietly (priority 5, which iOS doesn't count against the activity's budget), so iOS draws it again and its progress bar moves on between polls hours apart. Checked every minute from what's stored: no FlightAware call, so it costs nothing. While it's on its way every update's `stale-date` is at most 15 minutes after it's sent, so a redraw lost still gets it drawn once.                                                                                                                                                       |
| Live Activity end    | At the gate (taken away an hour later), down an hour with still no gate time (some flights never get one: taken away an hour after that), cancelled (four hours later), or the flight taken off (at once). One the phone ended gets nothing more, and isn't started again.                                                                                                                                                                                                                                                                                                                                                                                                          |

`interruption-level` is time-sensitive for a cancellation, a diversion or a
departure gate change before it leaves. A token APNs says is gone is dropped.
Pushes go out through an outbox table, written with the flight's new state,
and are retried with a backoff for about two hours (docs/DESIGN.md,
"Pushes"). Polls and pushes are jobs in Postgres (Graphile Worker, its own
`graphile_worker` schema, made at startup), so two backends running at once
never poll or push twice, and nothing but Postgres is needed (docs/DESIGN.md,
"Background work"). With pushes off, the mutations still work, nothing is sent, and
startup logs one line saying so.

Where pushes go is `PUSH`. Apple only delivers to an app what's signed with a
key from the team that signed it: the App Store app takes pushes only through
Deplane's own push relay (`https://relay.deplane.me`, relay/README.md), which
signs them with that key and keeps nothing. That's where they go with nothing
set, so a server started as above sends notifications and Live Activities to
the App Store app; `PUSH=off` turns them off. The relay only takes pushes for
the App Store app (`me.deplane.app`): an iPhone app you build and sign
yourself takes them from your key, so give the server the key (`APNS_KEY`,
`APNS_KEY_ID` and `APNS_TEAM_ID`, which `PUSH` follows when it's unset) or run
`relay/` with it and set `PUSH_RELAY_URL`. A Preview Server (`PREVIEW_ONLY`)
with none of these set sends none. `pushSettings` (and the web UI's
Settings) says which this server uses, and whether its relay answers.

Through a relay, the server never sees the phone's device tokens: the app
asks the relay for a handle for each token, bound to this server's key, and
registers the handles here; only this server can push to them
(docs/PUSH-CONTRACT.md). The key is made on first use and kept in the
database (`push_identity`): a server whose database is lost gets a new one,
and phones register again. If the relay is one only the server reaches
(`http://relay:8080` beside it in a compose file), set
`PUSH_RELAY_PUBLIC_URL` to where phones reach the same relay.

`testNotification` sends one alert now and says how it went (`sent`, or
APNs' `reason`); one it can't try (pushes off, no such device, no
notification token) is an error. `sendTestNotifications` sends the same
alert to every phone `pushSettings.notifiableDevices` counts (notifications
on, a token, this server not silenced), the way every push goes, and answers
each phone's name with sent or APNs' reason: Settings' Send a Test, on the web
and in the Mac app. A Preview Server refuses it.

### More than one app

One key pushes to every app of its Apple team. `APNS_TOPICS` lists the bundle
ids to push to besides `APNS_TOPIC`, such as a development build's
(`APNS_TOPICS=me.deplane.app.dev`). Each phone registers the one its tokens
are for, and gets all its pushes there; a phone that names none gets
`APNS_TOPIC`'s (docs/PUSH-CONTRACT.md, "More than one app"). Take one off the
list and its phones get nothing until they register with one still on it.
Deplane's own relay serves only the App Store app, so a server that pushes
through it sends a second app nothing: that needs `PUSH=apns` with the
team's key, or a relay of your own.

## The audit trail

Everything the backend knew, decided and sent about each flight, in order,
with the reasons: each poll (when it was due and by which rule, its calls,
their cost and, for a tracked flight, the provider's answer as it came), each
ingest (the state before and after, field by field), each push decided or not
and why, each APNs attempt, each device and Live Activity registered or
ended, the next poll chosen and why, and what the phone says it saw
(`reportClientEvents`). One table, `audit_events`, kept 90 days (14 in the
preview); docs/DESIGN.md, "The audit trail", says what's in each kind and what it
costs (about 0.5 MB a flight). In live, the events that hold FlightAware's
data (polls, provider calls with their answers, ingests, pushes) go after
`FLIGHTAWARE_RETENTION_DAYS` (25), with FlightAware's other raw data
("FlightAware data", below).

## Uptime

The server keeps its own record of when it was up, so the app can say how
reliable it's been (`serverInfo { uptime }`, docs/api.md) whether or not a
phone was looking. Every minute it runs, it notes so (a heartbeat, as it
starts and then each minute: `backend/src/uptime/`). Minutes in a row are a
run, one row in `uptime_runs` (when it started, its latest minute), so the
table grows by a row per outage, not per minute. When the server starts again
after a minute or more with no heartbeat, the minutes between are down: the
machine was off, the process crashed or was stopped, or the database was away
(a heartbeat it can't write is a minute it couldn't have answered either).

- A restart that's back within the minute (a rolling deploy, a quick crash and
  start) misses no minute and isn't down. One that keeps the server away for
  a whole minute or more counts every minute it missed, honestly: a two-minute
  upgrade is two minutes down. Between them, they never put more than a sliver
  on a 30-day percent.
- With several replicas, any one running is the server up, and a minute is
  noted once.
- Only the server notes it: the CLI's commands (`cli pair`, `cli flightaware`)
  never do, so a command run while the server's down doesn't hide the outage.
- Runs that ended over 40 days ago go (the summary covers 30), but the latest
  of them stays, so an outage that began before then still shows.
- It's the server's own data, nothing of FlightAware's or anyone's flights,
  and it stays on the server: it's only ever read through the API, like the
  rest of `serverInfo`, by the owner, members, and on a Preview Server anyone
  (the demo reports its own real uptime). Nothing is sent anywhere.

A server updated to a version that records uptime starts its record then
(`recordingSince`): the days before are empty, not up. Settings › Server in
the web UI shows the last 30 days as one line ("Uptime 99.97% · 30 days").

## FlightAware data

The server is yours and so is the AeroAPI key, so you're FlightAware's
licensee. AeroAPI's licenses allow its raw data to be stored 30 days from
when it's received; a daily job (and one at each start) clears it after
`FLIGHTAWARE_RETENTION_DAYS`, 25 by default and at most 30, and keeps each
user's own flight record: which flight, its times and phase, and numbers
worked out from them. Gates, terminals, the belt, tail numbers, aircraft
types, codeshares and AeroAPI's answers as they came go.
Keep database backups and collected logs no longer than 30 days as well.

`node dist/cli.js flightaware purge --dry-run` says what a purge would
clear; `--yes` clears all of it now, for a server that stops using
FlightAware (remove the key first), and `--flights --yes` deletes every live
flight too. docs/flightaware-data.md has the details, table by table, and
the license terms.

Read it with the API key, from anywhere that reaches the server:

```sh
export DEPLANE_URL=https://… DEPLANE_API_KEY=sk_…
npm run audit -- UA2012 --on 2026-11-27     # one flight: by number, or its id
npm run audit -- --since 12h                # every flight, the last 12 hours
npm run audit -- UA2012 --data-source preview --json # Preview's, as JSON
```

One line per event (UTC and the flight's local time, its id, kind,
correlation id, what caused it, a summary), indented detail (`diff field: old
→ new`, the alert's words, the Live Activity's state, APNs' answer), then
what the checks found, each with its rule: an alert the changes didn't
warrant or worded wrong, news left untold or told twice, a Live Activity left
stale, started twice, redrawn too soon or ended wrong, a stale-date, priority or connection off, a late or
missing poll, a cost that isn't the price list's, a phase going back, an APNs
failure, a push past a switch, a push stuck in the outbox, one the phone never
saw. `--raw` adds the provider's answers (live ones are FlightAware's: they
stay on the server and in your terminal). The queries are `auditTimeline`,
`auditWindow` and `auditChecks` (`backend/schema.graphql`), the script
`scripts/audit.ts`; `dailyActivity` (polls, pushes and the phone's reports
per day) and `latestAuditEvents` sum it up for a status page.

## The environment

`backend/.env.example` lists every variable with its default. The app's own:

| Variable                               | Default                                   |                                                                                                            |
| -------------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `HOST`                                 | every interface                           | The address to listen on: `127.0.0.1` for this machine only (the Mac app)                                  |
| `WEB_UI`                               | `on`                                      | `off`: no web UI at `/` (a 404); `/graphql`, `/api`, `/health` as before                                   |
| `OPEN_ACCESS`                          | `off`                                     | Every request needs a key, the web UI's by signing in; `on`: no key needed (LAN)                           |
| `DATABASE`                             | `postgres`                                | `pglite`: no Postgres server, the data in `PGLITE_DIR` ("Run it without Postgres")                         |
| `PGLITE_DIR`                           | `./data/pglite`                           | With `pglite`: where the data is. `DATABASE_URL` must be unset                                             |
| `PGLITE_BACKUP_DIR`                    | `backups/` beside `PGLITE_DIR`            | With `pglite`: the daily backups, the newest 7 kept                                                        |
| `PREVIEW_ONLY`                         | `off`                                     | `on` (or `1`, `true`): a Preview Server, preview flights only (docs/api.md)                                |
| `PREVIEW_PER_DEVICE_PER_MINUTE`        | `120`                                     | Preview Server: requests a minute one sandbox (`X-Deplane-Device`) may make                                |
| `PREVIEW_PER_IP_PER_MINUTE`            | `300`                                     | Preview Server: sandboxed requests a minute from one client address                                        |
| `PREVIEW_NEW_SANDBOXES_PER_IP_PER_DAY` | `20`                                      | Preview Server: new sandboxes (device ids not seen before) per address a day                               |
| `CLIENT_IP_HEADER`                     | the connection's address                  | Preview and trial servers: a trusted proxy's client-address header (`cf-connecting-ip`; "A trial server")  |
| `PREVIEW_CLIENT_IP_HEADER`             |                                           | `CLIENT_IP_HEADER`'s older name, which still works                                                         |
| `TRIAL`                                | `off`                                     | `on`: a trial server, where anyone may try real flights ("A trial server", below)                          |
| `TRIAL_OPEN`                           | `off`                                     | Trial server: `on` lets new trials start; off, those who have one keep it                                  |
| `TRIAL_FLIGHTS`                        | `2`                                       | Trial server: how many different flights a trial may ever add                                              |
| `TRIAL_SEARCH_CAP_USD`                 | `0.15`                                    | Trial server: what one trial's searches may cost in a month                                                |
| `TRIAL_NEW_PER_IP_PER_DAY`             | `5`                                       | Trial server: new trials from one client address in 24 hours                                               |
| `TRIAL_NEW_PER_DAY`                    | `100`                                     | Trial server: new trials from everyone in 24 hours                                                         |
| `PREVIEW_SANDBOX_IDLE_DAYS`            | `7`                                       | Preview Server: days unused before a sandbox is deleted whole (hourly)                                     |
| `FLIGHT_PROVIDER`                      | `auto`                                    | FlightAware while there's a key (Settings' or `AEROAPI_KEY`), else made up; `aeroapi` or `fake` to pin one |
| `AEROAPI_KEY`                          |                                           | Optional: a key saved in Settings is used over it. Never in git                                            |
| `AEROAPI_BASE_URL`                     | `https://aeroapi.flightaware.com/aeroapi` | The tests point it at a stub                                                                               |
| `AEROAPI_MONTHLY_CAP_USD`              | `5`                                       | The most a (UTC) month may cost; past it, only stored data is served                                       |
| `AEROAPI_SEARCH_SHARE`                 | `0.8`                                     | What searches may use; the rest is kept for tracking                                                       |
| `AEROAPI_HOURLY_CAP_USD`               | `0.5`                                     | The most any 60 minutes may cost, tracking included; `0` turns it off                                      |
| `AEROAPI_DAILY_CAP_USD`                | `2`                                       | The most any 24 hours may cost, tracking included; `0` turns it off                                        |
| `AEROAPI_ALLOW_LOCAL`                  |                                           | `1` to use FlightAware outside production (below)                                                          |
| `AEROAPI_RESULT_SETS_PER_MINUTE`       | `10`                                      | The Personal tier's limit                                                                                  |
| `FLIGHTAWARE_RETENTION_DAYS`           | `25`                                      | Days FlightAware's raw data is kept from receipt; at most 30 (docs/flightaware-data.md)                    |
| `POLLER`                               | `on`                                      | `off` for a pod that shouldn't run the job worker (polls, pushes, the start)                               |
| `IROH`                                 | `off`                                     | `on` to answer over Iroh as well ("Iroh", above)                                                           |
| `PUBLIC_URL`                           |                                           | The https address put in pairing links ("Pair your phone", above)                                          |
| `PAIRING_BOOTSTRAP`                    | `on`                                      | `off`: no pairing code in the logs on first start (off under tests and CI)                                 |
| `UPDATE_CHECK`                         | `on`                                      | `off`: never ask GitHub whether a newer release is out ("Upgrading"; off under tests and CI)               |
| `AIRPORT_LAYOUTS`                      | `on`                                      | Airports' terminals and gates from OpenStreetMap (docs/airport-layouts.md); `off`: none fetched or served  |
| `OVERPASS_URL`                         | `https://overpass-api.de/api/interpreter` | The Overpass API the layouts come from (refused under tests and CI unless on this machine)                 |
| `AIRPORT_LAYOUTS_PER_DAY`              | `50`                                      | The most airports saved flights bring in a day for their layouts; the built-in list isn't counted          |
| `POLL_EVERY_SECONDS`                   | `5`                                       | How often the job worker looks for jobs come due (polls, retries)                                          |
| `POLL_SCHEDULE_JSON`                   |                                           | A partial poll schedule over the shipped one ("Changing the schedule", below)                              |
| `PUSH`                                 | `apns` with a key, else `relay`           | Where pushes go: `apns`, `relay` or `off` ("Pushes", above)                                                |
| `PUSH_RELAY_URL`                       | `https://relay.deplane.me`                | With `relay`: the push relay's address (relay/README.md)                                                   |
| `PUSH_RELAY_PUBLIC_URL`                | `PUSH_RELAY_URL`                          | The same relay as phones reach it, for handles (docs/PUSH-CONTRACT.md)                                     |
| `APNS_KEY`                             |                                           | The APNs auth key's text (the .p8), for `apns`. Never in git                                               |
| `APNS_KEY_ID`, `APNS_TEAM_ID`          |                                           | The key's id and its Apple team: needed with `APNS_KEY` (all three, or none)                               |
| `APNS_TOPIC`                           | `me.deplane.app`                          | The app's bundle id                                                                                        |
| `APNS_TOPICS`                          |                                           | More of the team's apps to push to, comma-separated bundle ids ("More than one app", above)                |
| `APNS_HOST`                            |                                           | Instead of Apple's hosts; the tests point it at a local stub                                               |

Development tokens go to `api.sandbox.push.apple.com`, production ones to
`api.push.apple.com`, as each phone registers. On Kubernetes the three
`APNS_*` secrets come from the Secret `apns` (`envFrom`, optional: the pod
starts without it). Under tests and CI, APNs itself is refused, as FlightAware
is: a key needs `APNS_HOST` pointing at a stub.

The web UI's Settings page can change the monthly, daily and hourly spend
caps and the FlightAware key while it runs: what it saves (the
`server_settings` table) is used over the `AEROAPI_*_CAP_USD` variables and
`AEROAPI_KEY`. The caps hold every provider's calls; their variables keep
the AeroAPI names they started with. In the API they're `spendCaps` and
`setSpendCaps`; the key is `flightAwareSettings`, `setFlightAwareKey` and
`testFlightAwareKey`. Clients name the provider with
`serverInfo { flightData { name } }` (or `usage`'s), not a name of their own.

The caps are counted from this backend's `provider_calls` table, at the cost
the published price list gives (`backend/src/providers/usage/prices.ts`), a
call still pending at the most it could cost. They are estimates, not
FlightAware's bill, and they only cover calls made through this backend:
another copy, another database or the same key used elsewhere isn't counted.

So the real provider is kept out of tests and throwaway databases:

- Under the test runner or in CI (`VITEST`, `NODE_ENV=test` or `CI` set),
  `FLIGHT_PROVIDER=aeroapi` with FlightAware's own `AEROAPI_BASE_URL` stops
  the app at startup (with `auto`, live stays on made-up flights even with a
  key), and the AeroAPI client refuses to send to FlightAware's
  host. The tests' stub of AeroAPI, on a local URL, still runs.
- Outside production (`NODE_ENV` not `production`), FlightAware needs
  `AEROAPI_ALLOW_LOCAL=1` as well, or the app won't start (with `auto`, live
  stays on made-up flights, key or not): a new database
  (after `npm run db:reset`, say) starts at nothing spent and
  forgets what has been. Test with the fake provider, or against the deployed
  backend. `platforms/docker/compose.yaml` and `.env.example` stay on the fake.

## A trial server

With `TRIAL=on` a live server gives anyone who asks a key of their own and
`TRIAL_FLIGHTS` (2) real flights, on the owner's FlightAware key and budget.
It's off by default, and off it changes nothing. How the app starts one:
docs/api.md, "Trials"; why it works as it does: docs/DESIGN.md, "Trials".

**You need FlightAware's permission first.** A trial server shows
FlightAware's data to the public, on your key. Your own use of AeroAPI
doesn't cover that: agree it with FlightAware, on a tier that allows it,
before turning `TRIAL` on where anyone else can reach it
(docs/flightaware-data.md).

- **Its own server.** Run it apart from the one you use: its own database, key
  and caps. Your own flights, and your members', come out of the same budget.
  It won't start with `PREVIEW_ONLY=on` or `OPEN_ACCESS=on`.
- **Behind a proxy, set `CLIENT_IP_HEADER`** to a header the proxy itself
  overwrites with the client's address (`cf-connecting-ip` behind
  Cloudflare). Unset, every phone comes from the proxy's address, so
  `TRIAL_NEW_PER_IP_PER_DAY` is the whole world's limit. Set to a header the
  proxy passes on or adds to (`X-Forwarded-For`, usually), anyone can write
  their own address in it, and the limit is no limit. Nothing should reach
  the server but through the proxy.
- **`TRIAL_OPEN`** is the switch for new trials. Trials that have started go
  on when it's off, and stay limited even with `TRIAL` off.
- **To end one trial**, remove its user on the People page. It shows there by
  its phone's name.

What it can cost: never more than `AEROAPI_MONTHLY_CAP_USD`, whatever the
trials do. Within that:

- Following a flight to its gate is reckoned at $0.25, kept for it in the
  month it flies. No flight is taken on without room for that (`TRIAL_FULL`,
  and no new trials start), so a $10 cap follows about 40 flights a month, 20
  trials' worth.
- A trial's searches stop at `TRIAL_SEARCH_CAP_USD` and, whatever that says,
  at the money the followed flights still need. They can use up the rest of
  the month's search share, though, and then there's no room for new flights.
  At 100 new trials a day, searches could ask for up to $15 a day and two
  flights each for $50 a day: far more than a small cap has, so the cap is
  what decides, and the month fills up early. To keep more of it for
  flights, lower `AEROAPI_SEARCH_SHARE`, `TRIAL_SEARCH_CAP_USD` or
  `TRIAL_NEW_PER_DAY`.
- The hourly and daily caps hold polls back too, and the room for a flight is
  reckoned by the month alone. Set them to what a busy day of followed
  flights costs, not the defaults ($0.50 and $2), or flights stop updating
  on one.

## What it costs

Every provider call goes through one ledger (`provider_calls`): it checks the
month's spend against the cap for the call's purpose and the last hour's and
day's against theirs, waits for the per-minute limit (all counted across pods,
from the table), records the call before it goes out and settles what it
cost. The hourly and daily caps are there so a bug or a runaway loop can't
spend the month in minutes: past one, stored data is served until older calls
leave the window. AeroAPI bills per result set,
a page of up to 15 records; its prices are in
`backend/src/providers/usage/prices.ts`:

| Endpoint                              | Per result set | Used for                                              |
| ------------------------------------- | -------------- | ----------------------------------------------------- |
| `/flights/{ident}`                    | $0.005         | a number's legs near the day, polling, a tail's day   |
| `/flights/{id}/position`              | $0.010         | nothing now (the app estimates it from the times)     |
| `/schedules/{date_start}/{date_end}`  | $0.020         | far-out flights, routes, codeshares                   |
| `/airports/{id}/delays`               | $0.010         | nothing since 2026-12-07 (priced for the audit trail) |
| `/airports/{id}/weather/observations` | $0.002         | nothing since 2026-11-29 (priced for the audit trail) |
| `/operators/{id}`, `/airports/{id}`   | $0.015         | an airline or airport the seed lacks, once            |
| `/account/usage`                      | free           | testing a key (`testFlightAwareKey`, below)           |

`testFlightAwareKey(key)` (the Mac app's Settings › Test Key) tries a key
on `/account/usage`, which FlightAware's pricing page lists at $0.000: the
key given, not saved, or `AEROAPI_KEY` without one, on the fake provider too.
It's recorded in the ledger at $0 and passes no cap, only the per-minute
limit; one test every 5 seconds. It answers `ok`, `outcome` (`ACCEPTED`,
`REFUSED` for a 401 or 403, `UNREACHABLE`), `httpStatus`, a `message`, and
the key's calls and cost this month as FlightAware counts them. The key
itself is never logged, recorded or answered with.

**A read never calls the provider.** `myFlights`, `flight`,
`position` and everything else a page asks for answer
from what's stored. Only three things ask: the poller, on the schedule
below; `addFlight` (one lookup by number, unless a search just stored the
flight's live record); and the two searches, `flightsByNumber` and
`flightsByRoute`, whose answers are kept 6 hours, so the same search again
within that costs nothing (and a flight opened from it shows what it found).
An airline or airport the seed lacks is looked up once and kept for good.
Searches stop at 80% of the cap; the last 20% is
only for tracking saved flights.

Only saved flights are polled, by one plain function of the phase and the
best times known at that poll (estimated over scheduled, worked out again at
every poll, so a delay moves a flight back into a sparser band and an earlier
time tightens it), reading one table, `backend/src/flights/poll-schedule.ts`.
A poll is never planned past the start of the next band:

| When                                | Polls                                                          |
| ----------------------------------- | -------------------------------------------------------------- |
| More than 47 h out                  | the timetable 30 and 7 days before ($0.020), then 47 h         |
| 47 h to 6 h before                  | one look at 47 h, the next at 6 h                              |
| 6 h to 2 h before                   | hourly (an early notice of a delay is what the app is for)     |
| 2 h to 1 h before                   | every 30 min                                                   |
| The last hour                       | every 10 min                                                   |
| Due out and not gone                | every 10 min; every 30 after 2 h; hourly after 12; stops at 24 |
| Taxiing out                         | every 5 min                                                    |
| In the air                          | nothing, but one look halfway on a flight over 3 h             |
| 45 to 20 min before landing         | every 10 min                                                   |
| The last 20 min, landed, taxiing in | every 5 min                                                    |
| Past its landing time, not down     | every 10 min; every 30 after 2 h; stops at 24                  |
| In the air with no landing estimate | hourly                                                         |
| Down 1 h and still no gate time     | stop (some never get one); finished, shown by its runway times |
| At the gate                         | once more 15 min later (the belt), then stop; none past 2 h    |
| Diverted                            | every 10 min until it's in                                     |
| Cancelled                           | stop                                                           |

The halfway look is for the landing estimate, which moves most in the air:
the approach looks are planned from it, so a landing 40 minutes early still
gets them. Each poll is $0.005 (a `/flights` page).

From 6 hours before departure the poll also
follows the inbound plane: the aircraft's day once (the inbound flight and
its earlier legs), then the inbound flight alone at each poll until it's at
the gate.

A flight saved more than 6 hours before it leaves, with a terminal FlightAware
hasn't given yet, gets one look at its number's last 10 days (one
`/flights` page, as tracking), for the terminal it usually uses
(docs/airport-layouts.md, "The usual terminal"): +$0.005 once per saved
flight, never again for it, and nothing for one whose terminals are known.

What a flight costs, end to end, on time, its plane in an hour before
(`backend/src/flights/poll-life.ts` works it out; `poll-life.spec.ts` lists
every poll of a 5.5 h and a 1.5 h flight):

The table doesn't count that look (+$0.005 once per saved flight, for one
saved days ahead):

| Flight, saved                | Polls | Calls | Cost   |
| ---------------------------- | ----- | ----- | ------ |
| 3 h, 10 days out             | 29    | 36    | $0.195 |
| 3 h, 60 days or a year out   | 30    | 37    | $0.215 |
| 3 h, 3 hours before          | 23    | 26    | $0.13  |
| 12 h (or 5.5 h), 10 days out | 30    | 37    | $0.20  |

The 3-hour one saved 10 days out: the timetable once ($0.02), 28 looks at the
flight ($0.14), and its plane's day and inbound flight ($0.035). Opening
it, however often, costs nothing. At $5 a month that's about 20 tracked
flights with room for searching.

AeroAPI's Personal plan includes $5 of free use every month, or $10 for
ADS-B feeders ([FlightAware's AeroAPI
page](https://www.flightaware.com/commercial/aeroapi/), checked December
2026), plenty for one person following many flights. The default caps are
$5 a month, $2 a day and $0.50 an hour, so with the defaults the monthly cap
sits at the free use: at the cap, polls and searches stop until the month
resets (UTC), and the server shows what it has stored. Raise the cap and
FlightAware bills what goes over the free use. The ledger counts by
`prices.ts`, not FlightAware's invoice, and other use of the same key counts
against the free use too, so the caps are a limit you set rather than a
guarantee of a $0 bill.

Where it went is in the `usage` query (the app's Settings shows it), from
`provider_calls` and the audit trail, free like any read: `byPurpose`
(tracking, searches, …, each with a label), `byEndpoint`
(with each one's price), `byFlight` (per saved flight, the calls tied to no
flight as one row and the flights since removed as another), `byDay` (in the
phone's zone, `timeZone`), `refusals` (the calls the caps or the rate limit
stopped, by window), `caps` (the month's, day's and hour's), and
`projectedMonthUsd` (the month-to-date spend over the time the month has run,
times its length), `monthResetsAt`, `dayFreesAt` and `hourFreesAt`. Each
breakdown starts at the month's start unless given a `since`:

```graphql
{
  usage {
    spentUsd
    caps {
      monthlyCapUsd
    }
    projectedMonthUsd
    byPurpose {
      label
      spentUsd
    }
    byFlight(limit: 5) {
      name
      spentUsd
    }
  }
}
```

### Changing the schedule

Every interval is in that one table (minutes): the departure bands (each
`from`/`until` minutes before departure, polled `every` minutes), the
overdue steps, taxiing, how long after wheels on a flight with no gate time
is given up on (`taxiInStopAfter`), the halfway look (`minFlight`, `at`),
the approach bands, the belt, diversions, the safety net, and how long a
search is kept. It's checked when the app starts (positive durations, bands meeting
end to end down to the departure or landing), and a bad one stops it.

- To try one without a release, set `POLL_SCHEDULE_JSON` to a partial table,
  merged over the shipped one (objects key by key, arrays whole), with a new
  `version`: `{"version":"trial-1","departure":{"overdue":[…]}}`.
- To cost one first: `npm run schedule -- --hours 5.5` prints every poll of a
  flight that long and what it costs; `--schedule proposed.json` uses a
  proposed table, `--saved 0.125` saves it 3 hours before, `--json` gives it
  all.
- To judge one from the audit trail: every `poll.planned` event names the
  table's version (`schedule`) and the `band` that planned it, and every `ingest` lists
  what changed. How late a change was noticed is the time between the poll
  that saw it and the poll before (`npm run audit -- <flight>`: the `diff`
  lines under an ingest, and the poll times above them); compare that, and
  `spentUsd`, between flights polled under two versions. The `poll-cadence`
  check works each plan out again with the table the app runs on, and skips
  plans made under another version.
