# Deplane Server (macOS)

A menu-bar app that runs the Deplane backend on a Mac that's left on, for
your iPhone to reach over Iroh: no port forwarding, domain or VPN. Launching
it shows the pairing QR code until a phone has paired; after that it lives in
the menu bar. While one of its windows is open it's in the Dock and Cmd-Tab
too, with its own menu bar (`App/System/DockPresence.swift`). macOS 15 or
later, Apple Silicon only.

## Build and run

The app needs a Mac with Xcode, XcodeGen and just (`just setup`), and Node 24
for the backend bundle. From this folder:

```sh
just bundle   # the backend, Node and node_modules into build/backend
just run      # build, then open the app
just check    # swift-format + the unit tests
just quit     # quit it (it stops the backend)
```

`just build` alone builds `build/xcode/Build/Products/Debug/Deplane
Server.app`; without a bundle it still builds, and says so when it runs.
`scripts/bundle-backend.sh` also runs on Linux, so the bundle can be built
elsewhere and copied into `build/backend`; `DEPLANE_ROOT=<checkout>` bundles
the backend from another checkout, such as a branch that isn't merged yet.

`open deplane-server://status` opens the Deplane Server window
(`?page=spend`, or `flights`, `iphone`, `activity`, `logs`, `settings`, on that
page), `open deplane-server://pair` the pairing window and
`open deplane-server://settings` the window's Settings page, from a terminal
or over SSH. Debug builds also take `deplane-server://gallery` (the design
system's gallery, `DESIGN.md`; `?section=status`, `&appearance=light`) and
`deplane-server://snapshot?dir=/tmp/shots&name=pairing`,
which writes PNGs of the app's own windows (`screencapture` over SSH has no
Screen Recording permission): `&part=header`, `header-highlighted` or `info`
draws one of the menu's custom items on the menu material, `&part=icon` the
menu bar icon's looks on light and dark, `&menu=1` the open menu (its text
doesn't come out: macOS 26 draws a menu's text with vibrancy, which the hook
can't capture), `&page=overview` (or another page; `&page=flights&flight=<id>` one tracked flight's page) opens the Deplane Server
window on that page and writes it after `&wait=` seconds (4 by default, for
its data and the globe; as the window server composited it, glass and all,
which an app may do for its own windows without the permission; `&scroll=400`
scrolls the page down that far first),
`&page=gallery&section=colours` the gallery on a section,
`&page=settings&keytest=<a bogus key>` runs Test Key on it first (it's in
the URL: never a real key), and `&appearance=dark`, `light` or `system`
switches first (the app's appearance, and Settings › Appearance, which is
saved: end on `dark`, the default). With more than one build on
the Mac, `open -a "<the build>.app" '<url>'` sends it to the right copy (a
plain `open` can start another build, which quits at once: one server per
Mac).

## What's in the app

`scripts/bundle-backend.sh` builds the backend (not the web status page: the
app runs it with `WEB_UI=off` and has its own window), prunes
the backend to its production dependencies as the Dockerfile does (with
Iroh's prebuilt `@number0/iroh-darwin-arm64` added, and PGlite, which is
WebAssembly), and adds Node from nodejs.org (darwin-arm64, the same major as
the image's, checksum pinned in the script). The Xcode build copies it into
`Contents/Resources/backend`:

```
Deplane Server.app/Contents/
  MacOS/Deplane Server              the Swift app (2 MB, debug)
  Resources/backend/
    bin/node                        Node 24 (118 MB)
    node_modules/                   the backend's production dependencies (~135 MB)
    backend/dist, drizzle/, package.json, node_modules/
```

About 260 MB in all; the largest parts are Node, PGlite (22 MB), Nest and
OpenTelemetry. Source maps and type declarations are left out.

## How it works

- **The backend** runs as a child process: `bin/node --import
  backend/dist/tracing.js backend/dist/main.js` (tracing.js loads nothing
  unless Diagnostics names an endpoint),
  with `DATABASE=pglite`, `PGLITE_DIR=~/Library/Application Support/Deplane/data`
  (backups beside it, in `backups/`), `PORT` a free port (the same one again
  when it's free), `IROH=on`, `PAIRING_BOOTSTRAP=off`, `WEB_UI=off` (no web
  page at `/`: the app has its own window), `NODE_ENV=production`,
  and the FlightAware key and caps from Settings (`FLIGHT_PROVIDER=aeroapi`
  with a key, `fake` without). Its output goes to
  `~/Library/Logs/Deplane/backend.log`, rotated at 5 MB (3 kept), with the
  app's own lines marked `[Deplane Server …]`.
- **Supervision** (`App/Backend/BackendSupervisor.swift`, its decisions in
  `App/Models/Supervision.swift`): it's up when `/health` answers. A crash
  starts it again after 1 s, 2 s, 4 s … up to a minute; a run that lasted a
  minute starts the count again. A start that doesn't answer in 90 s is
  killed and counts as a crash. Quitting the app sends SIGTERM and waits for
  the exit (SIGKILL after 20 s), so PGlite closes cleanly and removes its
  lock. A backend left running by a killed app is found by the data's lock
  file and stopped at the next launch; a lock left by a crash is cleared by
  the backend itself (`backend/src/pglite/lock.ts`).
- **The app's key.** The menu's numbers come from the backend's GraphQL, which
  needs a `flights` key. At each start of the backend the app makes one with
  `cli api-keys create --name mac-app --scope flights` (the CLI reaches the
  running server through `PGLITE_DIR/server.json`, no key needed) and keeps
  it in memory only; keys earlier runs made are revoked. Nothing is stored,
  so there's no secret at rest and no Keychain prompt when an ad hoc signed
  build changes, and a restored backup (which lacks the key) just gets a new
  one. Its keys are named `mac-app`, and don't count as paired phones.
- **Pairing** (`App/Models/PairingController.swift`): `cli pair --json` makes
  a code. The window draws its link as a QR code (CoreImage), shows the
  grouped code and a countdown, makes the next code a minute before this one
  expires, and polls GraphQL's `pairing(id)` (or `cli pairing status <id>
  --json`) every 2 s. A redeemed code shows "Paired with <device>", and how
  it's connected once Iroh has a path (`iroh { connections { direct relay } }`).
  While no phone is paired (no key but the app's own), launching opens the
  window, and so does revoking the last phone.
- **Keeping awake** (`App/System/KeepAwake.swift`): while a tracked live
  flight's next poll is within 30 minutes (`myFlights { nextPollAt }`), an
  IOPMAssertion stops idle system sleep, so the poll happens. A closed
  laptop lid still sleeps the Mac: a Mac mini or a desktop left on is the
  right fit.
- **The menu** (`App/Menu/`): an `NSStatusItem` with a native `NSMenu`,
  which macOS 26 draws as glass. The icon is the app icon's route
  (`MenuBarGlyph.swift`, a template image: dimmed with the dot hollow while
  the server isn't up, struck through when it crashed). The first item is a
  SwiftUI view: the app icon, "Deplane Server", the state with its dot, and a
  chevron; clicking it opens the Deplane Server window on Overview. Then an
  info block (flights, this month's spend, phones, Iroh, version, and a
  button that copies a plain-text summary), the flight keeping the Mac awake
  if one is, Pair a Phone…, About Deplane Server (the version, and the
  commit it was built from linked to GitHub: `App/Models/AboutInfo.swift`,
  from `DEPLANE_COMMIT`, which the justfile and scripts pass from git),
  Check for Updates…, Settings… and Quit.
- **The design system** (`App/Design/`, `DESIGN.md`): the iPhone app's
  Board look (its palette, colour only for meaning, SF Mono for times,
  codes and money) as tokens and components, on the system's own parts
  wherever they fit (Form, Table, Gauge, Charts, the system's button
  styles); every part in the gallery (`App/Gallery/`, Debug builds).
- **The Deplane Server window** (`App/Views/Dashboard/`): the Board look,
  dark unless Settings › Appearance says Light or System (the pairing
  window too; the menu follows the Mac). Liquid Glass only on the
  navigation: a `NavigationSplitView` with the system's sidebar, and the
  toolbar; the pages are solid panels. There's no Refresh: the window keeps
  itself current (below). **Overview**: the
  satellite globe (an `MKMapSnapshotter` of MapKit's 3D imagery, with the
  flight in the air, or the next, drawn over it as a great circle by
  `Models/GlobeMath.swift`'s projection, measured against the imagery;
  mirrored under the sidebar), the verdict ("All normal", or what's wrong)
  beside the next poll's split-flap countdown, four cards (the server's
  uptime, polls, spend, the iPhone) with 30-day strips, the month's spend
  as a chart with its projection and cap, and the tracked flights with the
  latest few things that happened. Then **Flights**, **Spend**, **iPhone**
  (Revoke…, Pair a Phone…), **Activity** (the trail's latest events),
  **Logs** (the server's state, Restart Server, the log's last lines) and
  **Settings**. The status is read whenever the server says something
  changed (below), as the menu's, and when the window opens; while the
  window's open, its history too: `usage { byDay byFlight refusals }`,
  `dailyActivity` and `latestAuditEvents`. The server's uptime is the app's
  own record (`UptimeLog`, `uptime.json` beside the data: per day, the
  seconds it was up of those the app ran, and whether a phone connected),
  since a backend can't know when it was down.
- **Keeping current** (`App/Models/ServerEvents.swift`): the app holds the
  backend's `GET /api/events` open (Server-Sent Events, with its key; the
  root README's "The API"), read with URLSession's `bytes(for:)` and parsed
  by `SSELineSplitter` and `SSEParser`. Each `event: changed` (a burst of the
  audit trail's events, or the phone's Iroh connections changing) reads the
  status and the window's history again, a burst of them once (300 ms), and
  so does each (re)connect. When the stream ends (the server restarted, on a
  new port and key) it connects again to wherever the server is now, after
  the server's `retry:` doubling to at most 30 s (`ReconnectBackoff`). A
  read once a minute is the safety net; the time-based labels tick by
  themselves (`TimelineView`).
- **Settings** (the window's Settings page; the menu's Settings… opens
  it): the FlightAware key (a generic password in the login
  keychain, passed to the backend in its environment), the monthly, daily and
  hourly spend caps, their own group (UserDefaults), the windows' appearance (System, Light or
  Dark, UserDefaults `appearance`), Start at login (`SMAppService`), and the data
  and log folders. Saving restarts the backend. With no key, Settings shows
  how to get one: the website's guide (`App/Models/KeyGuide.swift`,
  `App/Views/KeyGuideSection.swift`), read with URLSession from
  https://deplane.me/flightaware/guide.json as the web UI reads it
  (docs/flightaware-key.md), its screenshots by `AsyncImage` from their URLs
  (a dashed box until one loads, or when it doesn't). The app bundles none of
  it, so the guide changes without a release; when it can't be read
  (offline), one line and Open the Full Guide, to the website's page. The Overview leads with Add a FlightAware key
  for real flights (`KeySetupCard`, "…to start real flights again" once
  there are real flights saved), whose Add a Key… opens Settings, until a
  key is saved, as the web UI's Overview does; Remove… asks first, and
  brings both back. The data source, Live or
  Preview, is each phone's choice; the server answers both. Test Key (`App/Views/KeyTestSection.swift`)
  asks the backend's `testFlightAwareKey` with the key typed in the field
  (before it's saved) or the saved one: FlightAware's free usage call, the
  answer as a status tag (Key works, Refused (401), Couldn't reach
  FlightAware) with the backend's sentence under it.
- **Notifications** (Settings, `App/Views/NotificationsSection.swift`,
  `App/Models/PushSettings.swift`): where the server's pushes go, as the
  root's push relay contract has it. **Deplane push relay (ours)**, the
  default, is the only way the App Store iPhone app gets notifications
  (`PUSH=relay`, `PUSH_RELAY_URL=https://relay.deplane.me`, the
  backend's `OUR_PUSH_RELAY_URL`, public; it takes only the handles an app
  from after relay handles gives, docs/PUSH-CONTRACT.md). **Your own relay** is for an iPhone app you
  build and sign yourself: run `relay/` with your APNs key and give its
  address (https, or http only for localhost); without a good address it's
  off. **Off** is `PUSH=off`. An APNs key in the app itself: later. Saving
  restarts the backend. The status line is the backend's `pushSettings`
  (reachable, not reachable and why, or doesn't serve the app's bundle id),
  read whenever the server starts and with Check Again; a backend without
  the query says "Not reported". **Send a Test** under it asks the backend's
  `sendTestNotifications`: the iPhone's test alert to every phone it
  notifies, the way its pushes really go (server → relay → Apple → phone),
  and says how each went in one line ("Sent to Dale's iPhone", "Dale's iPad:
  BadDeviceToken"). It's off, with the reason, when pushes are off, the relay
  doesn't answer or no phone has notifications on, and for 5 seconds after a
  test (the relay limits `/v1/test`).
- **Diagnostics** (Settings, `App/Views/DiagnosticsSection.swift`,
  `App/Models/TelemetrySetting.swift`): an OpenTelemetry endpoint, empty
  (off) by default. With one (http or https), the backend is started with
  `OTEL_EXPORTER_OTLP_ENDPOINT` and sends its traces, logs and metrics
  there, redacted (docs/telemetry.md). Saving restarts the backend.

Nothing is sent anywhere else: no analytics, and no diagnostics unless you
name an endpoint in Settings › Diagnostics. The app reaches
the website only for the key guide (above) and Sparkle's appcast (below),
and the backend only FlightAware, Iroh's relays, the push relay chosen
in Settings and that endpoint.

The backend listens on 127.0.0.1 only (`HOST=127.0.0.1`), so nothing else
on the network reaches its port: the phone comes in over Iroh.

## Checks

`just check` is swift-format
(`.swift-format`, as deplane-ios: no force unwraps or `try!`) and the XCTest
unit tests, built with warnings as errors: the supervisor's backoff and
states, the CLI's JSON, the event stream's parsing and reconnecting, the
code's renewal and countdown, keeping awake, the backend's environment
(pushes included), a relay's address, the push status line, the log's rotation, the website's key guide (read from a made-up guide.json), and the window's Overview (the verdict, the countdown,
uptime, the spend's projection, the flight rows and latest lines, the
globe's projection). Pull requests' CI doesn't build the app (only
`mac-release`, below), and the repo's Node checks and git hooks don't read
this folder: run `just check` on a Mac before a pull request that changes it.

## Signing and notarization

`just notarize` archives the Release build, has Xcode sign it with the
team's Developer ID (`DEVELOPMENT_TEAM` in `project.yml`), uploads it to
Apple's notary service with the Apple ID signed into Xcode, waits for the
ticket, staples it, and zips the app to `dist/DeplaneServer.zip`. Signing
needs the login keychain, which is locked over SSH, so over SSH the recipe
runs in the desktop session (`scripts/desktop.sh`): someone has to be logged
in on the Mac. `just sign-local` does the same without uploading, to look at
the signatures first.

- Debug builds stay ad hoc (`CODE_SIGN_IDENTITY: '-'`), so `just build`,
  `run` and `check` work over SSH. Release has the hardened runtime.
- The bundle carries two pieces of machine code besides the app: `node` and
  Iroh's `iroh.darwin-arm64.node`. The "Sign the backend" build phase signs
  them with the build's identity, the hardened runtime and a timestamp, and
  node with `App/node.entitlements`. Xcode's Developer ID export re-signs both
  in place (in `Contents/Resources`) and keeps node's entitlements and runtime
  flag; `notarize.sh` prints each one's authority and entitlements to check.
  Apple's guidance is to keep code out of `Contents/Resources` (in
  `Contents/MacOS` and `Contents/Frameworks`, with symlinks back); do that if
  a later Xcode stops re-signing them there.
- node's only entitlement is `com.apple.security.cs.allow-jit`: V8 uses
  MAP_JIT memory on Apple silicon, and PGlite (WebAssembly) ran with just
  that. No `disable-library-validation`: Iroh's module is signed by the same
  team, which the hardened runtime requires (an ad hoc node can't load it).
- Checked 2026-11-29: Apple accepted it ("source=Notarized Developer ID"),
  Gatekeeper accepts it quarantined, and the notarised app's backend started
  (PGlite migrated, Iroh online) and made pairing codes.

## Releasing

A release is a GitHub Release `mac-<version>-<build>` in this repo with
the downloads, and a new https://deplane.me/mac/appcast.xml pointing at it,
which installed copies read.

1. **Build it.** Run the `mac-release` workflow
   (`.github/workflows/mac-release.yml`): Actions › mac-release › Run
   workflow, or `gh workflow run mac-release.yml -R deplane-me/deplane`. It
   runs only from main. After `just bundle` and `just check`, `just publish`
   (`scripts/publish.sh`) notarises the app with a build number
   (`YYYYMMDDHHMM`) and makes, in `DEPLANE_RELEASE_DIR`:
   - `DeplaneServer.dmg`, the download: a drag-to-Applications disk image
     (`scripts/dmg.sh`, dmgbuild, no Finder needed): the app beside an
     Applications shortcut on `dmg/background.png` (from
     `dmg/background.html`: `node platforms/macos/scripts/dmg-background.mjs`,
     with Playwright). Signed only if a local Developer ID exists; the app
     inside is notarised and stapled either way.
   - `DeplaneServer.zip`, the same app zipped: what Sparkle downloads.
   - `appcast.xml`, Sparkle's feed with this one build, its enclosure the
     Release's `DeplaneServer.zip`, signed with the update key
     (`scripts/sparkle.sh appcast`).
   - `mac.json`: version, build, tag, date and size.

   The workflow then makes the Release with the DMG, the zip and
   `appcast.xml`. The newest DMG is always
   https://github.com/deplane-me/deplane/releases/latest/download/DeplaneServer.dmg.

2. **Publish the feed.** The website (deplane-me/website, served from its
   main) has the feed as `mac/appcast.xml`.
   `scripts/appcast-pr.sh <tag>` takes the Release's `appcast.xml` and opens a
   pull request there; merging it is what offers the build to installed
   copies, within the hour. With a `WEBSITE_TOKEN` secret on this repo (a
   fine-grained token with contents and pull requests write on
   deplane-me/website) the workflow's last step does this itself; without
   one, its summary gives the command.

`DEPLANE_PAGE_DIR`, if set, also copies the DMG, zip and `mac.json` into a
folder's `mac/`, and the appcast into its `mac/updates/`, for a download page
served from somewhere else.

### The runner

The workflow runs on a self-hosted Mac with the label `macos-mini`: signing
needs a logged-in session's unlocked keychain, with the team's Developer ID,
an Apple ID signed into Xcode for notarisation, and the Sparkle key exported
by `just sparkle-key`. A runner installed over SSH still sees the keychain
as locked, so `just publish` goes through `scripts/desktop.sh` there, which
passes the `DEPLANE_*` variables on. It only runs `workflow_dispatch`, never
a pull request's code; in a public repo, require approval for fork pull
requests' workflows, or move the runner to a private repo that does the
release.

On GitHub's hosted macOS runners (`runs-on: macos-15`) there's no keychain
to borrow, so the job would need, as secrets: the Developer ID Application
certificate and its private key as a .p12 with its password (imported into a
temporary keychain), an App Store Connect API key (its .p8, key ID and
issuer ID) for `notarytool` in place of the Apple ID in Xcode, and the
Sparkle private key as `SPARKLE_PRIVATE_KEY`, which `scripts/sparkle.sh`
reads before any file. `scripts/notarize.sh` signs and notarises through
Xcode's export with the Apple ID today, so it would change too: export
with `-authenticationKeyPath`, `-authenticationKeyID` and
`-authenticationKeyIssuerID`, or `xcrun notarytool submit --key`.

## Updates

Sparkle 2.10.1 (`App/System/Updater.swift`): Release builds check `SUFeedURL`
(https://deplane.me/mac/appcast.xml) hourly and install new builds in the
background; the menu has Check for updates… and the version. Updates must be
signed with the EdDSA key whose public half is `DEPLANE_SPARKLE_PUBLIC_KEY`
in `project.yml`. `just sparkle-key` makes it once, in the login keychain,
and exports it to a file (`SPARKLE_KEY_FILE`) that `scripts/sparkle.sh
appcast` signs with; `SPARKLE_PRIVATE_KEY`, the key itself, takes its place
on a CI runner. The private key is never in the repo. Losing it means
installed copies can't update: keep a backup (`generate_keys -x <file>`).

The app was once Flights Server (another bundle id). Its first launch as
Deplane Server moves the old `~/Library/Application Support/Flights` and
`~/Library/Logs/Flights` to `…/Deplane` (`LegacyFolders` in
`App/Models/Paths.swift`), so the data, pairing and backups come with it.

Sparkle can't update an app macOS runs from a hidden copy of a download, so
a Release build opened from anywhere but Applications (Downloads, the disk
image) offers to move itself there (`App/System/MoveToApplications.swift`)
and relaunches with `-moved-to-applications`, which waits for the old copy
to quit rather than handing over to it.

## Not done yet

- Intel Macs (Node and Iroh's module are arm64 only).
- Pushes go through Deplane's push relay (Settings › Notifications); your
  own APNs key in the app comes later.
- Iroh needs its own relay before this goes to anyone else.
