# The push relay (relay/README.md): Node, the relay's build and its one
# dependency, @deplane/apns, and nothing else. Built with the repo root as its
# context, since it needs packages/apns/ beside it; Dockerfile.dockerignore,
# beside this file, trims it:
#
#   docker build -f relay/Dockerfile -t deplane-relay .
#
# .github/workflows/build.yml publishes it as ghcr.io/deplane-me/deplane-relay,
# for linux/amd64 and linux/arm64, which runs https://relay.deplane.me. The
# build stage runs on the build
# machine's platform and the last only copies files in, so the arm64 image
# builds without emulating arm64: keep RUN out of the last stage.
FROM --platform=$BUILDPLATFORM node:24-trixie-slim AS build
WORKDIR /app
# Where npm installs from: npmjs unless the build says otherwise.
ARG NPM_CONFIG_REGISTRY=https://registry.npmjs.org/
# The manifests first, so a change to the code alone reuses the install
# layer. npm ci reads every workspace's; only the two built here install.
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY packages/apns/package.json packages/apns/
COPY relay/package.json relay/
# --ignore-scripts: no install script runs in the image.
RUN npm ci --ignore-scripts --workspace packages/apns --workspace relay
COPY packages/apns/ packages/apns/
COPY relay/ relay/
RUN npm run build --workspace packages/apns --workspace relay

# Distroless: Node and the relay, no shell, no package manager. Its
# entrypoint is node, so CMD is node's arguments. @deplane/apns is copied in
# as relay/node_modules/@deplane/apns (in the repo it's npm's link to
# packages/apns/), so the image has no links and no other node_modules.
FROM gcr.io/distroless/nodejs24-debian13:nonroot
WORKDIR /app/relay
ENV NODE_ENV=production
# The tag this image was built as, for /health's version: X.Y.Z from a
# release, <run>-<sha> from main.
ARG IMAGE=dev
ENV IMAGE=$IMAGE
# The release it's from (X.Y.Z, or X.Y.Z-dev from main): what
# .github/scripts/publish-image.sh compares before moving latest and X.Y.
ARG RELEASE=
ENV RELEASE=$RELEASE
COPY --from=build /app/packages/apns/package.json ./node_modules/@deplane/apns/
COPY --from=build /app/packages/apns/dist ./node_modules/@deplane/apns/dist
COPY --from=build /app/relay/package.json ./
COPY --from=build /app/relay/dist ./dist
# The image's `nonroot` user, by number.
USER 65532:65532
EXPOSE 8080
CMD ["dist/main.js"]
