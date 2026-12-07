#!/usr/bin/env bash
# For working on the Mac app from another machine (Linux, say): builds the
# backend bundle here (scripts/bundle-backend.sh, when the backend has changed
# since the last one), copies platforms/macos and the bundle to a Mac you
# build on (tar over ssh, no rsync needed), and runs a `just` recipe there.
# On a Mac, run the recipes yourself (platforms/macos/README.md). Run it by
# its absolute path:
#   DEPLANE_MAC_HOST=<ssh host> <checkout>/platforms/macos/scripts/mini.sh check   (lint + tests)
#   … mini.sh build | run | quit | logs | test
#   … mini.sh sync (copy only) | where (the folder on the Mac) | forget (delete it)
#
# DEPLANE_MAC_HOST: the Mac, as ssh knows it (a host in ~/.ssh/config, or
# user@host). Required. DEPLANE_MAC_DIR: the folder under its home that the
# checkouts go in (default Code/deplane-mac-checkouts). Each checkout gets its
# own folder there (<DEPLANE_MAC_DIR>/<checkout>), so two sessions can build
# at once without swapping files under each other's build.
set -euo pipefail

host="${DEPLANE_MAC_HOST:?set DEPLANE_MAC_HOST to the Mac to build on, as ssh knows it (a Host in ~/.ssh/config, or user@host)}"
mac="$(cd "$(dirname "$0")/.." && pwd)"
root="$(cd "$mac/../.." && pwd)"
name="$(basename "$root")"
dest="${DEPLANE_MAC_DIR:-Code/deplane-mac-checkouts}/$name"

case "${1:-}" in
    where)
        echo "$dest"
        exit 0
        ;;
    forget)
        ssh "$host" "rm -rf $dest"
        echo "forgot $dest"
        exit 0
        ;;
esac

# The bundle, rebuilt when what goes in it has changed (or DEPLANE_ROOT points elsewhere).
needs_bundle=""
case "${1:-}" in build | run | sync | notarize | sign-local | publish) needs_bundle=1 ;; esac
send_bundle=""
if [ -n "$needs_bundle" ]; then
    src="${DEPLANE_ROOT:-$root}"
    # packages/ too (the backend's workspace packages, e.g. @deplane/apns): their
    # sources, not what installing or building them leaves beside them.
    stamp="$(cd "$src" && find backend/src backend/drizzle backend/package.json \
        package.json package-lock.json packages \
        \( -name node_modules -o -name dist -o -name coverage \) -prune -o -type f -print0 \
        | sort -z | xargs -0 sha256sum \
        | cat - "$mac/scripts/bundle-backend.sh" | sha256sum | cut -c1-16)"
    if [ "$(cat "$mac/build/backend/.stamp" 2>/dev/null)" != "$stamp" ]; then
        "$mac/scripts/bundle-backend.sh"
        echo "$stamp" > "$mac/build/backend/.stamp"
    fi
    # Sent only when the Mac's copy is a different one (it's ~250 MB).
    if [ "$(ssh "$host" "cat $dest/build/backend/.stamp 2>/dev/null")" != "$stamp" ]; then
        send_bundle=1
    fi
fi

ssh "$host" "mkdir -p $dest"
tar -C "$mac" --exclude=build --exclude='*.xcodeproj' --exclude=shots -cf - . \
    | ssh "$host" "cd $dest && find App Tests scripts -type f -delete 2>/dev/null; tar xf -"
if [ -n "$send_bundle" ]; then
    echo "mini.sh: sending the backend bundle" >&2
    tar -C "$mac/build" -cf - backend | ssh "$host" "cd $dest && rm -rf build/backend && mkdir -p build && tar xf - -C build"
fi
[ "${1:-}" = sync ] && exit 0

quoted=""
for a in "$@"; do quoted="$quoted '$a'"; done
# The commit About shows (App/Models/AboutInfo.swift): the Mac's copy has no git.
commit="$(git -C "$root" rev-parse HEAD 2>/dev/null || true)"
ssh "$host" "export PATH=/opt/homebrew/bin:\$PATH DEPLANE_COMMIT=$commit; cd $dest && just$quoted"
