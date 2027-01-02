<p align="center">
  <img src="docs/images/hero.png" alt="Deplane: the web UI's flight list in a browser window, and the iPhone app showing a flight in the air in front of it" width="100%">
</p>

<h1 align="center">Deplane</h1>

<p align="center">
  <b>The personal flight tracker.</b> Your flights, and only yours, on a server you own.
</p>

<p align="center">
  <a href="LICENSE.md"><img src="https://img.shields.io/badge/license-FSL--1.1--ALv2-0A0C0F" alt="License: FSL-1.1-ALv2"></a>
  <a href="https://deplane.me"><img src="https://img.shields.io/badge/deplane.me-F4C84A" alt="deplane.me"></a>
  <a href="https://apps.apple.com/app/deplane/id6843504940"><img src="https://img.shields.io/badge/App_Store-iPhone-0A0C0F?logo=apple" alt="Deplane on the App Store"></a>
</p>

Deplane is an [iPhone app](https://apps.apple.com/app/deplane/id6843504940)
and the server it talks to. Save a flight and your
server follows it for you: delays, gate changes, take-off and landing, the
plane flying in, with notifications and Live Activities on your phone. This
repo is the server.

- **Personal.** Your server tracks the flights you save, and the friends
  you invite theirs. No account with us, no ads, no tracking.
- **Self-hosted.** On a Mac, in Docker or on Kubernetes. Your flights stay
  in its database.
- **Source available.** The code is here, under the Functional Source
  License; each release becomes Apache 2.0 two years after it ships.
- **Free.** The app and the server cost nothing. Real flight data comes
  from FlightAware on your own key, inside the spend caps you set.

## Get started in 2 minutes

**1. Run the server.** Either:

- **On a Mac** (macOS 15+, Apple silicon): download
  [DeplaneServer.dmg](https://github.com/deplane-me/deplane/releases/latest/download/DeplaneServer.dmg),
  drag Deplane Server to Applications and open it. It runs from the menu
  bar and shows a pairing QR code.
- **With Docker**:

  ```sh
  mkdir deplane && cd deplane
  curl -o compose.yaml https://raw.githubusercontent.com/deplane-me/deplane/main/platforms/docker/compose.release.yaml
  docker compose up -d
  docker compose logs deplane | grep 'Link:'
  ```

  No settings needed. The last line prints a sign-in link, good for an hour
  (`docker compose exec deplane /nodejs/bin/node dist/cli.js pair` makes a
  new one). It runs the newest release (`latest`); `docker compose pull &&
  docker compose up -d` upgrades (docs/releasing.md has the other tags).

**2. Open the web UI** at http://localhost:3375 and sign in by pasting that
link. (The Mac app has its own window instead.)

**3. Get the iPhone app** from the
[App Store](https://apps.apple.com/app/deplane/id6843504940) (iOS 26) and
**pair it**: Phones › Pair a phone in the web UI, then scan the QR code with
the iPhone's Camera. The phone reaches your server over Iroh, so there's no port forwarding,
domain or VPN to set up.

**4. Add your FlightAware key** in the web UI, Settings › FlightAware (or
the Mac app's Settings). [How to get one](https://deplane.me/flightaware/):
a few steps on FlightAware's site, about 10 minutes. Until then the server runs on Preview, made-up
flights that move through the day like real ones, so you can try everything
for free.
AeroAPI's Personal plan includes $5 of free use every month, plenty for one
person following many flights; Deplane's spend caps stop polling at the
limits you set.

Running on Kubernetes? [platforms/kubernetes](platforms/kubernetes/README.md)
has plain manifests and the commands. On a VPS or a free cloud VM, keep the
web UI private with Tailscale: [docs/private-server.md](docs/private-server.md).

## What it does

<p align="center">
  <img src="docs/images/phones.png" alt="Three iPhone screens: the flight list, a flight before it leaves with its gate and a likely delay, and a flight in the air" width="100%">
</p>

- **Every flight at a glance**: what's in the air, what's landed and what's
  next, with connections worked out.
- **Before you leave**: gates and terminals as they change, a likely delay
  from the plane flying in, when to be at the gate.
- **In the air**: when you'll land, where to go, and the baggage belt.
- **Notifications and Live Activities** for delays, gate changes, take-off
  and landing.
- **Friends**: invite a friend to your server with a link, or share one
  flight; their flights stay theirs.
- **Costs you control**: only saved flights are polled, more often as
  departure and landing get close, inside monthly, daily and hourly caps. A
  typical flight costs about $0.20 to follow, and AeroAPI's Personal plan
  includes $5 of free use a month (docs/server.md, "What it costs").

## Status

Deplane is new. Iroh falls back to n0's public relays when a direct
connection can't be made. [docs/status.md](docs/status.md) has what isn't verified yet and the
known gaps.

## More

|                                                        |                                                                    |
| ------------------------------------------------------ | ------------------------------------------------------------------ |
| [docs/server.md](docs/server.md)                       | Running a server: pairing, signing in, Iroh, pushes, what it costs |
| [docs/configuration.md](docs/configuration.md)         | Environment variables, for automation and advanced setups          |
| [docs/private-server.md](docs/private-server.md)       | A private server on a VPS or free cloud VM, with Tailscale         |
| [docs/vps.md](docs/vps.md)                             | The same, step by step: provider, firewall, backups, updates       |
| [docs/flightaware-key.md](docs/flightaware-key.md)     | Getting a FlightAware key                                          |
| [docs/telemetry.md](docs/telemetry.md)                 | Traces, logs and metrics to your own OpenTelemetry backend (off)   |
| [platforms/kubernetes](platforms/kubernetes/README.md) | Kubernetes                                                         |
| [platforms/macos/README.md](platforms/macos/README.md) | The Mac app                                                        |
| [docs/DESIGN.md](docs/DESIGN.md)                       | How it works, and why                                              |
| [docs/api.md](docs/api.md)                             | The GraphQL API                                                    |
| [docs/development.md](docs/development.md)             | Running it from a checkout                                         |
| [CONTRIBUTING.md](CONTRIBUTING.md)                     | Contributing, and the contributor agreement                        |
| [SECURITY.md](SECURITY.md)                             | Reporting a security problem                                       |
| [docs/status.md](docs/status.md)                       | What isn't verified yet, and the known gaps                        |
| [NOTICE.md](NOTICE.md)                                 | Third-party data, fonts and packages                               |
| [docs/flightaware-data.md](docs/flightaware-data.md)   | How Deplane handles FlightAware data, under AeroAPI's license      |

## FlightAware data

Each server uses its owner's own AeroAPI key, so the owner is FlightAware's
licensee; Deplane's authors never receive anyone's flight data. FlightAware's
raw data is cleared automatically 25 days after it's received (the license
allows 30), keeping each user's own log of the flights they saved (times,
gates, aircraft and seats included) and numbers Deplane works out from it.
Keeping those is Deplane's reading of the license, not FlightAware's.
`FLIGHTAWARE_RETENTION_DAYS` sets the 25 (at most 30), and
`cli flightaware purge` clears it all at once, the logs' gates, aircraft and
seats too. The details, table by table:
[docs/flightaware-data.md](docs/flightaware-data.md). The clean-up is a good-faith measure, not legal advice:
each server's operator is the licensee, responsible for their own use.

## License

Deplane is under the [Functional Source License 1.1, Apache 2.0 future
license](LICENSE.md) (FSL-1.1-ALv2): you can use, change and self-host it,
and each release becomes Apache 2.0 two years after it ships. The name and
icon aren't covered by the license: [TRADEMARKS.md](TRADEMARKS.md). The
privacy policy is at [deplane.me/privacy](https://deplane.me/privacy).

This repository is the server and the Mac app. The iPhone app's source will
be published too, later; it isn't available yet.
