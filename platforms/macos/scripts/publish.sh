#!/usr/bin/env bash
# Notarises Deplane Server (scripts/notarize.sh) and makes a release's files,
# in DEPLANE_RELEASE_DIR (dist/release by default):
#   DeplaneServer.dmg  the download: a drag-to-Applications disk image (scripts/dmg.sh)
#   DeplaneServer.zip  the same app zipped: what Sparkle downloads
#   appcast.xml        Sparkle's feed, one item: this build, downloaded from the
#                      GitHub Release mac-<version>-<build>'s DeplaneServer.zip,
#                      signed with the update key (scripts/sparkle.sh). It goes on
#                      the website as https://deplane.me/mac/appcast.xml
#                      (scripts/appcast-pr.sh), where installed copies read it
#   mac.json           version, build, tag, when and size
# .github/workflows/mac-release.yml makes the Release from them. The Release's
# repo is DEPLANE_RELEASE_REPO (deplane-me/deplane by default).
# DEPLANE_PAGE_DIR, if set, is a folder served somewhere else as well: the
# DMG, zip and mac.json go in its mac/, and the appcast in mac/updates/.
# Run it through `just publish` (signing needs the desktop session's keychain).
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
out="${DEPLANE_RELEASE_DIR:-$here/dist/release}"
repo="${DEPLANE_RELEASE_REPO:-deplane-me/deplane}"
build="$(date +%Y%m%d%H%M)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

CURRENT_PROJECT_VERSION="$build" "$here/scripts/notarize.sh" "$work/DeplaneServer.zip"

ditto -x -k "$work/DeplaneServer.zip" "$work/app"
version="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$work/app/Deplane Server.app/Contents/Info.plist")"
tag="mac-$version-$build"

# The download: the notarised app in a drag-to-Applications disk image.
"$here/scripts/dmg.sh" "$work/app/Deplane Server.app" "$work/DeplaneServer.dmg"
size="$(du -h "$work/DeplaneServer.dmg" | cut -f1 | tr -d ' ')B"
built="$(date -u '+%Y-%m-%dT%H:%M:%SZ')"

# Sparkle's feed: this build, from its Release.
"$here/scripts/sparkle.sh" appcast "$work/DeplaneServer.zip" \
    "https://github.com/$repo/releases/download/$tag/DeplaneServer.zip" "$work/appcast.xml"

info() {
    /usr/bin/python3 -c 'import json, sys; print(json.dumps(dict(zip(["version", "build", "tag", "built", "size", "download"], sys.argv[1:]))))' \
        "$version" "$build" "$tag" "$built" "$size" "$1"
}
info "https://github.com/$repo/releases/download/$tag/DeplaneServer.dmg" > "$work/mac.json"

mkdir -p "$out"
cp "$work/DeplaneServer.dmg" "$work/DeplaneServer.zip" "$work/appcast.xml" "$work/mac.json" "$out/"

if [ -n "${DEPLANE_PAGE_DIR:-}" ]; then
    # The files, then mac.json (its download beside it) and the feed:
    # nothing points at a half-copied file.
    mkdir -p "$DEPLANE_PAGE_DIR/mac/updates"
    for f in DeplaneServer.dmg DeplaneServer.zip; do
        cp "$work/$f" "$DEPLANE_PAGE_DIR/mac/$f.partial"
        mv "$DEPLANE_PAGE_DIR/mac/$f.partial" "$DEPLANE_PAGE_DIR/mac/$f"
    done
    info "mac/DeplaneServer.dmg" > "$DEPLANE_PAGE_DIR/mac/mac.json.partial"
    mv "$DEPLANE_PAGE_DIR/mac/mac.json.partial" "$DEPLANE_PAGE_DIR/mac/mac.json"
    cp "$work/appcast.xml" "$DEPLANE_PAGE_DIR/mac/updates/appcast.xml.partial"
    mv "$DEPLANE_PAGE_DIR/mac/updates/appcast.xml.partial" "$DEPLANE_PAGE_DIR/mac/updates/appcast.xml"
fi
echo "built Deplane Server $version ($build) for $tag in $out"
