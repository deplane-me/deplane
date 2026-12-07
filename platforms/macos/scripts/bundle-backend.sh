#!/usr/bin/env bash
# Builds what the Mac app runs: the backend (dist/, its migrations and its
# production node_modules) and a Node runtime for
# macOS on Apple Silicon, into one folder that the Xcode build copies into
# Deplane Server.app/Contents/Resources/backend (project.yml, "Copy the
# backend").
#
#   platforms/macos/scripts/bundle-backend.sh [<out>]   (default: platforms/macos/build/backend)
#
# Runs on Linux (where scripts/mini.sh runs it before copying the result to
# the Mac you build on) or macOS, with Node 24 and npm on the PATH. What it
# builds is the same on either: JavaScript, PGlite's WebAssembly, and the one
# native module, Iroh's, fetched for darwin-arm64 by name, as the Dockerfile
# fetches the Linux one for the image.
#
# The layout matches the image's (Dockerfile), so the backend finds
# everything where it does there:
#   bin/node                    Node, from nodejs.org, checksum-verified
#   node_modules/               the backend's production dependencies, with
#                               @deplane/apns copied in (packages/apns/)
#   backend/dist/ drizzle/ package.json node_modules/
# The web status page (frontend/) isn't in it: the app runs the backend with
# WEB_UI=off and has its own window (App/Views/StatusView.swift).
set -euo pipefail

# what-it-does: Node.js, the JavaScript runtime, as nodejs.org builds it for
# macOS on Apple Silicon (a signed binary in a tarball).
# used-for: running the Deplane backend inside the Mac app (Deplane Server),
# the same major as the image's (node:24, distroless nodejs24) and .nvmrc.
node_version="24.22.3"
node_sha256="ff6e17d4874b76d272212b908cc020d6e815fba5a6c7eaaa06add725840307fd"

here="$(cd "$(dirname "$0")/../../.." && pwd)"
# DEPLANE_ROOT=<checkout>: the backend from another checkout (a branch not merged yet).
root="${DEPLANE_ROOT:-$here}"
out="${1:-$here/platforms/macos/build/backend}"
mkdir -p "$(dirname "$out")"
out="$(cd "$(dirname "$out")" && pwd)/$(basename "$out")"
cache="${XDG_CACHE_HOME:-$HOME/.cache}/deplane-mac"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

sha256() {
    if command -v sha256sum >/dev/null; then
        sha256sum "$1" | cut -d' ' -f1
    else
        shasum -a 256 "$1" | cut -d' ' -f1
    fi
}

# 1. Node for darwin-arm64, downloaded once into the cache.
tarball="node-v$node_version-darwin-arm64.tar.gz"
mkdir -p "$cache"
if [ ! -f "$cache/$tarball" ] || [ "$(sha256 "$cache/$tarball")" != "$node_sha256" ]; then
    echo "bundle: downloading $tarball" >&2
    curl -fsSL "https://nodejs.org/dist/v$node_version/$tarball" -o "$cache/$tarball.part"
    mv "$cache/$tarball.part" "$cache/$tarball"
fi
got="$(sha256 "$cache/$tarball")"
if [ "$got" != "$node_sha256" ]; then
    echo "bundle: $tarball has sha256 $got, expected $node_sha256" >&2
    rm -f "$cache/$tarball"
    exit 1
fi

# 2. The backend and the page, built in this checkout.
cd "$root"
if [ ! -f node_modules/.package-lock.json ]; then
    npm ci --ignore-scripts
fi
echo "bundle: building the backend" >&2
# @deplane/apns (packages/apns/) first: the backend imports its dist/.
npm run build --workspace packages/apns --workspace backend >&2
# The backend's slice of the lockfile (as the Dockerfile does).
npx turbo prune backend --docker --out-dir "$work/pruned" >&2

# 3. Its production dependencies, with nothing optional (as runtime-deps).
deps="$work/pruned/json"
(cd "$deps" && npm ci --ignore-scripts --omit=dev --omit=optional --no-audit --no-fund >&2)

# 4. Iroh's prebuilt module for macOS on Apple Silicon: the same lockfile
#    again, with optional packages, for darwin-arm64 (as iroh-native).
native="$work/native"
cp -R "$work/pruned/json" "$native"
(cd "$native" && npm ci --ignore-scripts --omit=dev --os=darwin --cpu=arm64 --no-audit --no-fund >&2)

# 5. The folder.
rm -rf "$out"
mkdir -p "$out/bin" "$out/backend"
tar -xzf "$cache/$tarball" -C "$work" "node-v$node_version-darwin-arm64/bin/node" "node-v$node_version-darwin-arm64/LICENSE"
mv "$work/node-v$node_version-darwin-arm64/bin/node" "$out/bin/node"
mv "$work/node-v$node_version-darwin-arm64/LICENSE" "$out/bin/NODE-LICENSE"
mv "$deps/node_modules" "$out/node_modules"
# npm's link to the workspace itself: nothing imports it.
rm -f "$out/node_modules/backend"
cp -R "$native/node_modules/@number0/iroh-darwin-arm64" "$out/node_modules/@number0/"
if [ -d "$deps/backend/node_modules" ]; then
    mv "$deps/backend/node_modules" "$out/backend/node_modules"
fi
# @deplane/apns, the backend's APNs client: npm's link to the workspace
# (packages/apns/, not in the bundle) replaced by a copy of its package.json
# and build, as relay/Dockerfile does.
rm -rf "$out/node_modules/@deplane/apns"
mkdir -p "$out/node_modules/@deplane/apns"
cp packages/apns/package.json "$out/node_modules/@deplane/apns/"
cp -R packages/apns/dist "$out/node_modules/@deplane/apns/"
cp backend/package.json "$out/backend/"
cp -R backend/dist backend/drizzle "$out/backend/"
# Source maps and type declarations: nothing reads them at run time.
find "$out/node_modules" "$out/backend" \( -name '*.map' -o -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' \) -type f -delete
echo "$node_version" > "$out/bin/NODE-VERSION"

echo "bundle: $(du -sh "$out" | cut -f1) in $out" >&2
