# Deplane on a VPS, step by step

From a new cloud machine to the iPhone paired, in about 20 minutes: Ubuntu
24.04, Docker, and `platforms/docker/compose.tailscale.yaml`, so the web UI
is reachable only on your own Tailscale network (your tailnet) and the
machine opens no port for Deplane. The phone reaches the server over Iroh,
which only needs outgoing connections. [private-server.md](private-server.md)
is the short version; this is every step, with how to check each one.

You need:

- A cloud account (below: which one), and an SSH key on your computer.
- A [Tailscale](https://tailscale.com) account (free for personal use), with
  Tailscale on the computer you'll open the web UI from.
- The iPhone app, from the
  [App Store](https://apps.apple.com/app/deplane/id6843504940), and
  optionally a FlightAware key ([flightaware-key.md](flightaware-key.md)). Without one the server runs on
  Preview, made-up flights, so you can try it all first.

## 1. Pick a machine

Deplane, its Postgres and Tailscale use about 400 MB of memory together (0.1.0,
idle), so a machine with 1 GB is enough and 2 GB is comfortable. It must be
always on: it polls FlightAware all day. Arm and x86 both work: the images
(`ghcr.io/deplane-me/deplane`, `postgres:17-alpine`,
`tailscale/tailscale`) are published for linux/amd64 and linux/arm64.

Prices as the providers' own pages showed them on 2026-12-07. They change:
check before you rely on one.

| Provider                                                                                                                 | Plan                         | Machine                                   | Per month                 | Notes                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------ | ---------------------------- | ----------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| [Oracle Cloud Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) | VM.Standard.A1.Flex (Arm)    | up to 2 OCPU, 12 GB in total, free        | $0                        | Best free option. 1 OCPU / 6 GB is plenty. A card at sign-up; capacity and idle reclaim, below.                         |
| Oracle Cloud Always Free                                                                                                 | VM.Standard.E2.1.Micro (x86) | 1/8 OCPU, 1 GB                            | $0                        | Not tried. 1/8 OCPU is slow: expect image pulls and the first start to take minutes. Add swap (step 3).                 |
| [Google Cloud free tier](https://docs.cloud.google.com/free/docs/free-cloud-features)                                    | e2-micro (x86)               | 2 shared vCPU (25% of one), 1 GB, 30 GB   | about $3.65               | The IPv4 address: below. Add swap.                                                                                      |
| [DigitalOcean](https://www.digitalocean.com/pricing/droplets)                                                            | Basic, 1 GiB                 | 1 vCPU, 1 GiB, 25 GiB, 1,000 GiB transfer | $6                        | Simplest paid option, IPv4 included, New York regions. The $4 droplet (512 MiB) is too small.                           |
| [OVHcloud US](https://us.ovhcloud.com/vps/)                                                                              | VPS-1                        | 2 vCore, 4 GB, 40 GB NVMe                 | from $4.54                | The most machine for the money; "from" may mean a commitment term: read the order page.                                 |
| [Hetzner](https://www.hetzner.com/cloud/cost-optimized/)                                                                 | CAX11 (Arm) / CX23 (x86)     | 2 vCPU, 4 GB, 40 GB, 20 TB                | €6.49 / €5.99 + VAT       | Germany and Finland only; showing "currently unavailable" on 2026-12-07. Hetzner's US locations sell only larger plans. |
| [Vultr](https://www.vultr.com/pricing/)                                                                                  | Cloud Compute, 1 GB          | 1 vCPU, 1 GB                              | $5                        | Not confirmed on Vultr's page (it didn't load for us).                                                                  |
| [Raspberry Pi 5](https://www.raspberrypi.com/products/raspberry-pi-5/) at home                                           | 2 GB or 4 GB                 | 4 Arm cores                               | a few watts, after the Pi | No cloud. Steps 3 to 10 apply (Raspberry Pi OS or Ubuntu Server); it's only up while your home internet is.             |

**Our pick:** free, Oracle's Ampere A1 (Arm), 1 OCPU and 6 GB, Ubuntu 24.04.
Paid, a $6 DigitalOcean droplet (1 GiB, Ubuntu 24.04), the least to go wrong.

About Oracle's free tier ([Oracle's page](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)):

- **Capacity.** "Out of host capacity" when creating an A1 instance means
  there's none free in your home region just now: try another availability
  domain, or try again later. Accounts upgraded to Pay As You Go get capacity
  more easily, and Oracle still doesn't charge for what's within the Always
  Free limits.
- **Idle reclaim.** Oracle may reclaim an Always Free instance that, over 7
  days, uses under 20% CPU (95th percentile), under 20% network and (A1
  only) under 20% memory. A Deplane server is mostly idle. Pay As You Go
  accounts are widely reported not to be reclaimed, but Oracle's page
  doesn't say so. Either way, keep backups (step 9).
- **Home region only**: Always Free resources are only in the region you
  pick when you sign up.
- Oracle's Ubuntu images come with their own iptables rules that let in
  only SSH. Leave them; skip ufw in step 4.

About Google's: the e2-micro is free in us-west1, us-central1 and us-east1
only, with a 30 GB _standard_ persistent disk (pick it: the default
balanced disk isn't free) and 1 GB of egress a month
([Google's page](https://docs.cloud.google.com/free/docs/free-cloud-features)).
Its public IPv4 address isn't: $0.005 an hour, about $3.65 a month
([pricing](https://cloud.google.com/vpc/network-pricing#ipaddress)). Without
one the machine can't reach the internet (short of Cloud NAT, which costs
more), and Deplane, Docker and Tailscale all need to.

## 2. Create the machine

- **Image:** Ubuntu 24.04 LTS (on Oracle, "Canonical Ubuntu 24.04"; pick
  the aarch64 image for an A1 shape).
- **SSH key:** paste your public key (`cat ~/.ssh/id_ed25519.pub`; no key
  yet: `ssh-keygen -t ed25519`). Don't set a password login.
- **Public IPv4:** yes. The machine needs to reach the internet (Docker's
  registries, Tailscale, Iroh, FlightAware), and the cheap way to that is a
  public address. Nothing will listen on it but SSH.
- **Firewall / security list:** allow SSH (TCP 22) in, nothing else. Better,
  allow 22 only from your own IP address. Oracle's default security list
  allows 22 from anywhere, and nothing else; Google's default network does
  the same (`default-allow-ssh`); on DigitalOcean and Hetzner, add a cloud
  firewall with only 22 in.

Then, from your computer (`ubuntu` on Oracle, `root` on DigitalOcean and
Hetzner, and on Google the user name at the end of the SSH key you gave it):

```sh
ssh ubuntu@<the machine's public IP>
```

## 3. Updates, and swap on a 1 GB machine

```sh
sudo apt update && sudo apt full-upgrade -y
sudo apt install -y unattended-upgrades
sudo dpkg-reconfigure -plow unattended-upgrades   # answer Yes
sudo reboot
```

unattended-upgrades installs Ubuntu's security updates every day. It doesn't
reboot unless you set `Unattended-Upgrade::Automatic-Reboot "true";` in
`/etc/apt/apt.conf.d/50unattended-upgrades`; reboot yourself now and then
(`cat /var/run/reboot-required` says when one's due). It doesn't update
Docker either, which comes from Docker's own repository: `sudo apt upgrade`
does.

On a machine with 1 GB of memory, add 1 GB of swap so an image pull or an
upgrade can't run it out:

```sh
sudo fallocate -l 1G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## 4. The machine's own firewall

The cloud firewall (step 2) is the one that matters. ufw on the machine is a
second layer, for when the cloud's is changed by mistake:

```sh
sudo ufw allow OpenSSH
sudo ufw enable
sudo ufw status
```

(Skip this on Oracle's Ubuntu image, whose own iptables rules already do it.)

**Docker publishes ports past ufw.** A container port published with
`ports:` in a compose file, or `-p 3375:3375`, is reachable from the internet
even with ufw on and no rule allowing it: Docker writes its own iptables
rules, which packets meet before ufw's
([Docker's page](https://docs.docker.com/engine/network/packet-filtering-firewalls/)).
`compose.tailscale.yaml` publishes nothing, which is why the cloud firewall
and ufw only ever need SSH. Don't add `ports:` to it. If you must reach the
web UI without Tailscale, publish it on the loopback address only,
`127.0.0.1:3375:3375`, and use an SSH tunnel
([private-server.md](private-server.md)).

**SSH over Tailscale only** (optional). You can close port 22 to the
internet altogether and reach the machine with
[Tailscale SSH](https://tailscale.com/kb/1193/tailscale-ssh) instead. The
Tailscale container in step 6 is Deplane's, in its own network: it can't
give you a shell on the machine. Install Tailscale on the machine itself
too:

```sh
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up --ssh --hostname deplane-host
```

Open the link it prints, sign in, and check `ssh ubuntu@deplane-host` works
from your computer. Then remove the SSH rule from the cloud firewall (and
`sudo ufw delete allow OpenSSH`). The machine is then two devices on your
tailnet: `deplane-host` (the machine, for SSH) and `deplane` (Deplane's web
UI). The trade-off: if Tailscale on the machine breaks, or its key expires
(step 6, "Key expiry"), SSH goes with it, and the way back in is the
provider's web console (Oracle's Console connection, Google's serial
console, DigitalOcean's Droplet Console, Hetzner's console). Keeping 22 open
with key-only logins is fine too: it's the default on all of these images.

## 5. Install Docker

Docker's own packages, from its apt repository
([Docker's page](https://docs.docker.com/engine/install/ubuntu/)); Ubuntu's
`docker.io` package has no Compose v2:

```sh
# Add Docker's official GPG key:
sudo apt update
sudo apt install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc

# Add the repository to Apt sources:
sudo tee /etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}")
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF

sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker $USER
```

Log out and back in (for the `docker` group), then `docker compose version`
should answer. Membership of `docker` is as good as root on this machine:
keep it to your own user.

## 6. Start Deplane

Sign in to Tailscale first, in two places on its admin console:

- **Your tailnet's MagicDNS** is on by default
  ([DNS](https://login.tailscale.com/admin/dns)): it's what lets your
  devices open `http://deplane:3375`.
- **A device called `deplane` already?** (an older test, at
  [Machines](https://login.tailscale.com/admin/machines)) Remove it, or the
  new one is named `deplane-1`.

Then, on the machine:

```sh
mkdir ~/deplane && cd ~/deplane
curl -o compose.yaml https://raw.githubusercontent.com/deplane-me/deplane/main/platforms/docker/compose.tailscale.yaml
echo "POSTGRES_PASSWORD=$(openssl rand -hex 16)" >> .env
```

The database's password is only ever used inside the machine (its port isn't
published), but a random one costs nothing. Set it now, before the first
start: Postgres takes it when it creates the database, and changing it in
`.env` later breaks the connection.

Then join the tailnet one of two ways.

**With a sign-in link** (simplest):

```sh
docker compose up -d
docker compose logs tailscale | grep login.tailscale.com
```

Open the `https://login.tailscale.com/a/…` link it prints, on your computer,
and connect the device. It joins as `deplane`, as your own device.

**With an auth key** (no click; tagged, so it never expires). In the admin
console's [Access controls](https://login.tailscale.com/admin/acls), add a
tag to the policy file's `tagOwners`, `"tag:deplane": ["autogroup:admin"]`,
then make a key at [Keys](https://login.tailscale.com/admin/settings/keys):
"Generate auth key…", not reusable, with Tags on and `tag:deplane` chosen.
Then:

```sh
echo "TS_AUTHKEY=tskey-auth-…" >> .env
docker compose up -d
```

The key is used once (the device keeps its login on the `tailscale` volume),
so delete that line from `.env` once it's joined. If your policy file has
rules of its own instead of the default allow-all, add one letting your own
devices reach `tag:deplane:3375`.

**Key expiry.** A device signed in with a link is signed out after your
tailnet's key expiry (180 days by default), and the web UI stops answering
on your tailnet until you sign it in again. The iPhone app keeps working
(Iroh doesn't go through Tailscale). For a server, turn that off: on
[Machines](https://login.tailscale.com/admin/machines), the `deplane` row's
**…** menu, **Disable key expiry**. A device joined with a tagged auth key
has key expiry off already
([Tailscale's page](https://tailscale.com/kb/1085/auth-keys)). The auth key
itself expires (90 days at most), but that only matters for joining.

**Another name:** `TS_HOSTNAME=…` in `.env`, before the first start.

## 7. Check it's running

```sh
docker compose ps
```

All three are `Up`, and deplane `(healthy)` (it takes about 20 seconds; on a
tiny machine, minutes). Then:

```sh
docker compose exec tailscale tailscale status                         # the tailnet: deplane, and your devices
docker compose exec tailscale wget -qO- http://127.0.0.1:3375/health    # {"status":"ok","apiVersion":1}
docker compose exec tailscale wget -qO- http://127.0.0.1:3375/api/info  # "release":"0.1.0", say
docker compose logs deplane | grep -E 'migrated|Iroh endpoint online|Pushes'
```

(The Deplane image has no shell or wget; the Tailscale container shares its
network, so it asks.) The logs should say "The database is migrated", "Iroh
endpoint online" and "Pushes go through Deplane's own push relay at
https://relay.deplane.me".

From your computer, on the tailnet:

```sh
curl http://deplane:3375/health
```

And from anywhere else, the machine's public address has nothing on 3375:
`nc -zv -w 5 <public IP> 3375` fails. On the machine, `sudo ss -ltnp` lists
nothing of Docker's (no `docker-proxy`, nothing on 3375 or 5432), and
`docker compose ps` shows no `0.0.0.0:` port on any of the three.

## 8. Sign in, pair the phone, add the key

1. On the machine, the first start's sign-in link (good for an hour):

   ```sh
   docker compose logs deplane | grep 'Link:'
   ```

   Expired? `docker compose exec deplane /nodejs/bin/node dist/cli.js pair`
   makes a new one.

2. On your computer, open **http://deplane:3375** and paste the link (all of
   it, `deplane://pair?code=…`) to sign in.
3. **Phones › Pair a phone**, and scan the QR code with the iPhone's Camera.
   The phone doesn't need Tailscale: the app reaches the server over Iroh.
4. **Settings › FlightAware**: paste your key, and check the spend caps
   ($5 a month, $2 a day, $0.50 an hour by default). Until then the server
   runs on Preview flights.

Then save a flight on the phone, and send yourself a test notification
from the app, to see the whole path work: phone to server over Iroh, server
to phone through the push relay.

## 9. Backups

Everything Deplane keeps is in its Postgres database, the `db` volume:
flights, users, paired phones, the FlightAware key and spend caps, and the
server's Iroh identity (so a restored server is the same server to the
phone). The `tailscale` volume only holds the device's tailnet login: if
it's lost, sign in again (step 6).

A nightly dump, kept for 14 days. `crontab -e` and add:

```sh
15 3 * * * cd ~/deplane && mkdir -p backups && docker compose exec -T db pg_dump -U app -d app --format=custom > backups/deplane-$(date +\%F).dump && find backups -name '*.dump' -mtime +14 -delete
```

(The `\%` is crontab's: a bare `%` ends the command there.) A dump on the
same machine doesn't survive losing the machine: copy them off now and then,
from your computer, `scp 'ubuntu@deplane-host:deplane/backups/*.dump' .`
(or the public IP). The dump holds your FlightAware key: keep it private.

To restore one (into a new server too, after step 6):

```sh
docker compose stop deplane
docker compose exec -T db pg_restore -U app -d app --clean --if-exists < backups/deplane-2026-12-07.dump
docker compose start deplane
```

## 10. Updating

The file runs `latest`, the newest release. Read the release's notes
(https://github.com/deplane-me/deplane/releases), then:

```sh
cd ~/deplane
docker compose pull && docker compose up -d
docker image prune -f
```

and step 7's checks again. The server migrates its database as it starts; a
downgrade isn't supported, so take a dump first (step 9) if you might want to
go back. Before 1.0 a minor version (0.2.0) may change how a server is set
up; to take only patches of the one you're on, pin the minor version in
`compose.yaml`:

```sh
sed -i 's#ghcr.io/deplane-me/deplane:latest#ghcr.io/deplane-me/deplane:0.1#' compose.yaml
```

[releasing.md](releasing.md), "Which tag to run", has the tags, and how to
check an image's signature.

## When something's wrong

- **The web UI doesn't answer, and the phone says the server is offline**,
  though `docker compose ps` says healthy: the `tailscale` container was
  restarted on its own (a crash, or `docker restart`), and Deplane, which
  uses its network, was left with none. `docker compose restart deplane`
  fixes it. (`docker compose up -d` after a pull recreates both together.)
- **`http://deplane:3375` doesn't resolve**: your computer isn't on the
  tailnet, or doesn't use MagicDNS. Use the address instead:
  `docker compose exec tailscale tailscale ip -4`, then
  `http://100.x.y.z:3375`.
- **The tailscale logs print a new login link after a restart**: the device
  was removed from the tailnet, or its key expired. Open the link, then turn
  off key expiry (step 6).
- **Out of memory on a 1 GB machine** (`dmesg | grep -i oom`): add the swap
  in step 3.
- What to send when asking for help: `docker compose ps`,
  `docker compose logs --tail 100 deplane tailscale` (the sign-in links in it
  are one-time and short-lived, but remove them anyway), and step 7's
  `/api/info`.

## Removing it

```sh
cd ~/deplane
docker compose down -v
```

`-v` deletes the volumes: the database and the Tailscale login. Take a dump
first if you want to keep anything. Then remove `deplane` (and
`deplane-host`, if you added it) from the tailnet at
[Machines](https://login.tailscale.com/admin/machines), and delete the
machine at your provider, with its boot volume (Oracle keeps it unless you
tick "Permanently delete the attached boot volume") and any reserved IP
address. Paired phones stop reaching the server; remove it in the app.
