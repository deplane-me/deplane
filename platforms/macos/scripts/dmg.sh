#!/usr/bin/env bash
# The drag-to-Applications disk image: dmg.sh <Deplane Server.app> <out.dmg>.
# dmgbuild lays it out (dmg/settings.py) without Finder or a GUI. The app
# inside is the notarised, stapled one, which is what Gatekeeper checks when
# it's opened. The image is signed only if a local Developer ID exists: the
# team's is cloud-managed (Xcode signs with it on export), so usually it isn't.
set -euo pipefail

app="${1:?usage: dmg.sh <Deplane Server.app> <out.dmg>}"
out="${2:?usage: dmg.sh <Deplane Server.app> <out.dmg>}"
here="$(cd "$(dirname "$0")/.." && pwd)"
# what-it-does: dmgbuild, a Python tool that builds a styled macOS disk image
# (background, icon positions, an Applications shortcut) by writing Finder's
# .DS_Store itself, so it needs no Finder, AppleScript or logged-in window.
# used-for: Deplane Server's download, the "drag it into Applications" window.
dmgbuild_version="1.6.5"
venv="$HOME/Library/Caches/deplane-dmgbuild/$dmgbuild_version"

if [ ! -x "$venv/bin/dmgbuild" ]; then
    /usr/bin/python3 -m venv "$venv"
    "$venv/bin/pip" install --quiet "dmgbuild==$dmgbuild_version"
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
# One TIFF with both resolutions, so Retina screens get the sharp one.
tiffutil -cathidpicheck "$here/dmg/background.png" "$here/dmg/background@2x.png" -out "$work/background.tiff" >/dev/null

rm -f "$out"
"$venv/bin/dmgbuild" -s "$here/dmg/settings.py" -D app="$app" -D background="$work/background.tiff" \
    "Deplane Server" "$out"

identity="$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application: [^"]*\)".*/\1/p' | head -1)"
if [ -n "$identity" ] && [ "${DMG_SIGN:-1}" = 1 ]; then
    codesign --sign "$identity" --timestamp "$out"
    echo "dmg: signed by $identity"
else
    echo "dmg: not signed (no local Developer ID); the app inside is notarised" >&2
fi
echo "dmg: $out ($(du -h "$out" | cut -f1))"
