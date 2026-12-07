# Deplane on Kubernetes

Plain manifests for any cluster: the server (`deployment.yaml`), its Service,
and Postgres as a StatefulSet with a volume from the cluster's default
StorageClass (`postgres.yaml`). No operator, CRD or Ingress controller is
needed.

## Run it

```sh
git clone https://github.com/deplane-me/deplane.git && cd deplane
kubectl create namespace deplane
kubectl -n deplane create secret generic deplane-db --from-literal=password="$(openssl rand -hex 24)"
kubectl apply -k platforms/kubernetes
kubectl -n deplane rollout status deploy/deplane --timeout=5m
```

Then open the web UI from your machine:

```sh
kubectl -n deplane port-forward svc/deplane 3375:3375
```

and go to http://localhost:3375. It asks you to sign in with a pairing link,
which the server prints each time it starts until a phone is paired:

```sh
kubectl -n deplane logs deploy/deplane | grep 'Link:'
kubectl -n deplane exec deploy/deplane -- /nodejs/bin/node dist/cli.js pair   # a new link at any time
```

Paste the link into the web UI's sign-in. From there, pair your iPhone
(Phones) and add your FlightAware key (Settings › FlightAware). Until you
add a key, the server runs on Preview's made-up flights and costs nothing.

The phone reaches the server over Iroh, so it needs no Ingress, domain or
open port. To reach the web UI without `port-forward`, add an Ingress (or a
Gateway route) for the Service `deplane`, port 3375, the way your cluster
does it, and set `PUBLIC_URL` to its address (docs/configuration.md).

## Change it

- Settings go in `deployment.yaml`'s `env`: docs/configuration.md lists
  them. The FlightAware key can come from a Secret there too
  (`AEROAPI_KEY`), though the one saved in the web UI wins. Notifications
  and Live Activities go to the App Store app through Deplane's push relay
  with nothing set; `PUSH=off` turns them off (docs/server.md, "Pushes").
- The image is `ghcr.io/deplane-me/deplane:latest`, the newest release; a minor
  version such as `0.1` takes only its patches, and an exact version such as
  `0.1.0` pins one
  (docs/releasing.md, "Which tag to run"). To upgrade on `latest`,
  `kubectl -n deplane rollout restart deploy/deplane` (docs/server.md,
  "Upgrading").
- Back up the `data-postgres-0` volume, or run Postgres the way you run it
  elsewhere and point `DATABASE_URL` at it.

## Remove it

```sh
kubectl delete namespace deplane
```

That deletes the database's volume as well.
