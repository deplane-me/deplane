# The app: the backend (backend/), serving the frontend's build (frontend/)
# from the same process. Built with the repo root as its context (the COPY
# paths below are from there), which Dockerfile.dockerignore, beside this
# file, trims:
#
#   docker build -f platforms/docker/Dockerfile .
#
# Built for linux/amd64 (the Talos cluster's workers) and linux/arm64
# (Apple-silicon Macs, Raspberry Pis) by .github/workflows/build.yml, on an
# amd64 runner. The build stages run on the runner's own platform
# ($BUILDPLATFORM): what they make is the same on any (JavaScript, and
# node_modules installed with --ignore-scripts and without optional
# packages, so nothing native), but for Iroh's prebuilt module, which the
# iroh-native stage fetches for the target's platform by name. The last
# stage only copies files in, so the arm64 image builds without emulating
# arm64: keep RUN out of it.
#
# Built on Debian 13 (trixie) so that anything compiled at install time
# matches the glibc of the runtime image below.
FROM --platform=$BUILDPLATFORM node:24-trixie-slim AS build
WORKDIR /app
# Where npm installs from: the homelab's npm cache in CI (the workflows pass
# it in), npmjs anywhere else. npm reads it from the environment.
ARG NPM_CONFIG_REGISTRY=https://registry.npmjs.org/
# The manifests first, so a change to the code alone reuses the install layer.
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
# The other workspaces: @deplane/apns (the backend's APNs client) and the
# push relay (not in this image: relay/Dockerfile builds its own).
COPY packages/apns/package.json packages/apns/
COPY relay/package.json relay/
# --ignore-scripts: no install script runs in the image. The project's own
# (`prepare`) installs git hooks, which a build has no use for, and
# package.json's allowScripts denies the dependencies' anyway.
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build --workspace packages/apns --workspace backend --workspace frontend \
  && npx turbo prune backend --docker --out-dir /pruned

# What the backend needs at run time, and nothing else: not the frontend's
# packages (its build is static files) nor anyone's devDependencies. npm can't
# install one workspace's dependencies alone, so `turbo prune` (above) writes
# the backend's slice of the lockfile. It's the same until a dependency
# changes, so this install is usually cached.
FROM --platform=$BUILDPLATFORM node:24-trixie-slim AS runtime-deps
WORKDIR /app
ARG NPM_CONFIG_REGISTRY=https://registry.npmjs.org/
COPY --from=build /pruned/json/ ./
# --omit=optional too: a devDependency that's also some package's optional
# peer (typescript, for drizzle-orm) is marked devOptional, and --omit=dev
# alone keeps it. Nothing optional is needed to run: what else this drops is
# pg's Cloudflare Workers socket. (PGlite, DATABASE=pglite's database, is a
# dependency: WebAssembly, the same on any platform.) /data: an empty
# directory, for a volume DATABASE=pglite keeps its data in (compose.yaml's
# lite profile), owned by the image's user so a new volume is too.
RUN npm ci --ignore-scripts --omit=dev --omit=optional && mkdir -p backend/node_modules /data

# The one native package the app runs: Iroh's prebuilt module (@number0/iroh,
# docs/server.md "Iroh"), which npm finds among @number0/iroh's optional
# dependencies, so --omit=optional above leaves it out. The same pruned
# lockfile installed again, with optional packages, for the image's platform
# (linux, glibc, the target's CPU) rather than the build machine's, and only
# that package is kept (copied in below). The same inputs as runtime-deps, so
# it's cached as that is.
FROM --platform=$BUILDPLATFORM node:24-trixie-slim AS iroh-native
WORKDIR /app
ARG NPM_CONFIG_REGISTRY=https://registry.npmjs.org/
ARG TARGETARCH
COPY --from=build /pruned/json/ ./
RUN cpu="$(if [ "$TARGETARCH" = arm64 ]; then echo arm64; else echo x64; fi)" \
  && npm ci --ignore-scripts --omit=dev --os=linux --cpu="$cpu" --libc=glibc \
  && mkdir /native \
  && cp -r "node_modules/@number0/iroh-linux-$cpu-gnu" /native/

# Distroless: Node and the app, and nothing else. No shell, no package
# manager, no OS tools for an attacker (or a CVE scanner) to find. Its
# entrypoint is node, so CMD is node's arguments. To look inside a running
# pod, use `kubectl debug` with an ephemeral container.
FROM gcr.io/distroless/nodejs24-debian13:nonroot
WORKDIR /app/backend
ENV NODE_ENV=production
# The tag this image was pushed as (the workflow passes it), for the app to
# report which build is running: X.Y.Z from a release, <run>-<sha> from main.
ARG IMAGE=unknown
ENV IMAGE=$IMAGE
# The release it reports (docs/releasing.md): X.Y.Z from a release,
# X.Y.Z-dev from main; package.json's version when empty (a build by hand).
ARG RELEASE=
ENV RELEASE=$RELEASE
COPY --from=runtime-deps /app/node_modules /app/node_modules
COPY --from=iroh-native /native/ /app/node_modules/@number0/
COPY --from=runtime-deps /app/backend/node_modules ./node_modules
# @deplane/apns, which node_modules/@deplane/apns links to (npm's workspace
# link): its package.json and build.
COPY --from=build /app/packages/apns/package.json /app/packages/apns/
COPY --from=build /app/packages/apns/dist /app/packages/apns/dist
COPY --from=build /app/backend/package.json ./
COPY --from=build /app/backend/dist ./dist
# The migrations, which the app applies when it starts (src/database/).
COPY --from=build /app/backend/drizzle ./drizzle
COPY --from=runtime-deps --chown=65532:65532 /data /data
# Where the backend looks for it (WEB_ROOT's default): ../frontend/dist.
COPY --from=build /app/frontend/dist /app/frontend/dist
# The image's `nonroot` user, by number: Kubernetes' runAsNonRoot can only
# verify a numeric user (platforms/kubernetes/deployment.yaml runs it as
# 65532 too).
USER 65532:65532
# PORT's default (backend/src/env.ts): 3375, "DEPL" on a phone's keypad.
EXPOSE 3375
# Tracing first, before the app's imports resolve: see backend/src/tracing.ts.
CMD ["--import", "./dist/tracing.js", "dist/main.js"]
