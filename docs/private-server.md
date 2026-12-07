# A private server on a VPS or a free cloud VM

Deplane's server doesn't need to be reachable from the internet. The iPhone
app connects to it over Iroh, which only needs outgoing connections: no open
port, domain or VPN. Only the web UI (signing in, pairing, adding the
FlightAware key) needs a way in, and on a machine that isn't on your own
network, that should be private.

`platforms/docker/compose.tailscale.yaml` does that with
[Tailscale](https://tailscale.com) (free for personal use): the web UI is
reachable from your own devices on your tailnet, at `http://deplane:3375`,
and nothing is published on the machine.

Starting from a new cloud machine? [vps.md](vps.md) has every step, from
picking a provider to backups, updates and checking it works.

## Run it

On the VM, with Docker installed:

```sh
mkdir deplane && cd deplane
curl -o compose.yaml https://raw.githubusercontent.com/deplane-me/deplane/main/platforms/docker/compose.tailscale.yaml
docker compose up -d
docker compose logs tailscale | grep login.tailscale.com
```

Open the link it prints and sign in to Tailscale: the server joins your
tailnet as `deplane`. Then, on a computer or phone with Tailscale on:

```sh
docker compose logs deplane | grep 'Link:'
```

and sign in at **http://deplane:3375** with that link. Pair your iPhone from
Phones › Pair a phone, and add your FlightAware key in Settings ›
FlightAware, as in the README.

- **No click:** put an auth key from
  https://login.tailscale.com/admin/settings/keys in a file named `.env`
  beside compose.yaml, `TS_AUTHKEY=tskey-auth-…`, before `docker compose up`.
- **Another name:** `TS_HOSTNAME=…` in `.env`.
- **The name doesn't resolve?** Your device may not use Tailscale's DNS
  (MagicDNS): use the server's tailnet address instead, from
  `docker compose exec tailscale tailscale ip -4`.
- **Signed out after a few months?** Tailscale expires a device's login
  (180 days by default): turn that off for the server, at
  https://login.tailscale.com/admin/machines, its menu, Disable key expiry. A
  tagged auth key's device never expires ([vps.md](vps.md), step 6).
- **Stopped answering after the tailscale container restarted on its own?**
  Deplane uses its network and is left with none:
  `docker compose restart deplane`.

## Keep the machine closed

- Open **no inbound ports** in the cloud's firewall (security list, VPC
  firewall rules) beyond SSH, if you use it. Deplane needs none.
- Don't publish 3375 yourself: with `-p 3375:3375` (or `ports:` in a compose
  file), Docker opens the port past the machine's own firewall (ufw). If you
  must reach it without Tailscale, publish it on localhost only,
  `127.0.0.1:3375:3375`, and use an SSH tunnel:
  `ssh -L 3375:localhost:3375 you@your-vm`, then http://localhost:3375.
- The web UI also needs signing in (a one-time link per browser), so it
  isn't open even on your tailnet.

## Where to run it for free

Deplane needs one always-on machine with about 1 GB of memory and a little
disk; it polls FlightAware all day, so a host that sleeps when idle won't do.

- **Oracle Cloud Always Free** (Arm, Ampere A1): the best free option. A
  small instance (1 OCPU, 2 GB) is plenty. A card is needed to sign up, Arm
  capacity is sometimes unavailable in a region, and Oracle may reclaim
  instances it considers idle, so keep backups of the volumes.
- **Google Cloud e2-micro**: free in us-west1, us-central1 and us-east1 (pick
  the _standard_ persistent disk), but the public IPv4 address costs about
  $3.65 a month.
- Container platforms that sleep idle services or have no disk (Render's and
  Railway's free tiers, for example) won't work.
- Paid, from a few dollars a month: OVH, Hetzner, Vultr, DigitalOcean.

Free tiers change; check the provider's own page before you rely on one.
[vps.md](vps.md), "Pick a machine", compares them, with prices.
