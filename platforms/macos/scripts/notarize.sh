#!/usr/bin/env bash
# Archives Deplane Server, signs it with the team's Developer ID, has Apple
# notarise it and staples the ticket:
#   notarize.sh <out.zip>          the notarised app, zipped
#   notarize.sh --local <out.zip>  signed with Developer ID but not uploaded:
#                                  to check the signatures without a round trip
# Uses the Apple ID signed into Xcode (the export's upload), so no API key, and
# the desktop session's unlocked keychain (`just notarize` runs it there).
# Needs the backend bundle in build/backend (scripts/mini.sh sends it).
set -euo pipefail

local_only=""
if [ "${1:-}" = --local ]; then
    local_only=1
    shift
fi
out="${1:?usage: notarize.sh [--local] <out.zip>}"
here="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$here"

[ -x build/backend/bin/node ] || { echo "no backend bundle in build/backend"; exit 1; }

xcodegen generate --quiet
xcodebuild archive -project DeplaneServer.xcodeproj -scheme DeplaneServer -configuration Release \
    -destination 'generic/platform=macOS' -derivedDataPath build/xcode-release \
    -archivePath "$work/DeplaneServer.xcarchive" -allowProvisioningUpdates -quiet \
    ${CURRENT_PROJECT_VERSION:+CURRENT_PROJECT_VERSION="$CURRENT_PROJECT_VERSION"} \
    DEPLANE_COMMIT="${DEPLANE_COMMIT:-$(git rev-parse HEAD 2>/dev/null || true)}"

options="scripts/ExportOptions-notarize.plist"
if [ -n "$local_only" ]; then
    options="$work/ExportOptions-local.plist"
    cp scripts/ExportOptions-notarize.plist "$options"
    plutil -replace destination -string export "$options"
fi

if [ -n "$local_only" ]; then
    xcodebuild -exportArchive -archivePath "$work/DeplaneServer.xcarchive" -exportPath "$work/done" \
        -exportOptionsPlist "$options" -allowProvisioningUpdates
else
    echo "archived; uploading to Apple's notary service"
    xcodebuild -exportArchive -archivePath "$work/DeplaneServer.xcarchive" -exportPath "$work/upload" \
        -exportOptionsPlist "$options" -allowProvisioningUpdates
    # The upload returns at once; Apple takes a few minutes. -exportNotarizedApp
    # fails until it's done, then exports the app with the ticket stapled.
    for attempt in $(seq 1 60); do
        if xcodebuild -exportNotarizedApp -archivePath "$work/DeplaneServer.xcarchive" -exportPath "$work/done" \
            >"$work/export.log" 2>&1; then
            break
        fi
        [ "$attempt" = 60 ] && { cat "$work/export.log"; echo "notarisation didn't finish in 30 min"; exit 1; }
        sleep 30
    done
fi

app="$work/done/Deplane Server.app"
# Every piece of machine code and who signed it: the app, node and Iroh's module.
codes=("$app" "$app/Contents/Resources/backend/bin/node")
while IFS= read -r -d '' lib; do codes+=("$lib"); done \
    < <(find "$app/Contents/Resources/backend" -type f -name '*.node' -print0)
for code in "${codes[@]}"; do
    echo "== ${code#"$work/done/"}"
    codesign -dvv "$code" 2>&1 | grep -E "^Authority=|^TeamIdentifier=|^Runtime|flags=|^Timestamp=" || true
    codesign -d --entitlements - --xml "$code" 2>/dev/null | plutil -p - 2>/dev/null || true
done
codesign --verify --deep --strict --verbose=2 "$app"
if [ -z "$local_only" ]; then
    xcrun stapler validate "$app"
fi
spctl --assess --type execute --verbose=2 "$app" || [ -n "$local_only" ]
rm -f "$out"
mkdir -p "$(dirname "$out")"
ditto -c -k --keepParent "$app" "$out"
what="notarised"
[ -n "$local_only" ] && what="signed, not notarised"
echo "$what: $out ($(du -h "$out" | cut -f1))"
