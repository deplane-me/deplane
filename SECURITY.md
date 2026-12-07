# Security

## Reporting a problem

Please report security problems privately, by email to
[support@deplane.me](mailto:support@deplane.me), not in a public issue or
pull request. Say what you found, how to reproduce it and what it lets
someone do. You'll get a reply within a few days.

Please give us a reasonable time to fix it before you tell anyone else.

## What's in scope

- This repo: the server (`backend/`), its web UI (`frontend/`), the push
  relay (`relay/`), the Mac app (`platforms/macos/`) and the published images
  (`ghcr.io/deplane-me/deplane`, `ghcr.io/deplane-me/deplane-relay`).
- Deplane's own push relay at `https://relay.deplane.me`.

Things that matter most here: anyone reaching a server's flights, keys or
settings without an API key or a pairing link; a member of a server seeing
another's flights; a server pushing to a phone that never registered with
it; the server spending past its FlightAware caps; a secret (an AeroAPI key,
an APNs key, a pairing code) logged or sent anywhere.

## Supported versions

Only the latest release and `main` get fixes.
